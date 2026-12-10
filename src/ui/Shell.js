// Page layout: top bar, sidebar, central view, inspector.

import { h, icon } from './dom.js';
import { Sidebar } from './Sidebar.js';
import { Inspector } from './Inspector.js';
import { PaintView, TerrainView, MapsView } from './views.js';
import { openKeyDialog, openExportDialog } from './dialogs.js';

const TABS = [['paint', 'Paint', 'brush'], ['terrain', 'Terrain', 'mountain'], ['maps', 'Maps', 'layers']];

export function Shell(app) {
  app.openKeyDialog = () => openKeyDialog(app);
  const name = h('input', { class: 'title-input', spellcheck: false, onchange: () => app.rename(name.value.trim() || 'Untitled terrain') });
  const tabs = TABS.map(([id, label, ic]) => h('button', { class: 'tab', 'data-view': id, onclick: () => app.setView(id) }, icon(ic, 14), label));
  const keyBtn = h('button', { class: 'btn', onclick: () => openKeyDialog(app) }, icon('key', 14), h('span', {}, 'Add fal key'));
  const status = h('div', { class: 'status' });
  const views = { paint: PaintView(app), terrain: TerrainView(app), maps: MapsView(app) };

  const el = h('div', { class: 'shell' },
    h('header', { class: 'topbar' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, icon('mountain', 16)), 'Terrabanana'),
      name,
      h('nav', { class: 'tabs' }, tabs),
      h('div', { class: 'spacer' }),
      status,
      h('button', { class: 'btn', onclick: () => openExportDialog(app) }, icon('download', 14), 'Export'),
      keyBtn),
    Sidebar(app),
    h('main', { class: 'center' }, Object.values(views)),
    Inspector(app));

  let lastView = null;
  app.store.subscribe((s) => {
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.view === s.view));
    for (const [id, v] of Object.entries(views)) v.classList.toggle('active', id === s.view);
    if (s.view === 'maps' && (lastView !== 'maps' || !s.busy)) views.maps.refresh();
    if (s.view === 'terrain' && lastView !== 'terrain') requestAnimationFrame(() => app.viewer.resize());
    lastView = s.view;
    keyBtn.classList.toggle('set', s.keySet);
    keyBtn.lastChild.textContent = s.keySet ? 'fal key' : 'Add fal key';
    status.textContent = s.busy ? (s.busy.label || s.busy.title) : '';
    status.classList.toggle('on', Boolean(s.busy));
    if (document.activeElement !== name) name.value = app.current?.name || '';
  });
  app.onProject((p) => { if (p && document.activeElement !== name) name.value = p.name; });
  return el;
}
