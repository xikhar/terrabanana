// Radix-2 FFT, enough for one job: solving Poisson's equation on a power-of-two grid.

function makePlan(n) {
  const rev = new Uint32Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((-2 * Math.PI * i) / n); sin[i] = Math.sin((-2 * Math.PI * i) / n); }
  return { n, rev, cos, sin };
}

function fft1(re, im, off, plan) {
  const { n, rev, cos, sin } = plan;
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let t = re[off + i]; re[off + i] = re[off + j]; re[off + j] = t;
      t = im[off + i]; im[off + i] = im[off + j]; im[off + j] = t;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let s = 0; s < n; s += size) {
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const a = off + s + k, b = a + half;
        const wr = cos[t], wi = sin[t];
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

/** In-place forward 2D FFT of an N x N complex field. */
export function fft2(re, im, N) {
  const plan = makePlan(N);
  for (let y = 0; y < N; y++) fft1(re, im, y * N, plan);
  const cr = new Float32Array(N), ci = new Float32Array(N);
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) { cr[y] = re[y * N + x]; ci[y] = im[y * N + x]; }
    fft1(cr, ci, 0, plan);
    for (let y = 0; y < N; y++) { re[y * N + x] = cr[y]; im[y * N + x] = ci[y]; }
  }
}

/**
 * Least-squares surface z with dz/dx = p and dz/drow = q (Frankot-Chellappa).
 * The fields are mirror-extended to 2n so the periodic solve does not wrap one edge onto the other.
 * P and Q go through a single complex FFT as P + iQ and are separated by their symmetry.
 */
export function integrateGradients(p, q, n) {
  const N = 2 * n;
  const re = new Float32Array(N * N), im = new Float32Array(N * N);
  for (let y = 0; y < n; y++) {
    const ym = N - 1 - y;
    for (let x = 0; x < n; x++) {
      const xm = N - 1 - x, pv = p[y * n + x], qv = q[y * n + x];
      re[y * N + x] = pv;  re[y * N + xm] = -pv; re[ym * N + x] = pv;  re[ym * N + xm] = -pv;
      im[y * N + x] = qv;  im[y * N + xm] = qv;  im[ym * N + x] = -qv; im[ym * N + xm] = -qv;
    }
  }
  fft2(re, im, N);
  const freq = (k) => ((k <= N / 2 ? k : k - N) * 2 * Math.PI) / N;
  // Z(k) = -i (u P^ + v Q^) / (u^2 + v^2), written back in place pairwise with its mirror -k,
  // already conjugated so one more forward FFT gives the inverse transform's real part.
  for (let ky = 0; ky <= N / 2; ky++) {
    const my = (N - ky) % N, v = freq(ky);
    for (let kx = 0; kx < N; kx++) {
      const mx = (N - kx) % N;
      if (ky === my && kx > mx) continue;
      const i1 = ky * N + kx, i2 = my * N + mx;
      const a = re[i1], b = im[i1], c = re[i2], d = im[i2];
      const u = freq(kx), den = u * u + v * v;
      if (den === 0) { re[i1] = im[i1] = 0; continue; }
      const sr = (u * (a + c) + v * (b + d)) / 2, si = (u * (b - d) - v * (a - c)) / 2;
      const zr = si / den, zi = -sr / den;
      re[i1] = zr; im[i1] = -zi;            // conj(Z(k))
      if (i2 !== i1) { re[i2] = zr; im[i2] = zi; }   // conj(Z(-k)) = Z(k)
    }
  }
  fft2(re, im, N);
  const out = new Float32Array(n * n), s = 1 / (N * N);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out[y * n + x] = re[y * N + x] * s;
  return out;
}
