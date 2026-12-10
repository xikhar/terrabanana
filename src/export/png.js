// PNG writers. Browsers cannot encode 16-bit PNG from a canvas, so height maps get their own encoder.

import { zlibSync } from 'fflate';

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** 16-bit grayscale PNG from 16-bit values. */
export function encodeGray16FromU16(u16, n) {
  const raw = new Uint8Array(n * (1 + n * 2));
  for (let y = 0; y < n; y++) {
    const o = y * (1 + n * 2), r = y * n;
    for (let x = 0; x < n; x++) { const v = u16[r + x]; raw[o + 1 + x * 2] = v >> 8; raw[o + 2 + x * 2] = v & 255; }
  }
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, n); dv.setUint32(4, n); ihdr[8] = 16; ihdr[9] = 0;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw, { level: n > 4096 ? 3 : 6 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** 16-bit grayscale PNG from values in 0..1. */
export function encodeGray16(values, n) {
  const u16 = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) u16[i] = Math.round(Math.min(Math.max(values[i], 0), 1) * 65535);
  return encodeGray16FromU16(u16, n);
}

/** 8-bit PNG bytes from a painter function that fills RGBA pixels. */
export async function encodeRgba8(n, paint) {
  const canvas = new OffscreenCanvas(n, n), ctx = canvas.getContext('2d');
  const img = ctx.createImageData(n, n);
  paint(img.data);
  ctx.putImageData(img, 0, 0);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

export const grayPainter = (values, scale = 255) => (d) => {
  for (let i = 0; i < values.length; i++) { const v = Math.min(Math.max(values[i] * scale, 0), 255); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
};
export const channelPainter = (rgba, c) => (d) => {
  for (let i = 0; i < rgba.length / 4; i++) { const v = rgba[i * 4 + c]; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
};
