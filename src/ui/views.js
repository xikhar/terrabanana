// The three central views: Paint (layout), Terrain (3D), Maps (every map as an image).

import { h, icon } from './dom.js';
import { PALETTE } from '../core/palette.js';
import { PaintCanvas } from '../paint/PaintCanvas.js';
import { TerrainViewer } from '../viewer/TerrainViewer.js';
import { LAYERS } from '../viewer/shaders.js';
import { saveBlob } from '../export/bundle.js';
import { openSampleDialog } from './dialogs.js';

export function PaintView(app) {
  const stage = h('div', { class: 'paint-stage' });
  const painter = new PaintCanvas(stage, { onChange: () => app.paintChanged() });
  const swatches = PALETTE.map((p) => h('button', { class: 'swatch', title: p.meaning, onclick: () => pick(p) },
    h('span', { class: 'swatch-chip', style: { background: p.hex } }), h('span', {}, p.name)));
  const toolBtn = (id, ic, title) => h('button', { class: 'btn icon-only tool', 'data-tool': id, title, onclick: () => setTool(id) }, icon(ic));
  const tools = [toolBtn('brush', 'brush', 'Brush'), toolBtn('fill', 'bucket', 'Fill an area')];
  const sizeLabel = h('span', { class: 'field-value' }, '60');
  const size = h('input', { type: 'range', min: 6, max: 260, step: 2, value: 60, oninput: () => { painter.size = +size.value; sizeLabel.textContent = size.value; } });

  function pick(p) {
    painter.colour = p.hex;
    swatches.forEach((s, i) => s.classList.toggle('active', PALETTE[i] === p));
  }
  function setTool(id) { painter.tool = id; tools.forEach((t) => t.classList.toggle('active', t.dataset.tool === id)); }
  pick(PALETTE.find((p) => p.id === 'rock'));
  setTool('brush');

  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { if (fileInput.files[0]) { painter.snapshot(); await painter.load(fileInput.files[0]); app.paintChanged(); } } });
  const el = h('div', { class: 'view paint-view' },
    h('div', { class: 'paint-tools' },
      h('div', { class: 'panel-title' }, 'Paint the layout'),
      h('p', { class: 'muted small' }, 'Each colour says what the land is there. The model follows the shapes and invents the detail.'),
      h('div', { class: 'swatches' }, swatches),
      h('div', { class: 'row' }, tools,
        h('button', { class: 'btn icon-only', title: 'Undo', onclick: () => painter.undo() }, icon('undo')),
        h('button', { class: 'btn icon-only', title: 'Redo', onclick: () => painter.redo() }, icon('redo'))),
      h('div', { class: 'field range' }, h('div', { class: 'field-row' }, h('span', { class: 'field-label' }, 'Brush size'), sizeLabel), size),
      h('div', { class: 'row' },
        h('button', { class: 'btn', title: 'Cover the whole canvas with the selected colour', onclick: () => painter.fill(painter.colour) }, 'Fill all'),
        h('button', { class: 'btn', onclick: () => fileInput.click() }, icon('upload', 14), 'Image'), fileInput)),
    stage);

  app.paint = {
    canvas: painter,
    async setSketch(blob) {
      if (blob) await painter.load(blob);
      else { painter.fill(PALETTE.find((p) => p.id === 'grass').hex, false); painter.undoStack.length = painter.redoStack.length = 0; }
    },
  };
  return el;
}

export function TerrainView(app) {
  const host = h('div', { class: 'terrain-canvas' });
  const hud = h('div', { class: 'hud' });
  const empty = h('div', { class: 'empty-state' },
    h('div', { class: 'empty-card' }, icon('mountain', 30),
      h('h2', {}, 'No terrain yet'),
      h('p', {}, 'Paint a layout and press Generate, or open one of the sample terrains (no key needed).'),
      h('div', { class: 'row center' },
        h('button', { class: 'btn primary', onclick: () => app.setView('paint') }, icon('brush', 14), 'Paint a layout'),
        h('button', { class: 'btn', onclick: () => openSampleDialog(app) }, icon('image', 14), 'Open a sample'))));
  const chips = h('div', { class: 'chips' }, LAYERS.map((l) => h('button', { class: 'chip', 'data-layer': l.id, onclick: () => { app.update('look.layer', l.id, 'look'); app.emit(); } }, l.name)));
  const el = h('div', { class: 'view terrain-view' }, host, empty, hud,
    h('div', { class: 'terrain-bar' }, chips,
      h('button', { class: 'btn ghost icon-only', title: 'Reset the camera', onclick: () => app.viewer.frame() }, icon('frame'))));
  app.viewer = new TerrainViewer(host);

  const sync = () => {
    const p = app.current, has = Boolean(app.rt.derived);
    empty.style.display = has ? 'none' : '';
    chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.layer === p?.look.layer));
    hud.textContent = has && p ? `${p.world.sizeKm} km · ${p.world.reliefM} m relief · height ${app.rt.derived.n}² · maps ${p.sourceSize || '?'} px` : '';
  };
  app.onProject(sync);
  app.store.subscribe(sync);
  return el;
}

function fieldCanvas(n, paint, size = 512) {
  const full = new OffscreenCanvas(n, n), ctx = full.getContext('2d');
  const img = ctx.createImageData(n, n);
  paint(img.data);
  ctx.putImageData(img, 0, 0);
  const c = h('canvas', { width: size, height: size });
  c.getContext('2d').drawImage(full, 0, 0, size, size);
  return { preview: c, toBlob: () => full.convertToBlob({ type: 'image/png' }) };
}

export function MapsView(app) {
  const grid = h('div', { class: 'maps-grid' });
  const el = h('div', { class: 'view maps-view' }, grid);
  let urls = [];

  function card(title, note, preview, getBlob, filename) {
    return h('div', { class: 'map-card' }, h('div', { class: 'map-preview' }, preview),
      h('div', { class: 'map-foot' }, h('div', {}, h('b', {}, title), h('div', { class: 'muted small' }, note)),
        h('button', { class: 'btn ghost icon-only', title: 'Download', onclick: async () => saveBlob(await getBlob(), filename) }, icon('download', 14))));
  }

  el.refresh = () => {
    urls.forEach(URL.revokeObjectURL); urls = [];
    const { blobs, derived, base } = app.rt, cards = [];
    const img = (name, title, note, file) => {
      if (!blobs[name]) return;
      const url = URL.createObjectURL(blobs[name]); urls.push(url);
      cards.push(card(title, note, h('img', { src: url, alt: title }), async () => blobs[name], file));
    };
    img('sketch', 'Layout', 'What you painted', 'layout.png');
    img('satellite', 'Satellite', 'Generated colour, top-down', 'satellite.jpg');
    img('depth', 'Depth', 'Perception: elevation as a colour code', 'depth.png');
    img('normals', 'Normals', 'Perception: surface direction', 'normals.png');
    img('watermap', 'Water mask', 'Perception: water surfaces in the generated image', 'water_mask.png');
    if (derived) {
      const n = derived.n;
      const gray = (get) => (d) => { for (let i = 0; i < n * n; i++) { const v = get(i); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; } };
      const add = (title, note, paint, file) => { const f = fieldCanvas(n, paint); cards.push(card(title, note, f.preview, f.toBlob, file)); };
      add('Height', 'Fused and eroded (preview is 8-bit; export is 16-bit)', gray((i) => derived.height[i] * 255), 'height_preview.png');
      const k = (app.current.world.reliefM / (app.current.world.sizeKm * 1000)) * n;
      add('Slope', 'Steepness', gray((i) => Math.atan(Math.hypot(derived.grad[i * 2], derived.grad[i * 2 + 1]) * k) / (Math.PI / 2) * 255), 'slope.png');
      ['Wear', 'Deposit', 'Flow', 'Occlusion'].forEach((t, c) => add(t, ['Where erosion removed material', 'Where sediment and talus settled', 'Water accumulation', 'Ambient occlusion'][c], gray((i) => derived.masks[i * 4 + c]), `${t.toLowerCase()}.png`));
      if (base?.water) add('Water', blobs.watermap ? 'From the water mask' : 'Lakes and sea from the painted layout', gray((i) => base.water[i] * 255), 'water.png');
    }
    grid.replaceChildren(...(cards.length ? cards : [h('p', { class: 'muted pad' }, 'Maps appear here once a terrain has been generated or imported.')]));
  };
  return el;
}
