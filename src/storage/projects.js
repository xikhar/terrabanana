// Project persistence: one record per project plus named assets (images as Blobs, fields gzip-packed).

import { idb, gzip, gunzip } from './db.js';
import { upgradeProject } from '../core/project.js';

const key = (id, name) => `${id}/${name}`;
export const IMAGE_ASSETS = ['sketch', 'satellite', 'depth', 'normals', 'watermap'];

export async function listProjects() {
  const all = await idb.all('projects');
  return all.map(upgradeProject).sort((a, b) => b.updatedAt - a.updatedAt);
}

export const saveProject = (p) => idb.put('projects', p.id, { ...p, updatedAt: Date.now() });

export async function deleteProject(id) {
  const keys = await idb.keys('blobs');
  await Promise.all(keys.filter((k) => String(k).startsWith(`${id}/`)).map((k) => idb.del('blobs', k)));
  await idb.del('projects', id);
}

export const putImage = (id, name, blob) => idb.put('blobs', key(id, name), blob);
export const getImage = (id, name) => idb.get('blobs', key(id, name));
export const delImage = (id, name) => idb.del('blobs', key(id, name));

/** Height fields are stored as gzip-compressed 16-bit values (1/65535 of the relief per step). */
export async function putHeight(id, name, height) {
  const u16 = new Uint16Array(height.length);
  for (let i = 0; i < height.length; i++) u16[i] = Math.round(Math.min(Math.max(height[i], 0), 1) * 65535);
  await idb.put('blobs', key(id, name), { n: Math.sqrt(height.length), data: await gzip(new Uint8Array(u16.buffer)) });
}
export async function getHeight(id, name) {
  const rec = await idb.get('blobs', key(id, name));
  if (!rec) return null;
  const u16 = new Uint16Array((await gunzip(rec.data)).buffer);
  const out = new Float32Array(u16.length);
  for (let i = 0; i < u16.length; i++) out[i] = u16[i] / 65535;
  return { n: rec.n, height: out };
}

export async function putBytes(id, name, bytes) { await idb.put('blobs', key(id, name), await gzip(bytes)); }
export async function getBytes(id, name) {
  const rec = await idb.get('blobs', key(id, name));
  return rec ? gunzip(rec) : null;
}

export async function duplicateProject(p, copy) {
  const keys = await idb.keys('blobs');
  for (const k of keys.filter((x) => String(x).startsWith(`${p.id}/`))) {
    await idb.put('blobs', String(k).replace(`${p.id}/`, `${copy.id}/`), await idb.get('blobs', k));
  }
  await saveProject(copy);
}
