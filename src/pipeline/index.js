// Main-thread face of the worker: promise per job, progress callback, transferable buffers.

import { blobToPixels } from './images.js';

let worker = null;
let seq = 0;
const pending = new Map();

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (ev) => {
    const { id, type, ...rest } = ev.data;
    const job = pending.get(id);
    if (!job) return;
    if (type === 'progress') job.onProgress?.(rest.label, rest.frac);
    else if (type === 'done') { pending.delete(id); job.resolve(rest); }
    else { pending.delete(id); job.reject(new Error(rest.message)); }
  };
  return worker;
}

function run(job, payload, transfer, onProgress) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    ensureWorker().postMessage({ id, job, payload }, transfer);
  });
}

/**
 * Perception maps -> base height.
 * @param {{depth: Blob, normals: Blob, watermap?: Blob, sketch?: Blob}} maps  water comes from watermap, else the layout's lakes
 * @param {{heightRes: number, detailSigma: number}} opts
 */
export async function buildHeight(maps, opts, onProgress) {
  const n = opts.heightRes;
  onProgress?.('Decoding images', 0);
  const [depth, normals, sketch, watermap] = await Promise.all([
    blobToPixels(maps.depth, n, false),
    blobToPixels(maps.normals, n, true),
    maps.sketch ? blobToPixels(maps.sketch, n, false) : null,
    maps.watermap ? blobToPixels(maps.watermap, n, false) : null,
  ]);
  const sigma = opts.detailSigma * (n / 2048);
  const transfer = [depth.buffer, normals.buffer];
  if (sketch) transfer.push(sketch.buffer);
  if (watermap) transfer.push(watermap.buffer);
  const out = await run('build', { depth, normals, sketch, watermap, n, sigma }, transfer, onProgress);
  return { ...out, n };
}

/** Base height -> eroded height, masks (wear, deposit, flow, occlusion), slope field. */
export function deriveTerrain(height, n, params, onProgress) {
  return run('derive', { height, n, ...params }, [], onProgress);
}

/** 16-bit height for export; above the working grid it gains fine relief from the normal map. */
export async function exportHeightField(height, n, size, normalsBlob, diagnostics, onProgress) {
  const normals = size !== n && normalsBlob ? await createImageBitmap(normalsBlob) : null;
  return run('exportHeight', {
    height, n, size, normals, sign: diagnostics?.normalSign || [1, 1], detailScale: diagnostics?.detailScale || 0,
  }, normals ? [normals] : [], onProgress);
}
