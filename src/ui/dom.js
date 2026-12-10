// Tiny DOM helpers and the icon set.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

const paths = {
  plus: 'M12 5v14M5 12h14',
  key: 'M15 7a4 4 0 1 1-3.9 5H8v3H5v3H2v-3l6.1-6.1A4 4 0 0 1 15 7zm1.5 2.5h.01',
  download: 'M12 3v12m0 0-4-4m4 4 4-4M4 19h16',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  brush: 'M4 20c3 0 4-2 4-4l9-9a2 2 0 0 0-3-3l-9 9c-2 0-4 1-4 4 0 1-1 2-2 2 1 1 3 1 5 1z',
  bucket: 'M5 11 12 4l7 7-7 7zM3 20h18M19 13c1 2 2 3 2 4a2 2 0 0 1-4 0c0-1 1-2 2-4z',
  undo: 'M9 7 4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2',
  redo: 'm15 7 5 5-5 5m5-5H10a5 5 0 0 0 0 10h2',
  image: 'M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15 9h.01',
  mountain: 'M3 19 10 6l4 7 2-3 5 9z',
  layers: 'm12 3 9 5-9 5-9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  dice: 'M5 5h14v14H5zM9 9h.01M15 15h.01M12 12h.01M15 9h.01M9 15h.01',
  chevron: 'm6 9 6 6 6-6',
  x: 'M6 6l12 12M18 6 6 18',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 20h16',
  eraser: 'm7 21-4-4L14 6l6 6-9 9zm0 0h13',
  frame: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
};
export function icon(name, size = 16) {
  return h('span', { class: 'icon', html: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name] || ''}"/></svg>` });
}

export function toast(message, kind = 'info') {
  let host = document.querySelector('.toasts');
  if (!host) { host = h('div', { class: 'toasts' }); document.body.append(host); }
  const el = h('div', { class: `toast ${kind}` }, message);
  host.append(el);
  setTimeout(() => el.classList.add('out'), kind === 'error' ? 7000 : 3200);
  setTimeout(() => el.remove(), kind === 'error' ? 7400 : 3600);
}

export function dialog(title, body, actions = []) {
  const close = () => wrap.remove();
  const wrap = h('div', { class: 'dialog-backdrop', onmousedown: (e) => { if (e.target === wrap) close(); } },
    h('div', { class: 'dialog' },
      h('div', { class: 'dialog-head' }, h('h2', {}, title), h('button', { class: 'btn ghost icon-only', onclick: close, title: 'Close' }, icon('x'))),
      h('div', { class: 'dialog-body' }, body),
      actions.length ? h('div', { class: 'dialog-foot' }, actions.map((a) => h('button', { class: `btn ${a.primary ? 'primary' : ''}`, onclick: () => a.run(close) }, a.label))) : null));
  document.body.append(wrap);
  return close;
}

export const fmtBytes = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(0)} MB` : `${(b / 1e3).toFixed(0)} KB`);
