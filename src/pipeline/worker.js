// Background worker: everything heavy runs here so the interface stays responsive.
//   build   perception maps -> base height (decode, calibrate, fuse)
//   derive  base height -> eroded height + wear / deposit / flow / occlusion maps + slope field

import { decodeDepthPath, fillOffPath, PATH_STEPS } from './math/depthPath.js';
import { dequantise, normalGradients, calibrateTransfer, fuse } from './math/fuse.js';
import { gaussBlur, gradient, resample, percentiles, normalise01 } from './math/filters.js';
import { hydraulicErosion, thermalErosion, flowAccumulation, ambientOcclusion } from './math/erosion.js';
import { WATER_COLOURS, classifyWater } from '../core/palette.js';
import { upscaleHeight } from './math/upscale.js';
import { encodeGray16FromU16 } from '../export/png.js';

const post = (id, type, payload, transfer = []) => self.postMessage({ id, type, ...payload }, transfer);

function build(id, { depth, normals, sketch, watermap, n, sigma }) {
  const step = (label, frac) => post(id, 'progress', { label, frac });
  const count = n * n;

  step('Reading the depth map', 0.02);
  const dec = decodeDepthPath(depth, count);
  fillOffPath(dec.w, dec.onPath, n);
  // The map's own code (position on the colour path) is the neutral variable; nearest = highest.
  const [lo, hi] = percentiles(dec.w, [0.0005, 0.9995], 3);
  const code = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const v = 1 - Math.min(Math.max((dec.w[i] - lo) / Math.max(hi - lo, 1e-6), 0), 1);
    code[i] = Math.round(v * (PATH_STEPS - 1));
  }
  step('Smoothing code steps', 0.12);
  const u = dequantise(code, n);
  for (let i = 0; i < count; i++) u[i] /= PATH_STEPS - 1;

  step('Reading the normal map', 0.3);
  const ng = normalGradients(normals, n, u);
  step('Calibrating the elevation scale', 0.42);
  const tr = calibrateTransfer(u, ng.p, ng.q, n);
  step('Integrating fine relief', 0.55);
  const fz = fuse(tr.e, ng.p, ng.q, n, sigma);
  // stretch to 0..1 and carry the same factor into the detail scale, which the viewer uses to turn the
  // normal map's finer relief into true slope
  let lo2 = Infinity, hi2 = -Infinity;
  for (let i = 0; i < count; i++) { const v = fz.height[i]; if (v < lo2) lo2 = v; if (v > hi2) hi2 = v; }
  const range = Math.max(hi2 - lo2, 1e-9);
  normalise01(fz.height);
  fz.detailScale /= range; fz.detailStd /= range;

  // Water surfaces: the mask segmented from the generated image (any colour on black) when there is one;
  // otherwise only the lakes and sea painted in the layout.
  let water = null, waterSource = 'none';
  if (watermap) {
    step('Reading the water mask', 0.95);
    const m = new Float32Array(count);
    for (let i = 0; i < count; i++) m[i] = Math.max(watermap[i * 4], watermap[i * 4 + 1], watermap[i * 4 + 2]) > 48 ? 1 : 0;
    water = gaussBlur(m, n, 0.8);
    waterSource = 'mask';
  } else if (sketch) {
    step('Reading water from the layout', 0.95);
    water = gaussBlur(classifyWater(sketch, count, WATER_COLOURS), n, 1.2);
    waterSource = 'layout';
  }
  const diagnostics = {
    depthOnLegendPct: +(100 - dec.offPathPct - dec.shadedPct).toFixed(2),
    depthFromHuePct: +dec.shadedPct.toFixed(2),
    depthUnreadablePct: +dec.offPathPct.toFixed(2),
    depthCodesUsed: dec.stepsUsed,
    normalSign: [ng.signX, ng.signY],
    normalSignCorr: [+ng.signCorrX.toFixed(3), +ng.signCorrY.toFixed(3)],
    transferPositiveBands: +tr.positiveBands.toFixed(3),
    depthNormalAgreement: +fz.midBandCorr.toFixed(3),
    detailScale: fz.detailScale,
    detailStdPctOfRelief: +(fz.detailStd * 100).toFixed(2),
    waterSource,
  };
  const transfer = [fz.height.buffer];
  if (water) transfer.push(water.buffer);
  post(id, 'done', { height: fz.height, water, diagnostics }, transfer);
}

function derive(id, { height, n, worldM, reliefM, erosion, seed }) {
  const step = (label, frac) => post(id, 'progress', { label, frac });
  const vertical = reliefM / worldM;
  const h = Float32Array.from(height);
  let wear = new Float32Array(n * n), deposit = new Float32Array(n * n);

  if (erosion.enabled && erosion.strength > 0) {
    // Erode on a grid of at most 1024, then apply the change to the full-resolution height.
    const e = Math.min(n, 1024);
    const he = resample(h, n, e), before = Float32Array.from(he);
    const droplets = Math.round(erosion.droplets * erosion.strength * (e / 1024) ** 2);
    step('Hydraulic erosion', 0.05);
    const maps = hydraulicErosion(he, e, { droplets, seed }, (f) => step('Hydraulic erosion', 0.05 + f * 0.5));
    step('Thermal erosion', 0.58);
    const talus = (Math.tan((erosion.talusDeg * Math.PI) / 180) / vertical) / e;   // stable step per cell
    thermalErosion(he, e, talus, Math.round(40 * erosion.thermal), maps.deposit);
    for (let i = 0; i < he.length; i++) he[i] -= before[i];
    const dUp = resample(he, e, n);
    for (let i = 0; i < h.length; i++) h[i] = Math.min(Math.max(h[i] + dUp[i], 0), 1);
    wear = resample(gaussBlur(maps.wear, e, 1.5), e, n);
    deposit = resample(gaussBlur(maps.deposit, e, 1.5), e, n);
  }

  step('Flow and occlusion', 0.72);
  const acc = flowAccumulation(gaussBlur(h, n, 1), n);
  const ao = ambientOcclusion(h, n, vertical);
  const unit = (a, p) => { const [hi] = percentiles(a, [p], 11); return 1 / Math.max(hi, 1e-9); };
  const kw = unit(wear, 0.995), kd = unit(deposit, 0.995), kf = 1 / Math.log(n * n * 0.02);
  const masks = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    masks[i * 4] = Math.min(wear[i] * kw, 1) * 255;
    masks[i * 4 + 1] = Math.min(deposit[i] * kd, 1) * 255;
    masks[i * 4 + 2] = Math.min(Math.log(acc[i]) * kf, 1) * 255;
    masks[i * 4 + 3] = ao[i] * 255;
  }

  step('Slopes', 0.9);
  const { gx, gy } = gradient(h, n);
  const grad = new Float32Array(n * n * 2);
  const slopes = new Float32Array(Math.ceil((n * n) / 9));
  const k = vertical * n;                                   // d(height 0..1)/d(cell) -> true slope
  for (let i = 0; i < n * n; i++) {
    grad[i * 2] = gx[i]; grad[i * 2 + 1] = gy[i];
    if (i % 9 === 0) slopes[i / 9] = Math.atan(Math.hypot(gx[i], gy[i]) * k) * (180 / Math.PI);
  }
  const [s50, s95] = percentiles(slopes, [0.5, 0.95], 1);
  const stats = { slopeMedianDeg: +s50.toFixed(1), slopeP95Deg: +s95.toFixed(1) };
  post(id, 'done', { height: h, masks, grad, stats }, [h.buffer, masks.buffer, grad.buffer]);
}

// Height for export: 16-bit, optionally above the working grid with fine relief from the normal map.
function exportHeight(id, { height, n, size, normals, sign, detailScale }) {
  const step = (label, frac) => post(id, 'progress', { label, frac });
  let u16;
  if (size === n) {
    u16 = new Uint16Array(n * n);
    for (let i = 0; i < u16.length; i++) u16[i] = Math.round(Math.min(Math.max(height[i], 0), 1) * 65535);
  } else {
    u16 = upscaleHeight(height, normals, { n, M: size, sign, detailScale }, (f) => step(`Adding fine relief at ${size} px`, f * 0.8));
  }
  normals?.close?.();
  step('Encoding 16-bit PNG', 0.85);
  const png = encodeGray16FromU16(u16, size);
  post(id, 'done', { u16, png }, [u16.buffer, png.buffer]);
}

self.onmessage = (ev) => {
  const { id, job, payload } = ev.data;
  try {
    if (job === 'build') build(id, payload);
    else if (job === 'derive') derive(id, payload);
    else if (job === 'exportHeight') exportHeight(id, payload);
    else throw new Error(`Unknown job ${job}`);
  } catch (err) {
    post(id, 'error', { message: String(err?.message || err) });
  }
};
