// Left column: the list of terrains, and the bundled samples (one click, no key needed).

import { h, icon } from './dom.js';
import { SAMPLES, sampleUrl } from '../core/samples.js';

export function Sidebar(app) {
  const list = h('div', { class: 'project-list' });
  const el = h('aside', { class: 'sidebar' },
    h('button', { class: 'btn primary wide', onclick: () => app.create() }, icon('plus'), 'New terrain'),
    h('div', { class: 'sidebar-title' }, 'Terrains'),
    list,
    h('div', { class: 'sidebar-title' }, 'Samples'),
    h('div', { class: 'sample-list' }, SAMPLES.map((sample) => h('button', { class: 'sample-row', 'data-sample': sample.id, title: `${sample.note}. Opens as its own terrain; no key needed.`, onclick: () => app.openSample(sample.id) },
      h('img', { class: 'project-thumb', src: sampleUrl(sample, 'thumb.jpg'), alt: '' }),
      h('span', { class: 'project-text' }, h('span', { class: 'project-name' }, sample.name), h('span', { class: 'project-meta' }, sample.note))))));

  let editing = null;
  function render(s) {
    list.replaceChildren(...s.projects.map((p) => {
      const active = p.id === s.currentId;
      const name = h('span', { class: 'project-name', title: 'Double-click to rename' }, p.name);
      name.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        editing = p.id;
        const input = h('input', { class: 'project-rename', value: p.name });
        const done = () => { editing = null; if (input.value.trim() && p.id === app.store.get().currentId) app.rename(input.value.trim()); else render(app.store.get()); };
        input.addEventListener('blur', done);
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') input.blur(); if (ev.key === 'Escape') { input.value = p.name; input.blur(); } });
        name.replaceWith(input); input.focus(); input.select();
      });
      return h('div', { class: `project ${active ? 'active' : ''}`, onclick: () => !active && editing !== p.id && app.select(p.id) },
        p.thumb ? h('img', { class: 'project-thumb', src: p.thumb, alt: '' }) : h('div', { class: 'project-thumb empty' }, icon('mountain', 18)),
        h('div', { class: 'project-text' }, name,
          h('span', { class: 'project-meta' }, p.stage === 'generated' ? `${p.world.sizeKm} km · ${p.sourceSize ? `${Math.round(p.sourceSize / 1024)}K` : 'maps'}` : 'Draft layout')),
        h('div', { class: 'project-actions' },
          h('button', { class: 'btn ghost icon-only', title: 'Duplicate', onclick: (e) => { e.stopPropagation(); app.duplicate(p.id); } }, icon('copy', 14)),
          h('button', { class: 'btn ghost icon-only', title: 'Delete', onclick: (e) => { e.stopPropagation(); if (confirm(`Delete "${p.name}"? This removes its maps from this browser.`)) app.remove(p.id); } }, icon('trash', 14))));
    }));
  }
  app.store.subscribe((s) => {
    render(s);
    const open = s.projects.find((p) => p.id === s.currentId)?.sample;
    el.querySelectorAll('.sample-row').forEach((row) => row.classList.toggle('active', row.dataset.sample === open));
  });
  return el;
}
