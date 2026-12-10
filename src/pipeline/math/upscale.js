// Height export above the working grid. Enlarging a height field adds no information, so the fine
// relief is taken from the normal map at the export resolution:
//   out = bicubic(height) + d,   where  laplacian(d) = div(g_hp)
// g_hp is the normal map's slope field with everything the working grid already resolves removed.
// Only short wavelengths remain, which a few dozen Jacobi sweeps solve, and because the solve is local
// it runs in strips, so an 8K export never holds more than one strip of float data.

function boxBlurRect(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length), inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let acc = src[o] * (r + 1);
    for (let i = 1; i <= r; i++) acc += src[o + Math.min(i, w - 1)];
    for (let x = 0; x < w; x++) { tmp[o + x] = acc * inv; acc += src[o + Math.min(x + r + 1, w - 1)] - src[o + Math.max(x - r, 0)]; }
  }
  for (let x = 0; x < w; x++) {
    let acc = tmp[x] * (r + 1);
    for (let i = 1; i <= r; i++) acc += tmp[Math.min(i, h - 1) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = acc * inv; acc += tmp[Math.min(y + r + 1, h - 1) * w + x] - tmp[Math.max(y - r, 0) * w + x]; }
  }
  return out;
}

function cubic(a, b, c, d, t) {           // Catmull-Rom
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

function bicubicSample(h, n, fx, fy) {
  const x1 = Math.floor(fx), y1 = Math.floor(fy), tx = fx - x1, ty = fy - y1;
  const cl = (v) => (v < 0 ? 0 : v > n - 1 ? n - 1 : v);
  const row = (yy) => { const o = cl(yy) * n; return cubic(h[o + cl(x1 - 1)], h[o + cl(x1)], h[o + cl(x1 + 1)], h[o + cl(x1 + 2)], tx); };
  return cubic(row(y1 - 1), row(y1), row(y1 + 1), row(y1 + 2), ty);
}

/**
 * @param {Float32Array} height   n*n, 0..1
 * @param {ImageBitmap|null} normals  perception normal map (any size)
 * @param {object} o  { n, M, sign: [sx, sy], detailScale }  detailScale = height per (slope * working cell)
 * @returns {Uint16Array} M*M heights
 */
export function upscaleHeight(height, normals, o, onProgress) {
  const { n, M } = o, ratio = M / n;
  const out = new Uint16Array(M * M);
  const useDetail = Boolean(normals) && o.detailScale > 0 && typeof OffscreenCanvas !== 'undefined';
  const STRIP = 512, PAD = 56, SWEEPS = 40;
  const gain = (o.detailScale || 0) / ratio;                 // slope -> height step per export pixel
  const blurR = Math.max(1, Math.round(ratio * 1.5));
  const canvas = useDetail ? new OffscreenCanvas(M, STRIP + 2 * PAD) : null;
  const ctx = canvas?.getContext('2d', { willReadFrequently: true });
  if (ctx) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; }

  for (let y0 = 0; y0 < M; y0 += STRIP) {
    const rows = Math.min(STRIP, M - y0);
    let d = null, top = 0, sh = 0;
    if (useDetail) {
      top = Math.max(0, y0 - PAD);
      const bottom = Math.min(M, y0 + rows + PAD);
      sh = bottom - top;
      const k = normals.height / M;
      ctx.drawImage(normals, 0, top * k, normals.width, sh * k, 0, 0, M, sh);
      const px = ctx.getImageData(0, 0, M, sh).data;
      let p = new Float32Array(M * sh), q = new Float32Array(M * sh);
      for (let i = 0; i < M * sh; i++) {
        let x = px[i * 4] / 127.5 - 1, y = px[i * 4 + 1] / 127.5 - 1, z = px[i * 4 + 2] / 127.5 - 1;
        const l = Math.hypot(x, y, z) || 1;
        z = Math.max(z / l, 0.2);
        p[i] = Math.max(-4, Math.min(4, (x / l / z) * o.sign[0])) * gain;
        q[i] = Math.max(-4, Math.min(4, (y / l / z) * o.sign[1])) * gain;
      }
      const pl = boxBlurRect(boxBlurRect(p, M, sh, blurR), M, sh, blurR), ql = boxBlurRect(boxBlurRect(q, M, sh, blurR), M, sh, blurR);
      for (let i = 0; i < p.length; i++) { p[i] -= pl[i]; q[i] -= ql[i]; }
      const div = new Float32Array(M * sh);
      for (let y = 1; y < sh - 1; y++) for (let x = 1; x < M - 1; x++) {
        const i = y * M + x;
        div[i] = 0.5 * (p[i + 1] - p[i - 1]) + 0.5 * (q[i + M] - q[i - M]);
      }
      d = new Float32Array(M * sh);
      let d2 = new Float32Array(M * sh);
      for (let s = 0; s < SWEEPS; s++) {
        for (let y = 1; y < sh - 1; y++) for (let x = 1; x < M - 1; x++) {
          const i = y * M + x;
          d2[i] = 0.25 * (d[i - 1] + d[i + 1] + d[i - M] + d[i + M] - div[i]);
        }
        [d, d2] = [d2, d];
      }
    }
    for (let y = 0; y < rows; y++) {
      const fy = (y0 + y + 0.5) / ratio - 0.5, drow = d ? (y0 + y - top) * M : 0;
      for (let x = 0; x < M; x++) {
        let v = bicubicSample(height, n, (x + 0.5) / ratio - 0.5, fy);
        if (d) v += d[drow + x];
        out[(y0 + y) * M + x] = Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * 65535);
      }
    }
    onProgress?.((y0 + rows) / M);
  }
  return out;
}
