// Height reconstruction from the two perception maps of a top-down image.
//   depth map   -> reliable large landform, little fine relief, values on an unknown stretched scale
//   normal map  -> fine relief (gullies, ridgelines) and true slope steepness, drifts at large scale
// So: calibrate the depth scale from the normals' slopes, then take low frequencies from depth and
// high frequencies from the integrated normals.

import { gaussBlur, gradient, correlation, percentiles } from './filters.js';
import { integrateGradients } from './fft.js';

/** An integer-coded value is only known to +-half a code. Smooth, but keep each pixel in that interval. */
export function dequantise(code, n, iters = 12, sigma = 2) {
  let h = Float32Array.from(code);
  for (let it = 0; it < iters; it++) {
    const b = gaussBlur(h, n, sigma);
    for (let i = 0; i < b.length; i++) {
      const lo = code[i] - 0.5, hi = code[i] + 0.5, v = b[i];
      b[i] = v < lo ? lo : v > hi ? hi : v;
    }
    h = b;
  }
  return h;
}

/**
 * Slopes (dz/dx, dz/drow) from a normal map. The axis sign conventions are not assumed: each is
 * calibrated against the reference elevation, because they depend on the prompt that made the map.
 */
export function normalGradients(rgba, n, ref, maxSlope = 4) {
  const count = n * n;
  const p = new Float32Array(count), q = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let x = rgba[i * 4] / 127.5 - 1, y = rgba[i * 4 + 1] / 127.5 - 1, z = rgba[i * 4 + 2] / 127.5 - 1;
    const l = Math.hypot(x, y, z) || 1;
    x /= l; y /= l; z = Math.max(z / l, 0.2);
    p[i] = x / z; q[i] = y / z;
  }
  const { gx, gy } = gradient(gaussBlur(ref, n, 6), n);
  const cx = correlation(gaussBlur(p, n, 6), gx), cy = correlation(gaussBlur(q, n, 6), gy);
  const sx = cx < 0 ? -1 : 1, sy = cy < 0 ? -1 : 1;
  for (let i = 0; i < count; i++) {
    const a = p[i] * sx, b = q[i] * sy;
    p[i] = a < -maxSlope ? -maxSlope : a > maxSlope ? maxSlope : a;
    q[i] = b < -maxSlope ? -maxSlope : b > maxSlope ? maxSlope : b;
  }
  return { p, q, signX: sx, signY: sy, signCorrX: cx, signCorrY: cy };
}

/**
 * Monotone curve elevation = f(u) whose slopes match the normal map's, fitted band by band of u.
 * For pixels in a band: f'(u) = <grad_n . grad_u> / <|grad_u|^2>.
 */
export function calibrateTransfer(u, p, q, n, bins = 48, sigma = 10) {
  const us = gaussBlur(u, n, sigma);
  const { gx: ux, gy: uy } = gradient(us, n);
  const ps = gaussBlur(p, n, sigma), qs = gaussBlur(q, n, sigma);
  const edges = percentiles(us, Array.from({ length: bins + 1 }, (_, i) => i / bins), 5);
  edges[0] = Math.min(edges[0], 0); edges[bins] = Math.max(edges[bins], 1);
  const num = new Float64Array(bins), den = new Float64Array(bins);
  for (let i = 0; i < us.length; i++) {
    let lo = 0, hi = bins;
    const v = us[i];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (edges[mid] <= v) lo = mid; else hi = mid; }
    num[lo] += ps[i] * ux[i] + qs[i] * uy[i];
    den[lo] += ux[i] * ux[i] + uy[i] * uy[i];
  }
  let fp = Array.from(num, (v, i) => v / Math.max(den[i], 1e-12));
  const positive = fp.filter((v) => v > 0);
  const floor = positive.length ? 0.05 * positive.sort((a, b) => a - b)[positive.length >> 1] : 1;
  const posFrac = positive.length / bins;
  fp = fp.map((v) => Math.max(v, floor));
  fp = fp.map((_, i) => (fp[Math.max(i - 1, 0)] + 2 * fp[i] + fp[Math.min(i + 1, bins - 1)]) / 4);
  const fEdges = new Float32Array(bins + 1);
  for (let i = 0; i < bins; i++) fEdges[i + 1] = fEdges[i] + fp[i] * Math.max(edges[i + 1] - edges[i], 1e-9);
  const total = fEdges[bins];
  for (let i = 0; i <= bins; i++) fEdges[i] /= total;
  const e = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) {
    const v = u[i];
    let lo = 0, hi = bins;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (edges[mid] <= v) lo = mid; else hi = mid; }
    const t = (v - edges[lo]) / Math.max(edges[lo + 1] - edges[lo], 1e-9);
    e[i] = fEdges[lo] + (fEdges[lo + 1] - fEdges[lo]) * Math.min(Math.max(t, 0), 1);
  }
  return { e, positiveBands: posFrac };
}

/**
 * Low frequencies from the calibrated depth elevation, high frequencies from the integrated normals.
 * The normals' amplitude is fitted in the band both sources resolve.
 */
export function fuse(hDepth, p, q, n, sigma = 24) {
  const z = integrateGradients(p, q, n);
  const zLo = gaussBlur(z, n, sigma), zLo4 = gaussBlur(z, n, sigma * 4);
  const hLo = gaussBlur(hDepth, n, sigma), hLo4 = gaussBlur(hDepth, n, sigma * 4);
  let szz = 0, szh = 0;
  const bz = new Float32Array(z.length), bh = new Float32Array(z.length);
  for (let i = 0; i < z.length; i++) {
    bz[i] = zLo[i] - zLo4[i]; bh[i] = hLo[i] - hLo4[i];
    szz += bz[i] * bz[i]; szh += bz[i] * bh[i];
  }
  const scale = szh / Math.max(szz, 1e-20);
  const out = new Float32Array(z.length);
  let dv = 0;
  for (let i = 0; i < z.length; i++) {
    const d = scale * (z[i] - zLo[i]);
    out[i] = hLo[i] + d;
    dv += d * d;
  }
  return { height: out, detailScale: scale, midBandCorr: correlation(bz, bh), detailStd: Math.sqrt(dv / z.length) };
}
