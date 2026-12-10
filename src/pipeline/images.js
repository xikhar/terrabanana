// Image helpers that need the DOM (decode, resize, re-encode).

/** Decode a blob and return n*n RGBA pixels. Depth maps are resized without blending colours. */
export async function blobToPixels(blob, n, smooth) {
  const bmp = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(n, n);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = smooth;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, n, n);
  bmp.close();
  return ctx.getImageData(0, 0, n, n).data;
}

/** Re-encode as JPEG, stepping quality down until the file fits under `maxBytes`. */
export async function toJpegUnder(blob, maxBytes) {
  const bmp = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
  for (const quality of [0.95, 0.9, 0.84, 0.76, 0.66]) {
    const out = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    if (out.size <= maxBytes) return out;
  }
  throw new Error('Image is too large to send for perception even at low JPEG quality.');
}

export async function imageSize(blob) {
  const bmp = await createImageBitmap(blob);
  const size = { width: bmp.width, height: bmp.height };
  bmp.close();
  return size;
}

/** Small square JPEG preview for the sidebar. */
export async function thumbnail(blob, size = 96) {
  const bmp = await createImageBitmap(blob, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
  const canvas = new OffscreenCanvas(size, size);
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
  const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
  return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(out); });
}
