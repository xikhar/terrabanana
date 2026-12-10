// The ground material library: six tileable PBR sets packed into two array textures.
//   albedo array   RGB  = base colour
//   detail array   RG   = tangent normal x/y, B = roughness

import * as THREE from 'three';

export const MATERIALS = ['rock', 'scree', 'grass', 'soil', 'snow', 'sand'];
const SIZE = 1024;
let cache = null;

async function pixels(url) {
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const c = new OffscreenCanvas(SIZE, SIZE);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, SIZE, SIZE);
  bmp.close();
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

function arrayTexture(data, srgb) {
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, MATERIALS.length);
  t.format = THREE.RGBAFormat;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Loads once; returns { albedo, detail, means } where means[i] is the linear mean colour of layer i. */
export async function loadMaterials(base = `${import.meta.env.BASE_URL}materials/`) {
  if (cache) return cache;
  const layer = SIZE * SIZE * 4;
  const albedo = new Uint8Array(layer * MATERIALS.length);
  const detail = new Uint8Array(layer * MATERIALS.length);
  const means = [];
  const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  await Promise.all(MATERIALS.map(async (name, i) => {
    const [col, nrm, rgh] = await Promise.all(['basecolor', 'normal', 'roughness'].map((m) => pixels(`${base}${name}/${m}.jpg`)));
    albedo.set(col, i * layer);
    const sum = [0, 0, 0];
    for (let p = 0; p < col.length; p += 4 * 97) for (let c = 0; c < 3; c++) sum[c] += toLinear(col[p + c] / 255);
    const count = Math.ceil(col.length / (4 * 97));
    means[i] = new THREE.Vector3(sum[0] / count, sum[1] / count, sum[2] / count);
    const o = i * layer;
    for (let p = 0; p < layer; p += 4) {
      detail[o + p] = nrm[p]; detail[o + p + 1] = nrm[p + 1]; detail[o + p + 2] = rgh[p]; detail[o + p + 3] = 255;
    }
  }));
  cache = { albedo: arrayTexture(albedo, true), detail: arrayTexture(detail, false), means };
  return cache;
}
