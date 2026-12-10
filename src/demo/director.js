// Demo film mode (open the app with ?demo, or ?demo=paint-desert for another film in timeline.js). Builds
// the film's terrains in memory, then draws any moment of it on request: window.__demo.seek(seconds). demo/record.mjs steps through it frame by frame;
// ?demo&play plays it live. Nothing is written to browser storage.

import './demo.css';
import { newProject } from '../core/project.js';
import { PALETTE } from '../core/palette.js';
import { buildHeight, deriveTerrain } from '../pipeline/index.js';
import { thumbnail } from '../pipeline/images.js';
import { createOverlay } from './overlay.js';
import { backdrop, makeSlab } from './stage.js';
import { FILMS, TERRAINS, FPS, ramp, ease, lerp } from './timeline.js';

const BASE = import.meta.env.BASE_URL;
const rad = (d) => (d * Math.PI) / 180;

async function loadTerrain(app, id, def, fast) {
  const viewer = app.viewer;
  const get = async (f) => {
    const r = await fetch(`${BASE}${def.dir}${f}`);
    if (!r.ok) throw new Error(`Demo asset missing: ${def.dir}${f}`);
    return r.blob();
  };
  const [sketch, satellite, depth, normals, watermap] = await Promise.all(['sketch.png', 'satellite.jpg', 'depth.png', 'normals.png', 'water.png'].map(get));
  const worldM = def.worldKm * 1000, reliefM = def.reliefM;
  const base = await buildHeight({ depth, normals, sketch, watermap }, { heightRes: fast ? 1024 : 2048, detailSigma: 24 });
  const erosion = { enabled: true, strength: 0.35, droplets: fast ? 120000 : 400000, thermal: 0.4, talusDeg: 38 };
  const out = await deriveTerrain(base.height, base.n, { worldM, reliefM, erosion, seed: 7 });
  const project = { ...newProject(def.name), id: `demo-${id}`, stage: 'generated', thumb: await thumbnail(satellite), sourceSize: 4096, diagnostics: base.diagnostics, stats: out.stats };
  project.world = { sizeKm: def.worldKm, reliefM };
  project.look = { ...project.look, ...def.look };
  const t = {
    n: base.n, height: out.height, grad: out.grad, masks: out.masks, water: base.water, satellite, aiNormal: normals, sketch,
    worldM, reliefM, detailScale: base.diagnostics.detailScale, normalSign: base.diagnostics.normalSign,
    displaySize: fast ? 2048 : 4096, meshRes: 1024,
  };
  const layout = await (await fetch(`${BASE}${def.strokes}`)).json();
  // the reveal starts from the painting exactly as the canvas draws it
  app.paint.canvas.replay(layout, 1);
  t.sketch = await app.paint.canvas.toBlob();
  const bundle = await viewer.prepare(t);
  return { id, def, project, t, layout, bundle, slab: makeSlab(t, bundle.geometry) };
}

export function startDemo(app) {
  const q = new URLSearchParams(location.search), fast = q.has('fast');
  const film = FILMS[q.get('demo')] || FILMS.main;
  const demo = (window.__demo = { duration: film.duration, fps: FPS, ready: null, seek: null, error: null });
  demo.ready = boot(app, fast, demo, film).catch((err) => { demo.error = String(err?.stack || err); console.error(err); throw err; });
  if (q.has('play')) demo.ready.then(() => {
    const t0 = performance.now() - (parseFloat(q.get('play')) || 0) * 1000;
    const tick = async () => { await demo.seek(((performance.now() - t0) / 1000) % film.duration); requestAnimationFrame(tick); };
    tick();
  });
  else if (q.has('t')) demo.ready.then(() => demo.seek(parseFloat(q.get('t')) || 0));
}

async function boot(app, fast, demo, film) {
  const SHOTS = film.shots, DURATION = film.duration;
  document.body.classList.add('demo');
  const shell = document.querySelector('.shell');
  shell.classList.add('demo');
  app.saveSoon = app.sketchSoon = app.deriveSoon = app.buildSoon = () => {};     // the film never touches storage
  const overlay = createOverlay();
  const viewer = app.viewer;
  viewer.setManual(true);
  viewer.renderer.setPixelRatio(devicePixelRatio * (fast ? 1 : 2));               // supersampled for the recording
  viewer.sky.visible = false;
  viewer.scene.background = backdrop();

  const items = {};
  for (const id of new Set(SHOTS.map((s) => s.terrain))) {
    overlay.loading(`Building ${TERRAINS[id].name}…`);
    items[id] = await loadTerrain(app, id, TERRAINS[id], fast);
  }
  demo.items = items;

  // the project list as the film opens: three finished terrains
  app.store.set({ projects: ['alpine', 'desert', 'island'].filter((id) => items[id]).map((id) => items[id].project), currentId: null, keySet: true, view: 'paint' });
  const swatches = [...document.querySelectorAll('.swatch')], centre = document.querySelector('.center');

  // where the paint canvas sits when the interface is folded away, so the 3D view can start on the same square
  shell.style.setProperty('--k', 1);
  const canvasEl = app.paint.canvas.canvas;
  const rect = () => { const r = canvasEl.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, size: r.width, left: r.left, top: r.top }; };
  const pr = rect();
  const topDown = {
    az: 0, polar: 0, dist: innerHeight / (pr.size * 2 * Math.tan(rad(20))),
    at: [0.5 - (pr.cx - innerWidth / 2) / pr.size, 0.5 - (pr.cy - innerHeight / 2) / pr.size, 0],
  };

  let active = null;                                   // terrain currently in the viewer
  function groundAt(t, x, z, scale) {
    const u = x / t.worldM + 0.5, v = z / t.worldM + 0.5;
    if (u < 0 || v < 0 || u > 1 || v > 1) return 0;
    const i = Math.min(Math.floor(u * t.n), t.n - 1), j = Math.min(Math.floor(v * t.n), t.n - 1);
    return t.height[j * t.n + i] * t.reliefM * scale;
  }
  function placeCamera(c, t, scale) {
    const W = t.worldM, az = rad(c.az), po = rad(c.polar), d = c.dist * W, cam = viewer.camera;
    const tx = (c.at[0] - 0.5) * W, ty = c.at[2] * t.reliefM * scale, tz = (c.at[1] - 0.5) * W;
    let x = tx + d * Math.sin(po) * Math.sin(az), y = ty + d * Math.cos(po), z = tz + d * Math.sin(po) * Math.cos(az);
    y = Math.max(y, groundAt(t, x, z, scale) + W * 0.012);
    cam.position.set(x, y, z);
    cam.up.set(-Math.cos(po) * Math.sin(az), Math.sin(po), -Math.cos(po) * Math.cos(az));
    cam.lookAt(tx, ty, tz);
    cam.near = W / 3000; cam.far = W * 40;
    cam.updateProjectionMatrix();
  }

  demo.seek = async (time) => {
    const t = Math.min(Math.max(time, 0), DURATION - 1e-4);
    const shot = SHOTS.find((s) => t < s.end) || SHOTS[SHOTS.length - 1];
    const s = { t, tau: t - shot.start, dur: shot.end - shot.start, u: (t - shot.start) / (shot.end - shot.start) };
    const item = items[shot.terrain], view = shot.view || 'terrain';
    const frame = { title: shot.title?.(s) || 0, flash: shot.flash?.(s) || 0, end: shot.card?.(s) || 0, fade: shot.fade?.(s) || 0 };

    const st = app.store.get();
    if (st.view !== view || st.currentId !== item.project.id) {
      app.rt.derived = item.t;
      const listed = st.projects.some((p) => p.id === item.project.id) ? st.projects : [item.project, ...st.projects];
      app.store.set({ view, currentId: item.project.id, projects: listed });
      app.emit();
    }
    shell.style.setProperty('--k', shot.ui ? shot.ui(s) : 1);

    const appear = Math.min(ramp(s.tau, 0.02, 0.2), 1 - ramp(s.tau, s.dur - 0.12, s.dur));
    if (shot.caption) frame.caption = { kicker: shot.caption[0], text: shot.caption[1], a: appear, side: view === 'paint' };
    const cr = centre.getBoundingClientRect();
    frame.cx = overlay.px(cr.left + cr.width / 2);

    if (view === 'paint') {
      const tip = app.paint.canvas.replay(item.layout, shot.paint(s));
      const p = shot.paint(s);
      if (tip) swatches.forEach((el, i) => el.classList.toggle('active', PALETTE[i].hex.toLowerCase() === tip.colour.toLowerCase()));
      if (tip && p > 0 && p < 1) { const r = rect(), k = r.size / 1024; frame.cursor = { x: overlay.px(r.left + tip.x * k), y: overlay.px(r.top + tip.y * k), d: overlay.px(tip.width * k), colour: tip.colour }; }
    } else {
      if (active !== item.id) {
        if (active) viewer.scene.remove(items[active].slab);
        viewer.use(item.bundle, { keepCamera: true });
        viewer.scene.add(item.slab);
        active = item.id;
      }
      const look = { ...item.project.look, ...(shot.look || {}) };
      if (shot.slider) {
        const sl = shot.slider, v = lerp(sl.from, sl.to, ease(ramp(s.tau, 0.3, s.dur - 0.35)));
        look[sl.key] = v;
        frame.slider = { label: sl.label, value: sl.format(v), frac: (v - sl.min) / (sl.max - sl.min), a: appear };
      }
      if (shot.layers) {
        const i = Math.min(Math.floor(s.u * shot.layers.length), shot.layers.length - 1);
        look.layer = shot.layers[i][0];
        frame.chips = { items: shot.layers.map((l) => l[1]), active: i, a: appear };
      }
      viewer.setLook(look);
      const fx = shot.fx ? shot.fx(s) : null;
      viewer.setFx(fx);
      item.slab.update(look.heightScale, fx);
      viewer.resize();
      placeCamera(shot.cam(s, { topDown }), item.t, look.heightScale);
      viewer.render();
    }
    overlay.set(frame);
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
  };

  overlay.loading('');
  await demo.seek(0);
  return true;
}
