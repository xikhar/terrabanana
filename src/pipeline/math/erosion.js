// Erosion on a height field, returning the new height plus the maps terrain tools paint with:
// wear (where material was removed), deposit (where it settled, plus talus), flow (water accumulation).
//
// Hydraulic: particle ("droplet") erosion after Sebastian Lague's implementation of Hans Beyer's method.
// Thermal: talus relaxation, material above the repose angle slides to lower neighbours.

import { mulberry32, gaussBlur } from './filters.js';

const BRUSH_R = 3;

function buildBrush() {
  const offs = [], weights = [];
  let sum = 0;
  for (let y = -BRUSH_R; y <= BRUSH_R; y++) for (let x = -BRUSH_R; x <= BRUSH_R; x++) {
    const d = Math.hypot(x, y);
    if (d < BRUSH_R) { offs.push([x, y]); weights.push(1 - d / BRUSH_R); sum += 1 - d / BRUSH_R; }
  }
  return { offs, weights: weights.map((w) => w / sum) };
}

/**
 * @param {Float32Array} h  heights 0..1 on an n x n grid (modified in place)
 * @param {object} o        { droplets, seed, vertical }  vertical = relief / worldSize (true steepness)
 * @returns {{wear: Float32Array, deposit: Float32Array}}
 */
export function hydraulicErosion(h, n, o, onProgress) {
  const rand = mulberry32(o.seed ?? 1);
  const brush = buildBrush();
  // Work in units where a full-relief terrain has the per-cell steepness the constants were tuned for.
  const S = n / 256;
  const inertia = 0.05, capFactor = 4, minCap = 0.01, erodeSpeed = 0.3, depositSpeed = 0.3;
  const evaporate = 0.012, gravity = 4, lifetime = Math.round(30 * Math.sqrt(S) + 10);
  const wear = new Float32Array(n * n), deposit = new Float32Array(n * n);
  for (let i = 0; i < h.length; i++) h[i] *= S;

  const total = o.droplets;
  for (let it = 0; it < total; it++) {
    let px = rand() * (n - 1), py = rand() * (n - 1);
    let dx = 0, dy = 0, speed = 1, water = 1, sediment = 0;
    for (let life = 0; life < lifetime; life++) {
      const nx = px | 0, ny = py | 0, i = ny * n + nx;
      const u = px - nx, v = py - ny;
      const hNW = h[i], hNE = h[i + 1], hSW = h[i + n], hSE = h[i + n + 1];
      const gx = (hNE - hNW) * (1 - v) + (hSE - hSW) * v;
      const gy = (hSW - hNW) * (1 - u) + (hSE - hNE) * u;
      const hOld = hNW * (1 - u) * (1 - v) + hNE * u * (1 - v) + hSW * (1 - u) * v + hSE * u * v;
      dx = dx * inertia - gx * (1 - inertia);
      dy = dy * inertia - gy * (1 - inertia);
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) break;
      dx /= len; dy /= len;
      px += dx; py += dy;
      if (px < 0 || px >= n - 1 || py < 0 || py >= n - 1) break;
      const mx = px | 0, my = py | 0, j = my * n + mx, u2 = px - mx, v2 = py - my;
      const hNew = h[j] * (1 - u2) * (1 - v2) + h[j + 1] * u2 * (1 - v2) + h[j + n] * (1 - u2) * v2 + h[j + n + 1] * u2 * v2;
      const dh = hNew - hOld;
      const capacity = Math.max(-dh * speed * water * capFactor, minCap);
      if (sediment > capacity || dh > 0) {
        const amount = dh > 0 ? Math.min(dh, sediment) : (sediment - capacity) * depositSpeed;
        sediment -= amount;
        h[i] += amount * (1 - u) * (1 - v); h[i + 1] += amount * u * (1 - v);
        h[i + n] += amount * (1 - u) * v;   h[i + n + 1] += amount * u * v;
        deposit[i] += amount;
      } else {
        const amount = Math.min((capacity - sediment) * erodeSpeed, -dh);
        for (let b = 0; b < brush.offs.length; b++) {
          const bx = nx + brush.offs[b][0], by = ny + brush.offs[b][1];
          if (bx < 0 || bx >= n || by < 0 || by >= n) continue;
          const k = by * n + bx, take = Math.min(h[k], amount * brush.weights[b]);
          h[k] -= take; sediment += take; wear[k] += take;
        }
      }
      speed = Math.sqrt(Math.max(speed * speed + dh * gravity * -1, 0));
      water *= 1 - evaporate;
    }
    if (onProgress && (it & 0x3fff) === 0) onProgress(it / total);
  }
  for (let i = 0; i < h.length; i++) h[i] /= S;
  return { wear, deposit };
}

/**
 * Talus relaxation. `talus` is the largest stable height step between neighbours (in height units).
 * Moved material is added to `deposit` so scree shows up in the deposit map.
 */
export function thermalErosion(h, n, talus, iterations, deposit) {
  const delta = new Float32Array(n * n);
  for (let it = 0; it < iterations; it++) {
    delta.fill(0);
    for (let y = 1; y < n - 1; y++) {
      for (let x = 1; x < n - 1; x++) {
        const i = y * n + x, c = h[i];
        let best = 0, bi = -1;
        const d1 = c - h[i - 1], d2 = c - h[i + 1], d3 = c - h[i - n], d4 = c - h[i + n];
        if (d1 > best) { best = d1; bi = i - 1; }
        if (d2 > best) { best = d2; bi = i + 1; }
        if (d3 > best) { best = d3; bi = i - n; }
        if (d4 > best) { best = d4; bi = i + n; }
        if (best > talus) {
          const m = (best - talus) * 0.25;
          delta[i] -= m; delta[bi] += m;
        }
      }
    }
    for (let i = 0; i < h.length; i++) {
      h[i] += delta[i];
      if (delta[i] > 0 && deposit) deposit[i] += delta[i] * (n / 256);
    }
  }
}

/** D8 flow accumulation, cells visited from highest to lowest (counting sort on quantised height). */
export function flowAccumulation(h, n) {
  const count = n * n, B = 65535;
  const key = new Uint16Array(count), hist = new Uint32Array(B + 2);
  for (let i = 0; i < count; i++) { key[i] = Math.min(B, Math.max(0, (h[i] * B) | 0)); hist[key[i] + 1]++; }
  for (let i = 1; i < hist.length; i++) hist[i] += hist[i - 1];
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[hist[key[i]]++] = i;
  const acc = new Float32Array(count).fill(1);
  const nb = [-n - 1, -n, -n + 1, -1, 1, n - 1, n, n + 1];
  const dist = [Math.SQRT2, 1, Math.SQRT2, 1, 1, Math.SQRT2, 1, Math.SQRT2];
  for (let o = count - 1; o >= 0; o--) {
    const i = order[o], x = i % n, y = (i / n) | 0;
    if (x === 0 || y === 0 || x === n - 1 || y === n - 1) continue;
    let best = 0, bi = -1;
    for (let k = 0; k < 8; k++) {
      const s = (h[i] - h[i + nb[k]]) / dist[k];
      if (s > best) { best = s; bi = i + nb[k]; }
    }
    if (bi >= 0) acc[bi] += acc[i];
  }
  return acc;
}

/** Concavity-based ambient occlusion: how far a point sits below its surroundings at three scales. */
export function ambientOcclusion(h, n, vertical) {
  const out = new Float32Array(n * n);
  const scales = [[3, 0.45], [12, 0.33], [48, 0.22]];
  for (const [sigma, weight] of scales) {
    const b = gaussBlur(h, n, sigma);
    const k = (vertical * n) / sigma;                     // height difference -> angle-like quantity
    for (let i = 0; i < out.length; i++) out[i] += weight * Math.min(Math.max((b[i] - h[i]) * k, 0), 1);
  }
  for (let i = 0; i < out.length; i++) out[i] = 1 - Math.min(out[i] * 1.6, 1);
  return out;
}
