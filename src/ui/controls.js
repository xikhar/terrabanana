// Form controls bound to a dotted path in the current project.

import { h, icon } from './dom.js';
import { getPath } from '../core/store.js';

function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label', title: hint || '' }, label), control);
}

export function range(app, def) {
  const fmt = def.format || ((v) => (def.step < 1 ? Number(v).toFixed(def.step < 0.1 ? 2 : 1) : String(v)));
  const value = h('span', { class: 'field-value' });
  const input = h('input', { type: 'range', min: def.min, max: def.max, step: def.step });
  const sync = (p) => { const v = getPath(p, def.path); input.value = v; value.textContent = fmt(v) + (def.unit || ''); };
  input.addEventListener('input', () => { value.textContent = fmt(+input.value) + (def.unit || ''); app.update(def.path, +input.value, def.effect); });
  const el = h('div', { class: 'field range' }, h('div', { class: 'field-row' }, h('span', { class: 'field-label', title: def.hint || '' }, def.label), value), input);
  el.sync = sync;
  return el;
}

export function select(app, def) {
  const input = h('select', {}, def.options.map((o) => h('option', { value: o.value }, o.label)));
  input.addEventListener('change', () => {
    const raw = input.value, opt = def.options.find((o) => String(o.value) === raw);
    app.update(def.path, opt.value, def.effect);
    def.onPick?.(opt.value);
  });
  const el = field(def.label, input, def.hint);
  el.sync = (p) => { input.value = String(getPath(p, def.path)); };
  return el;
}

export function toggle(app, def) {
  const input = h('input', { type: 'checkbox' });
  input.addEventListener('change', () => app.update(def.path, input.checked, def.effect));
  const el = h('label', { class: 'field toggle' }, h('span', { class: 'field-label', title: def.hint || '' }, def.label), input, h('span', { class: 'switch' }));
  el.sync = (p) => { input.checked = Boolean(getPath(p, def.path)); };
  return el;
}

export function number(app, def) {
  const input = h('input', { type: 'number', min: def.min, max: def.max, step: def.step || 1 });
  input.addEventListener('change', () => app.update(def.path, +input.value, def.effect));
  const extra = def.action ? h('button', { class: 'btn ghost icon-only', title: def.action.title, onclick: (e) => { e.preventDefault(); def.action.run(); } }, icon(def.action.icon)) : null;
  const el = field(def.label, h('div', { class: 'with-action' }, input, extra), def.hint);
  el.sync = (p) => { input.value = getPath(p, def.path); };
  return el;
}

export function textarea(app, def) {
  const input = h('textarea', { rows: def.rows || 3, placeholder: def.placeholder || '' });
  input.addEventListener('input', () => app.update(def.path, input.value, def.effect));
  const el = h('div', { class: 'field block' }, h('span', { class: 'field-label' }, def.label), input);
  el.sync = (p) => { if (document.activeElement !== input) input.value = getPath(p, def.path) || ''; };
  return el;
}

export function section(title, children, { open = true, id } = {}) {
  const body = h('div', { class: 'section-body' }, children);
  const el = h('section', { class: `section ${open ? 'open' : ''}`, 'data-id': id || title },
    h('button', { class: 'section-head', onclick: () => el.classList.toggle('open') }, h('span', {}, title), icon('chevron', 14)), body);
  el.sync = (p) => { for (const c of body.children) c.sync?.(p); };
  return el;
}

const BUILDERS = { range, select, toggle, number, textarea };
export const build = (app, def) => BUILDERS[def.type](app, def);
