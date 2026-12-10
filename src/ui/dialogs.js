// Dialogs: fal key, bundled samples, importing maps, export.

import { h, dialog, toast, fmtBytes } from './dom.js';
import { getKey, setKey, hasKey } from '../fal/client.js';
import { storageEstimate } from '../storage/db.js';
import { SAMPLES, sampleUrl } from '../core/samples.js';

export function openKeyDialog(app) {
  const input = h('input', { type: 'password', placeholder: 'fal key', value: getKey(), autocomplete: 'off', spellcheck: false });
  const usage = h('p', { class: 'muted' });
  storageEstimate().then((e) => { if (e) usage.textContent = `Terrains stored in this browser: ${fmtBytes(e.usage)} of ${fmtBytes(e.quota)} available.`; });
  dialog('fal key', h('div', { class: 'stack' },
    h('p', {}, 'Terrabanana calls fal directly from this browser with your own key. The key is kept in this browser\'s local storage and sent only to fal.'),
    input,
    h('p', { class: 'muted' }, 'Create a key at ', h('a', { href: 'https://fal.ai/dashboard/keys', target: '_blank', rel: 'noreferrer' }, 'fal.ai/dashboard/keys'), '. One terrain is four model calls.'),
    usage), [
    { label: 'Remove key', run: (close) => { setKey(''); app.store.set({ keySet: false }); close(); } },
    { label: 'Save', primary: true, run: (close) => { setKey(input.value); app.store.set({ keySet: hasKey() }); close(); if (hasKey()) toast('Key saved in this browser'); } },
  ]);
  input.focus();
}

export function openSampleDialog(app) {
  let close = () => {};
  const cards = SAMPLES.map((sample) => h('button', { class: 'sample-card', onclick: () => { close(); app.openSample(sample.id); } },
    h('img', { src: sampleUrl(sample, 'thumb.jpg'), alt: '', loading: 'lazy' }),
    h('b', {}, sample.name), h('span', { class: 'muted' }, sample.note)));
  close = dialog('Sample terrains', h('div', { class: 'stack' },
    h('p', {}, 'Finished terrains to explore without a key. Each was painted as a layout and generated with Nano Banana 3. A sample opens as its own terrain in the sidebar.'),
    h('div', { class: 'sample-grid' }, cards)));
}

export function openImportDialog(app) {
  const picks = {};
  const row = (id, label, hint) => {
    const name = h('span', { class: 'muted' }, 'none');
    const input = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { picks[id] = input.files[0]; name.textContent = input.files[0]?.name || 'none'; } });
    return h('div', { class: 'import-row' }, h('div', {}, h('b', {}, label), h('div', { class: 'muted' }, hint)), h('button', { class: 'btn', onclick: () => input.click() }, 'Choose'), name, input);
  };
  dialog('Import maps', h('div', { class: 'stack' },
    h('p', {}, 'Bring maps made elsewhere (same square framing, top-down). Height is rebuilt from the depth and normal maps.'),
    row('satellite', 'Satellite / colour', 'Top-down colour image'),
    row('depth', 'Depth', 'Nano Banana metric depth map of that image'),
    row('normals', 'Normals', 'Nano Banana surface normal map of that image'),
    row('watermap', 'Water mask (optional)', 'Nano Banana segmentation of water in that image'),
    row('sketch', 'Layout (optional)', 'Painted layout; its lakes are the water if there is no mask')), [
    { label: 'Import', primary: true, run: (close) => {
      if (!picks.satellite || !picks.depth || !picks.normals) return toast('Choose the satellite, depth and normal maps.', 'error');
      close(); app.importMaps(picks);
    } },
  ]);
}

export function openExportDialog(app) {
  const p = app.current;
  const grid = p?.shape.heightRes || 2048;
  const size = h('select', {}, [[0, `${grid} (working grid)`], [4096, '4096 (adds fine relief from normals)'], [8192, '8192 (adds fine relief, large file)']].filter(([v]) => v !== grid).map(([v, l]) => h('option', { value: v }, l)));
  dialog('Export', h('div', { class: 'stack' },
    h('div', { class: 'export-card' }, h('div', {}, h('b', {}, 'Map bundle (.zip)'), h('div', { class: 'muted' }, '16-bit height (PNG and .r16), normal map, colour, wear / deposit / flow / occlusion / slope / water masks, source maps and a terrain.json with scale.')),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Height size'), size),
      h('button', { class: 'btn primary', onclick: () => app.exportZip(+size.value) }, 'Download zip')),
    h('div', { class: 'export-card' }, h('div', {}, h('b', {}, 'Mesh (.glb)'), h('div', { class: 'muted' }, '512 × 512 displaced mesh with the colour texture, for Blender or a game engine.')),
      h('button', { class: 'btn', onclick: () => app.exportMesh() }, 'Download GLB')),
    h('div', { class: 'export-card' }, h('div', {}, h('b', {}, 'Screenshot (.png)'), h('div', { class: 'muted' }, 'The 3D view as it is now.')),
      h('button', { class: 'btn', onclick: () => app.exportScreenshot() }, 'Download PNG'))));
}
