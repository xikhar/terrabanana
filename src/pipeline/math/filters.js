// Small image-processing kernel on square Float32Array fields (row-major, n x n).

function boxSizes(sigma, passes = 3) {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / passes + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - passes * wl * wl - 4 * passes * wl - 3 * passes) / (-4 * wl - 4));
  return Array.from({ length: passes }, (_, i) => ((i < m ? wl : wu) - 1) >> 1);
}

function boxH(src, dst, n, r) {
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < n; y++) {
    const o = y * n;
    let acc = src[o] * (r + 1);
    for (let i = 1; i <= r; i++) acc += src[o + Math.min(i, n - 1)];
    for (let x = 0; x < n; x++) {
      dst[o + x] = acc * inv;
      acc += src[o + Math.min(x + r + 1, n - 1)] - src[o + Math.max(x - r, 0)];
    }
  }
}

function boxV(src, dst, n, r) {
  const inv = 1 / (2 * r + 1);
  const acc = new Float32Array(n);
  for (let x = 0; x < n; x++) acc[x] = src[x] * (r + 1);
  for (let i = 1; i <= r; i++) {
    const o = Math.min(i, n - 1) * n;
    for (let x = 0; x < n; x++) acc[x] += src[o + x];
  }
  for (let y = 0; y < n; y++) {
    const o = y * n;
    const add = Math.min(y + r + 1, n - 1) * n;
    const sub = Math.max(y - r, 0) * n;
    for (let x = 0; x < n; x++) {
      dst[o + x] = acc[x] * inv;
      acc[x] += src[add + x] - src[sub + x];
    }
  }
}

/** Gaussian blur (three box passes), edges clamped. Returns a new array. */
export function gaussBlur(src, n, sigma) {
  if (sigma <= 0.3) return Float32Array.from(src);
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  for (const r of boxSizes(sigma)) {
    if (r < 1) continue;
    boxH(a, b, n, r);
    boxV(b, a, n, r);
  }
  return a;
}

/** Central-difference gradient. gx = d/dx (columns), gy = d/drow (rows increase downward / south). */
export function gradient(src, n) {
  const gx = new Float32Array(src.length);
  const gy = new Float32Array(src.length);
  for (let y = 0; y < n; y++) {
    const yu = Math.max(y - 1, 0) * n, yd = Math.min(y + 1, n - 1) * n, o = y * n;
    const sy = y === 0 || y === n - 1 ? 1 : 0.5;
    for (let x = 0; x < n; x++) {
      const xl = Math.max(x - 1, 0), xr = Math.min(x + 1, n - 1);
      gx[o + x] = (src[o + xr] - src[o + xl]) * (x === 0 || x === n - 1 ? 1 : 0.5);
      gy[o + x] = (src[yd + x] - src[yu + x]) * sy;
    }
  }
  return { gx, gy };
}

export function resample(src, n, m) {
  if (n === m) return Float32Array.from(src);
  const out = new Float32Array(m * m);
  const s = n / m;
  for (let y = 0; y < m; y++) {
    const fy = Math.min(Math.max((y + 0.5) * s - 0.5, 0), n - 1);
    const y0 = Math.floor(fy), y1 = Math.min(y0 + 1, n - 1), ty = fy - y0;
    for (let x = 0; x < m; x++) {
      const fx = Math.min(Math.max((x + 0.5) * s - 0.5, 0), n - 1);
      const x0 = Math.floor(fx), x1 = Math.min(x0 + 1, n - 1), tx = fx - x0;
      const a = src[y0 * n + x0] * (1 - tx) + src[y0 * n + x1] * tx;
      const b = src[y1 * n + x0] * (1 - tx) + src[y1 * n + x1] * tx;
      out[y * m + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

/** Percentiles from a strided sample (ps in 0..1). */
export function percentiles(arr, ps, stride = 7) {
  const sample = [];
  for (let i = 0; i < arr.length; i += stride) sample.push(arr[i]);
  const s = Float32Array.from(sample).sort();
  return ps.map((p) => s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]);
}

export function correlation(a, b, stride = 13) {
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, c = 0;
  for (let i = 0; i < a.length; i += stride) {
    const x = a[i], y = b[i];
    sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y; c++;
  }
  const cov = sab / c - (sa / c) * (sb / c);
  const va = saa / c - (sa / c) ** 2, vb = sbb / c - (sb / c) ** 2;
  return cov / Math.sqrt(Math.max(va * vb, 1e-20));
}

export function normalise01(arr) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < arr.length; i++) { const v = arr[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const k = 1 / Math.max(hi - lo, 1e-12);
  for (let i = 0; i < arr.length; i++) arr[i] = (arr[i] - lo) * k;
  return arr;
}

/** Deterministic PRNG so the same project always erodes the same way. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
