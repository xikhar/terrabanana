// Everything drawn on top of the app during the demo film: title, captions, the big slider, the end card.
// Nothing here animates on its own; the director sets every value for the frame it is drawing.

import { h, icon } from '../ui/dom.js';

export function createOverlay() {
  const title = h('div', { class: 'demo-title' }, h('div', { class: 'dt-a' }, 'Nano Banana 3'), h('div', { class: 'dt-b' }, 'terrain generation'));
  const scrim = h('div', { class: 'demo-scrim' });
  const kicker = h('div', { class: 'dc-kicker' }), captionText = h('div', { class: 'dc-text' });
  const caption = h('div', { class: 'demo-caption' }, kicker, captionText);
  const sLabel = h('span', { class: 'ds-label' }), sValue = h('span', { class: 'ds-value' });
  const sFill = h('div', { class: 'ds-fill' }), sThumb = h('div', { class: 'ds-thumb' });
  const slider = h('div', { class: 'demo-panel demo-slider' }, h('div', { class: 'ds-head' }, sLabel, sValue), h('div', { class: 'ds-track' }, sFill, sThumb));
  const chips = h('div', { class: 'demo-panel demo-chips' });
  const cursor = h('div', { class: 'demo-cursor' });
  const flash = h('div', { class: 'demo-flash' });
  const end = h('div', { class: 'demo-end' },
    h('div', { class: 'de-brand' }, h('span', { class: 'de-mark' }, icon('mountain', 78)), 'Terrabanana'),
    h('div', { class: 'de-line' }, 'Paint a map. Nano Banana 3 builds the terrain.'),
    h('div', { class: 'de-small' }, 'Runs in your browser · bring your own fal key'));
  const fade = h('div', { class: 'demo-fade' });
  const loading = h('div', { class: 'demo-loading' });
  const root = h('div', { class: 'demo-layer' }, scrim, title, caption, slider, chips, cursor, end, flash, fade, loading);
  document.body.append(root);
  // the overlay is laid out for a 1920-wide frame, whatever size the page is drawn at
  const zoom = () => innerWidth / 1920;
  const fit = () => { root.style.zoom = zoom(); };
  fit();
  addEventListener('resize', fit);

  const show = (el, a, y = 0) => { el.style.opacity = a; el.style.visibility = a > 0.001 ? 'visible' : 'hidden'; if (y != null) el.style.setProperty('--y', `${y}px`); };

  return {
    /** page pixels -> overlay pixels */
    px: (v) => v / zoom(),
    loading(text) { loading.textContent = text || ''; loading.style.display = text ? '' : 'none'; },
    /** @param {object} f  one frame: { title, caption: {kicker, text, a}, slider, chips, cursor, flash, end, fade } */
    set(f) {
      title.style.marginLeft = `${(f.cx ?? 960) * 2 - 1920}px`;
      show(title, f.title || 0, (1 - (f.title || 0)) * -26);
      show(scrim, Math.max(f.title || 0, f.end || 0) * 1);
      scrim.classList.toggle('strong', Boolean(f.end));
      show(caption, f.caption ? f.caption.a : 0, f.caption ? (1 - f.caption.a) * 10 : 0);
      if (f.caption) { kicker.textContent = f.caption.kicker; captionText.textContent = f.caption.text; caption.classList.toggle('side', Boolean(f.caption.side)); }
      show(slider, f.slider ? f.slider.a : 0, f.slider ? (1 - f.slider.a) * 30 : 0);
      if (f.slider) {
        sLabel.textContent = f.slider.label; sValue.textContent = f.slider.value;
        sFill.style.width = `${f.slider.frac * 100}%`; sThumb.style.left = `${f.slider.frac * 100}%`;
      }
      show(chips, f.chips ? f.chips.a : 0, f.chips ? (1 - f.chips.a) * 30 : 0);
      if (f.chips) chips.replaceChildren(...f.chips.items.map((label, i) => h('span', { class: `dch ${i === f.chips.active ? 'on' : ''}` }, label)));
      show(cursor, f.cursor ? 1 : 0, null);
      if (f.cursor) Object.assign(cursor.style, { left: `${f.cursor.x}px`, top: `${f.cursor.y}px`, width: `${f.cursor.d}px`, height: `${f.cursor.d}px`, background: `${f.cursor.colour}55` });
      show(flash, f.flash || 0, null);
      show(end, f.end || 0, (1 - (f.end || 0)) * 24);
      show(fade, f.fade || 0, null);
    },
  };
}
