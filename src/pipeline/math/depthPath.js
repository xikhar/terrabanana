// Decoder for Nano Banana 3 "metric depth" maps.
// Depth is a position w in [0,1] along seven RGB-cube edges:
//   black -> red -> yellow -> green -> cyan -> blue -> magenta -> white   (w = 0 is nearest)
// The path has about 7 * 255 = 1785 distinct codes, several times the precision of 8-bit gray.

const CTRL = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1], [1, 1, 1]];
export const PATH_STEPS = 1785;

function project(r, g, b) {
  let bestD = Infinity, bestW = 0;
  for (let k = 0; k < 7; k++) {
    const a = CTRL[k], c = CTRL[k + 1];
    const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2];
    let t = (r - a[0]) * dx + (g - a[1]) * dy + (b - a[2]) * dz;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = r - a[0] - t * dx, ey = g - a[1] - t * dy, ez = b - a[2] - t * dz;
    const d = ex * ex + ey * ey + ez * ez;
    if (d < bestD) { bestD = d; bestW = (k + t) / 7; }
  }
  return [bestW, bestD];
}

/**
 * The model does not always keep to the exact legend: some maps come back with relief shading painted
 * over the code (darker or paler versions of the legend colours). Hue still carries the depth, so a pixel
 * that is off the path but clearly coloured is decoded from its hue alone (brightness and paleness
 * stripped). `onPath`: 1 = exact legend colour, 3 = decoded from hue, 0 = unreadable.
 *
 * @param {Uint8ClampedArray} rgba  n*n*4 pixels
 * @returns {{w: Float32Array, onPath: Uint8Array, offPathPct: number, shadedPct: number, stepsUsed: number}}
 */
export function decodeDepthPath(rgba, count) {
  const w = new Float32Array(count);
  const onPath = new Uint8Array(count);
  const used = new Uint8Array(PATH_STEPS + 1);
  let off = 0, shaded = 0;
  for (let i = 0; i < count; i++) {
    const r = rgba[i * 4] / 255, g = rgba[i * 4 + 1] / 255, b = rgba[i * 4 + 2] / 255;
    let [bw, bd] = project(r, g, b);
    let state = 1;
    if (bd >= 0.0144) {                                       // farther than 0.12 from the legend
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), ch = mx - mn;
      if (ch > 0.12) {
        [bw, bd] = project((r - mn) / ch, (g - mn) / ch, (b - mn) / ch);
        state = 3; shaded++;
      } else { state = 0; off++; }
    }
    w[i] = bw;
    onPath[i] = state;
    if (state) used[Math.round(bw * PATH_STEPS)] = 1;
  }
  let stepsUsed = 0;
  for (let i = 0; i < used.length; i++) stepsUsed += used[i];
  return { w, onPath, offPathPct: (off / count) * 100, shadedPct: (shaded / count) * 100, stepsUsed };
}

/** Replace off-path pixels by the nearest valid value along their row, then column (cheap inpaint). */
export function fillOffPath(w, onPath, n) {
  for (let pass = 0; pass < 2; pass++) {
    for (let a = 0; a < n; a++) {
      let last = NaN;
      for (let dir = 0; dir < 2; dir++) {
        last = NaN;
        for (let k = 0; k < n; k++) {
          const b = dir === 0 ? k : n - 1 - k;
          const i = pass === 0 ? a * n + b : b * n + a;
          if (onPath[i]) last = w[i];
          else if (!Number.isNaN(last)) { w[i] = last; onPath[i] = 2; }
        }
      }
    }
  }
  return w;
}
