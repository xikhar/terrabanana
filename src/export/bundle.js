// Export: a zip with every map in engine-friendly formats, a GLB mesh, or a screenshot.

import { zipSync, strToU8 } from 'fflate';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { encodeRgba8, grayPainter, channelPainter } from './png.js';
import { resample } from '../pipeline/math/filters.js';
import { exportHeightField } from '../pipeline/index.js';

export function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'terrain';

/** Tangent-space normal map (OpenGL convention, +Y = north) from the slope field. */
function normalPainter(grad, n, vertical) {
  const k = vertical * n;
  return (d) => {
    for (let i = 0; i < n * n; i++) {
      const gx = grad[i * 2] * k, gy = grad[i * 2 + 1] * k, l = Math.hypot(gx, gy, 1);
      d[i * 4] = (-gx / l * 0.5 + 0.5) * 255; d[i * 4 + 1] = (gy / l * 0.5 + 0.5) * 255; d[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; d[i * 4 + 3] = 255;
    }
  };
}

/**
 * @param {object} project
 * @param {object} rt  runtime data: { blobs, base, derived }
 * @param {number} heightSize  0 = native grid, otherwise 4096 / 8192 (upsampled)
 */
export async function exportBundle(project, rt, heightSize = 0, onProgress) {
  const { n, height, masks, grad } = rt.derived;
  const worldM = project.world.sizeKm * 1000, reliefM = project.world.reliefM * project.look.heightScale;
  const outN = heightSize && heightSize !== n ? heightSize : n;
  const { u16, png } = await exportHeightField(height, n, outN, rt.blobs.normals, project.diagnostics, onProgress);

  const files = {};
  const stored = (bytes) => [bytes, { level: 0 }];
  files['height_16bit.png'] = stored(png);
  files['height.r16'] = [new Uint8Array(u16.buffer), { level: outN > 4096 ? 1 : 6 }];
  files['normal.png'] = stored(await encodeRgba8(n, normalPainter(grad, n, reliefM / worldM)));
  const maskNames = ['wear', 'deposit', 'flow', 'occlusion'];
  for (let c = 0; c < 4; c++) files[`masks/${maskNames[c]}.png`] = stored(await encodeRgba8(n, channelPainter(masks, c)));
  const k = (reliefM / worldM) * n;
  const slope = new Float32Array(n * n);
  for (let i = 0; i < slope.length; i++) slope[i] = Math.atan(Math.hypot(grad[i * 2], grad[i * 2 + 1]) * k) / (Math.PI / 2);
  files['masks/slope.png'] = stored(await encodeRgba8(n, grayPainter(slope)));
  if (rt.base.water) files['masks/water.png'] = stored(await encodeRgba8(n, grayPainter(rt.base.water)));
  for (const [name, file] of [['satellite', 'colour_satellite.jpg'], ['depth', 'source/depth.png'], ['normals', 'source/normals.png'], ['watermap', 'source/water_mask.png'], ['sketch', 'source/layout.png']]) {
    if (rt.blobs[name]) files[file] = stored(new Uint8Array(await rt.blobs[name].arrayBuffer()));
  }
  files['terrain.json'] = strToU8(JSON.stringify({
    name: project.name,
    generator: 'terrabanana',
    worldSizeMetres: worldM,
    heightRangeMetres: reliefM,
    height: { file: 'height_16bit.png', raw: 'height.r16', size: outN, encoding: 'uint16, 0 = lowest, 65535 = lowest + heightRangeMetres', rawByteOrder: 'little-endian', workingGrid: n, note: outN === n ? 'working grid' : 'bicubic enlargement of the working grid plus fine relief integrated from the normal map' },
    normal: { file: 'normal.png', convention: 'tangent space, OpenGL (+Y), image up = north' },
    masks: { size: n, wear: 'hydraulic erosion removed material', deposit: 'sediment and talus', flow: 'log water accumulation', occlusion: 'ambient occlusion (white = open)', slope: '0..1 = 0..90 degrees', water: 'from the painted layout' },
    engineHints: { unrealZScale: +((reliefM * 100) / 512).toFixed(3), metresPerPixel: +(worldM / outN).toFixed(3) },
    prompt: project.prompt, shape: project.shape, diagnostics: project.diagnostics, stats: project.stats,
  }, null, 2));
  saveBlob(new Blob([zipSync(files)], { type: 'application/zip' }), `${slug(project.name)}-terrabanana.zip`);
}

/** Binary glTF with a 512 x 512 displaced mesh textured with the satellite image. */
export async function exportGlb(project, rt) {
  const { n, height } = rt.derived, m = 512;
  const worldM = project.world.sizeKm * 1000, reliefM = project.world.reliefM * project.look.heightScale;
  const h = resample(height, n, m);
  const geo = new THREE.PlaneGeometry(worldM, worldM, m - 1, m - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) pos.setY(j * m + i, h[j * m + i] * reliefM);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  if (rt.blobs.satellite) {
    const bmp = await createImageBitmap(rt.blobs.satellite, { resizeWidth: 2048, resizeHeight: 2048, resizeQuality: 'high' });
    const c = document.createElement('canvas'); c.width = c.height = 2048;
    c.getContext('2d').drawImage(bmp, 0, 0);
    mat.map = new THREE.CanvasTexture(c);
    mat.map.colorSpace = THREE.SRGBColorSpace;
  }
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geo, mat));
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
  saveBlob(new Blob([glb], { type: 'model/gltf-binary' }), `${slug(project.name)}.glb`);
}
