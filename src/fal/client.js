// Thin wrapper over the official fal client. The key never leaves this browser except in requests to fal.

import { createFalClient } from '@fal-ai/client';
import { prefs } from '../storage/db.js';

export const ENDPOINTS = {
  edit: 'google/nano-banana-3/edit',
  perception: 'google/nano-banana-3/dense-perception',
};

export const getKey = () => prefs.get('falKey', '');
export const setKey = (key) => prefs.set('falKey', key ? key.trim() : null);
export const hasKey = () => Boolean(getKey());

function client() {
  const credentials = getKey();
  if (!credentials) throw new Error('Add your fal key first.');
  return createFalClient({ credentials, suppressLocalCredentialsWarning: true });
}

function explain(err) {
  const status = err?.status;
  const detail = err?.body?.detail;
  const text = typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.map((d) => d.msg || d.type).join('; ') : err?.message;
  if (status === 401 || status === 403) return new Error('fal rejected the key. Check it under Settings.');
  if (status === 402) return new Error('The fal account is out of credits.');
  return new Error(text || 'The request to fal failed.');
}

/** Run one model call through fal's queue and return its result data. */
export async function run(endpoint, input, onStatus) {
  try {
    const res = await client().subscribe(endpoint, {
      input,
      logs: false,
      pollInterval: 2500,
      onQueueUpdate: (u) => onStatus?.(u.status),
    });
    return res.data;
  } catch (err) {
    throw explain(err);
  }
}

/** Upload a blob to fal's file store and return its URL. */
export async function upload(blob, name) {
  try {
    return await client().storage.upload(new File([blob], name, { type: blob.type }));
  } catch (err) {
    throw explain(err);
  }
}

export async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download a result (${res.status}).`);
  return res.blob();
}
