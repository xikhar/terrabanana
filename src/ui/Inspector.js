// Right column: everything that shapes the current terrain, grouped the way terrain tools group it.

import { h, icon, toast } from './dom.js';
import { build, section } from './controls.js';
import { PRESETS, RESOLUTIONS } from '../core/project.js';
import { LAYERS } from '../viewer/shaders.js';
import { openImportDialog, openSampleDialog } from './dialogs.js';

const pct = (v) => `${Math.round(v * 100)}%`;
const deg = (v) => `${Math.round(v)}°`;

export function Inspector(app) {
  const progress = h('div', { class: 'progress' });
  const generateBtn = h('button', { class: 'btn primary wide', onclick: () => app.generate() }, icon('sparkle'), 'Generate terrain');
  const diag = h('div', { class: 'diagnostics' });

  const defs = {
    generate: [
      { type: 'select', path: 'prompt.preset', label: 'Preset', options: Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.name })), onPick: (v) => app.applyPreset(v) },
      { type: 'textarea', path: 'prompt.style', label: 'Landscape style', rows: 3, placeholder: 'Describe the landscape: climate, season, rock, vegetation…' },
      { type: 'select', path: 'prompt.resolution', label: 'Map size', options: RESOLUTIONS.map((r) => ({ value: r, label: `${r} (${r === '2K' ? 'fast' : r === '4K' ? 'recommended' : 'slow, large'})` })), hint: 'Size of the generated satellite, depth and normal maps' },
      { type: 'select', path: 'prompt.thinking', label: 'Thinking', options: ['minimal', 'medium', 'high'].map((v) => ({ value: v, label: v })) },
      { type: 'number', path: 'prompt.seed', label: 'Seed', min: 0, max: 999999, action: { icon: 'dice', title: 'New seed', run: () => { app.update('prompt.seed', Math.floor(Math.random() * 100000)); app.emit(); } } },
    ],
    world: [
      { type: 'range', path: 'world.sizeKm', label: 'World size', min: 2, max: 80, step: 1, unit: ' km', effect: 'world', hint: 'Width of the square of land the image covers' },
      { type: 'range', path: 'world.reliefM', label: 'Relief', min: 100, max: 6000, step: 50, unit: ' m', effect: 'world', hint: 'Height from the lowest to the highest point' },
      { type: 'range', path: 'look.heightScale', label: 'Vertical exaggeration', min: 0.3, max: 3, step: 0.05, format: (v) => `${v.toFixed(2)}×`, effect: 'look' },
    ],
    shape: [
      { type: 'select', path: 'shape.heightRes', label: 'Height grid', options: [{ value: 1024, label: '1K (fast)' }, { value: 2048, label: '2K' }], effect: 'build' },
      { type: 'range', path: 'shape.detailSigma', label: 'Fine relief band', min: 8, max: 64, step: 2, effect: 'build', hint: 'Below this size relief comes from the normal map, above it from the depth map' },
      { type: 'toggle', path: 'shape.erosion.enabled', label: 'Erosion', effect: 'derive' },
      { type: 'range', path: 'shape.erosion.strength', label: 'Erosion strength', min: 0, max: 1, step: 0.05, format: pct, effect: 'derive' },
      { type: 'range', path: 'shape.erosion.thermal', label: 'Thermal (talus)', min: 0, max: 1, step: 0.05, format: pct, effect: 'derive' },
      { type: 'range', path: 'shape.erosion.talusDeg', label: 'Repose angle', min: 25, max: 50, step: 1, format: deg, effect: 'derive' },
    ],
    materials: [
      { type: 'range', path: 'look.satelliteMix', label: 'Colour: rules ↔ satellite', min: 0, max: 1, step: 0.05, format: pct, effect: 'look', hint: '0% paints purely from slope, height and erosion maps; 100% keeps the generated colours' },
      { type: 'range', path: 'look.imageGuide', label: 'Follow image regions', min: 0, max: 1, step: 0.05, format: pct, effect: 'look', hint: 'How much the satellite colour decides which material goes where' },
      { type: 'range', path: 'look.snowLine', label: 'Snow line', min: 0.2, max: 1.05, step: 0.01, format: pct, effect: 'look' },
      { type: 'range', path: 'look.snowAmount', label: 'Snow amount', min: 0, max: 1, step: 0.05, format: pct, effect: 'look' },
      { type: 'range', path: 'look.snowSlopeDeg', label: 'Snow slope limit', min: 20, max: 75, step: 1, format: deg, effect: 'look' },
      { type: 'range', path: 'look.rockSlopeDeg', label: 'Rock above slope', min: 15, max: 65, step: 1, format: deg, effect: 'look' },
      { type: 'range', path: 'look.screeAmount', label: 'Scree', min: 0, max: 1, step: 0.05, format: pct, effect: 'look' },
      { type: 'range', path: 'look.treeLine', label: 'Vegetation limit', min: 0.1, max: 1, step: 0.01, format: pct, effect: 'look' },
      { type: 'range', path: 'look.sandLevel', label: 'Sand below', min: 0, max: 0.4, step: 0.01, format: pct, effect: 'look' },
      { type: 'range', path: 'look.textureScale', label: 'Texture scale', min: 0.3, max: 4, step: 0.1, format: (v) => `${v.toFixed(1)}×`, effect: 'look' },
      { type: 'range', path: 'look.detailNormal', label: 'Fine relief shading', min: 0, max: 2, step: 0.05, format: pct, effect: 'look' },
      { type: 'range', path: 'look.closeDetail', label: 'Close-up surface detail', min: 0, max: 2, step: 0.05, format: pct, effect: 'look' },
      { type: 'toggle', path: 'look.water', label: 'Water surfaces', effect: 'look' },
    ],
    light: [
      { type: 'range', path: 'look.sunAzimuth', label: 'Sun direction', min: 0, max: 360, step: 1, format: deg, effect: 'look' },
      { type: 'range', path: 'look.sunElevation', label: 'Sun height', min: 2, max: 88, step: 1, format: deg, effect: 'look' },
      { type: 'range', path: 'look.shadows', label: 'Shadows', min: 0, max: 1, step: 0.05, format: pct, effect: 'look' },
      { type: 'range', path: 'look.occlusion', label: 'Ambient occlusion', min: 0, max: 1, step: 0.05, format: pct, effect: 'look' },
      { type: 'range', path: 'look.haze', label: 'Haze', min: 0, max: 2, step: 0.05, format: pct, effect: 'look' },
      { type: 'range', path: 'look.exposure', label: 'Exposure', min: 0.3, max: 2.5, step: 0.05, format: (v) => v.toFixed(2), effect: 'look' },
    ],
    view: [
      { type: 'select', path: 'look.layer', label: 'Show', options: LAYERS.map((l) => ({ value: l.id, label: l.name })), effect: 'look' },
      { type: 'select', path: 'look.meshRes', label: 'Mesh detail', options: [{ value: 512, label: '512² (light)' }, { value: 1024, label: '1024²' }, { value: 2048, label: '2048² (heavy)' }], effect: 'mesh' },
      { type: 'select', path: 'look.textureSize', label: 'Texture size', options: [{ value: 2048, label: '2K' }, { value: 4096, label: '4K' }, { value: 8192, label: '8K (needs a strong GPU)' }], effect: 'display' },
      { type: 'toggle', path: 'look.wireframe', label: 'Wireframe', effect: 'look' },
    ],
  };

  const sections = [
    section('Generate', [
      ...defs.generate.map((d) => build(app, d)),
      generateBtn,
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => openImportDialog(app) }, icon('upload', 14), 'Import maps'),
        h('button', { class: 'btn', onclick: () => openSampleDialog(app) }, icon('image', 14), 'Samples')),
      progress,
    ]),
    section('World', defs.world.map((d) => build(app, d))),
    section('Shape & erosion', [...defs.shape.map((d) => build(app, d)), diag]),
    section('Materials', defs.materials.map((d) => build(app, d))),
    section('Light & atmosphere', defs.light.map((d) => build(app, d)), { open: false }),
    section('View', defs.view.map((d) => build(app, d)), { open: false }),
  ];
  const el = h('aside', { class: 'inspector' }, sections);

  function syncDiagnostics(p) {
    const d = p?.diagnostics, s = p?.stats;
    if (!d) { diag.replaceChildren(); return; }
    const row = (k, v, good) => h('div', { class: `diag-row ${good == null ? '' : good ? 'good' : 'warn'}` }, h('span', {}, k), h('b', {}, v));
    diag.replaceChildren(...[
      h('div', { class: 'diag-title' }, 'Reconstruction quality'),
      row('Depth on exact legend', `${d.depthOnLegendPct}%`, d.depthOnLegendPct > 95),
      d.depthFromHuePct > 1 ? row('Depth read from hue (shaded map)', `${d.depthFromHuePct}%`) : null,
      d.depthUnreadablePct > 0.5 ? row('Depth unreadable', `${d.depthUnreadablePct}%`, false) : null,
      row('Height codes used', String(d.depthCodesUsed), d.depthCodesUsed > 500),
      row('Depth ↔ normals agreement', d.depthNormalAgreement.toFixed(2), d.depthNormalAgreement > 0.6),
      row('Fine relief from normals', `${d.detailStdPctOfRelief}% of relief`),
      d.waterSource ? row('Water surfaces from', { mask: 'generated mask', layout: 'painted lakes', none: 'none' }[d.waterSource], d.waterSource === 'mask') : null,
      s ? row('Slope median / steepest 5%', `${s.slopeMedianDeg}° / ${s.slopeP95Deg}°`) : null].filter(Boolean));
  }

  app.onProject((p) => { if (p) { for (const s of sections) s.sync(p); syncDiagnostics(p); } });
  app.store.subscribe((s) => {
    const b = s.busy;
    generateBtn.disabled = Boolean(b);
    if (!b) { progress.replaceChildren(); return; }
    progress.replaceChildren(
      ...(b.quiet ? [] : [h('div', { class: 'progress-title' }, b.title)]),
      ...b.steps.map((st) => h('div', { class: `progress-step ${st.state}` }, h('span', { class: 'dot' }), st.label, st.note && st.state === 'run' ? h('em', {}, ` ${String(st.note).toLowerCase().replace(/_/g, ' ')}`) : null)),
      b.label ? h('div', { class: 'progress-bar' }, h('div', { style: { width: `${Math.round(b.frac * 100)}%` } })) : null,
      b.label ? h('div', { class: 'progress-label' }, b.label) : null);
  });
  return el;
}
