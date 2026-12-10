// Application controller: owns the project list, the current project's runtime data, and every action
// the interface can trigger. Views read from it and call back into it; they do not talk to each other.

import { createStore, setPath, debounce } from './core/store.js';
import { newProject, PRESETS, PIPELINE } from './core/project.js';
import { SAMPLES, sampleUrl } from './core/samples.js';
import * as db from './storage/projects.js';
import { hasKey } from './fal/client.js';
import { generateMaps, GENERATION_STEPS } from './fal/generate.js';
import { buildHeight, deriveTerrain } from './pipeline/index.js';
import { thumbnail, imageSize } from './pipeline/images.js';
import { exportBundle, exportGlb, saveBlob } from './export/bundle.js';
import { toast } from './ui/dom.js';


export class App {
  constructor() {
    this.store = createStore({ projects: [], currentId: null, view: 'paint', busy: null, keySet: hasKey() });
    this.rt = { blobs: {}, base: null, derived: null };
    this.viewer = null;            // set by the terrain view
    this.paint = null;             // set by the paint view
    this.listeners = new Set();    // called with the current project whenever it changes
    this.saveSoon = debounce(() => this.current && db.saveProject(this.current), 400);
    this.deriveSoon = debounce(() => this.derive().catch((e) => this.fail(e)), 500);
    this.buildSoon = debounce(() => this.rebuild().catch((e) => this.fail(e)), 700);
    this.sketchSoon = debounce(() => this.saveSketch(), 900);
  }

  get current() { const s = this.store.get(); return s.projects.find((p) => p.id === s.currentId) || null; }
  onProject(fn) { this.listeners.add(fn); }
  emit() { for (const fn of this.listeners) fn(this.current); }
  fail(err) { console.error(err); this.store.set({ busy: null }); toast(err.message || String(err), 'error'); }

  async init() {
    let projects = await db.listProjects();
    if (!projects.length) { const p = newProject('My first terrain'); await db.saveProject(p); projects = [p]; }
    this.store.set({ projects });
    await this.select(projects[0].id);
  }

  // ---- project list ----
  replace(project) {
    this.store.set((s) => ({ projects: s.projects.map((p) => (p.id === project.id ? project : p)) }));
  }

  async create() {
    const p = newProject(`Terrain ${this.store.get().projects.length + 1}`);
    await db.saveProject(p);
    this.store.set((s) => ({ projects: [p, ...s.projects] }));
    await this.select(p.id);
    this.setView('paint');
  }

  async remove(id) {
    await db.deleteProject(id);
    const rest = this.store.get().projects.filter((p) => p.id !== id);
    if (!rest.length) { const p = newProject('My first terrain'); await db.saveProject(p); rest.push(p); }
    this.store.set({ projects: rest });
    if (this.store.get().currentId === id) await this.select(rest[0].id);
  }

  async duplicate(id) {
    const src = this.store.get().projects.find((p) => p.id === id);
    const copy = { ...structuredClone(src), ...(({ id: nid, createdAt, updatedAt }) => ({ id: nid, createdAt, updatedAt }))(newProject()), name: `${src.name} copy` };
    await db.duplicateProject(src, copy);
    this.store.set((s) => ({ projects: [copy, ...s.projects] }));
    await this.select(copy.id);
  }

  async select(id) {
    if (this.current && this.paintDirty) await this.saveSketch();
    this.store.set({ currentId: id });
    const p = this.current;
    this.rt = { blobs: {}, base: null, derived: null };
    this.viewer?.clear();
    for (const name of db.IMAGE_ASSETS) { const b = await db.getImage(id, name); if (b) this.rt.blobs[name] = b; }
    await this.paint?.setSketch(this.rt.blobs.sketch || null);
    this.emit();
    if (p.stage === 'generated' && this.rt.blobs.depth && this.rt.blobs.normals) {
      const base = p.pipeline === PIPELINE ? await db.getHeight(id, 'base') : null;   // older processing: rebuild from the maps
      if (base) {
        const w = await db.getBytes(id, 'water');
        this.rt.base = { ...base, water: w ? Float32Array.from(w, (v) => v / 255) : null };
        await this.derive({ keepCamera: false }).catch((e) => this.fail(e));
      } else await this.rebuild().catch((e) => this.fail(e));
      this.setView('terrain');
    } else this.setView('paint');
  }

  setView(view) { this.store.set({ view }); }

  // ---- editing ----
  /** effect: look | derive | build | mesh | display | none */
  update(path, value, effect = 'none') {
    const p = setPath(this.current, path, value);
    this.replace(p);
    this.saveSoon();
    if (effect === 'look') this.viewer?.setLook(p.look);
    else if (effect === 'derive' && this.rt.base) this.deriveSoon();
    else if (effect === 'build' && this.rt.blobs.depth) this.buildSoon();
    else if ((effect === 'mesh' || effect === 'display') && this.rt.derived) this.pushTerrain(true);
    else if (effect === 'world' && this.rt.base) this.deriveSoon();
  }

  rename(name) { this.update('name', name); this.store.set({}); }

  applyPreset(key) {
    const preset = PRESETS[key];
    let p = setPath(this.current, 'prompt.style', preset.style);
    p = setPath(p, 'world.sizeKm', preset.worldKm);
    p = setPath(p, 'world.reliefM', preset.reliefM);
    this.replace(p); this.saveSoon(); this.emit();
    if (this.rt.base) this.deriveSoon();
  }

  paintChanged() { this.paintDirty = true; this.sketchSoon(); }
  async saveSketch() {
    const p = this.current;
    if (!p || !this.paint) return;
    this.paintDirty = false;
    const blob = await this.paint.canvas.toBlob();
    this.rt.blobs.sketch = blob;
    await db.putImage(p.id, 'sketch', blob);
    if (p.stage !== 'generated') { this.replace({ ...this.current, thumb: await thumbnail(blob) }); this.saveSoon(); }
  }

  // ---- generation ----
  busy(title, steps) { this.store.set({ busy: { title, steps: steps.map((s) => ({ ...s, state: 'wait' })), label: '', frac: 0 } }); }
  step(id, state, note) {
    this.store.set((s) => (s.busy ? { busy: { ...s.busy, steps: s.busy.steps.map((x) => (x.id === id ? { ...x, state, note } : x)) } } : {}));
  }
  progress(label, frac) { this.store.set((s) => (s.busy ? { busy: { ...s.busy, label, frac } } : {})); }

  async generate() {
    if (!hasKey()) { this.openKeyDialog?.(); return; }
    const p = this.current;
    try {
      await this.saveSketch();
      this.busy('Generating terrain', GENERATION_STEPS);
      const maps = await generateMaps(this.rt.blobs.sketch, p, (id, state, note) => this.step(id, state, note));
      await this.adopt(maps, true);
    } catch (err) { this.fail(err); }
  }

  /** Bring in maps made elsewhere (or the bundled sample) and run the same processing. */
  async importMaps(maps) {
    try {
      this.busy('Importing maps', GENERATION_STEPS.slice(3));
      if (maps.sketch) { await db.putImage(this.current.id, 'sketch', maps.sketch); this.rt.blobs.sketch = maps.sketch; await this.paint?.setSketch(maps.sketch); }
      await this.adopt(maps, true);
    } catch (err) { this.fail(err); }
  }

  /** Open a bundled terrain as its own entry in the list: the one made earlier if it is still there, else a new one. */
  async openSample(id) {
    const sample = SAMPLES.find((x) => x.id === id);
    if (!sample || this.store.get().busy) return;
    const existing = this.store.get().projects.find((p) => p.sample === id && p.stage === 'generated');
    if (existing) { if (existing.id !== this.store.get().currentId) await this.select(existing.id); else this.setView('terrain'); return; }
    const p = { ...newProject(sample.name), sample: id };
    await db.saveProject(p);
    this.store.set((s) => ({ projects: [p, ...s.projects] }));
    await this.select(p.id);
    await this.loadSample(id);
  }

  /** Load one of the bundled terrains into the current project (no key needed). */
  async loadSample(id = SAMPLES[0].id) {
    const sample = SAMPLES.find((x) => x.id === id) || SAMPLES[0];
    try {
      this.busy(`Loading ${sample.name}`, GENERATION_STEPS.slice(3));
      const get = async (f) => {
        const r = await fetch(sampleUrl(sample, f));
        if (!r.ok) throw new Error(`Could not load the sample (${f}).`);
        return r.blob();
      };
      const [sketch, satellite, depth, normals, watermap] = await Promise.all(['sketch.png', 'satellite.jpg', 'depth.png', 'normals.png', 'water.png'].map(get));
      await db.putImage(this.current.id, 'sketch', sketch);
      this.rt.blobs.sketch = sketch;
      await this.paint?.setSketch(sketch);
      const p = this.current, d = newProject();
      const untitled = /^(My first|Terrain \d|Untitled)/.test(p.name) || / \(sample\)$/.test(p.name);
      this.replace({
        ...p, sample: sample.id, name: untitled ? `${sample.name} (sample)` : p.name,
        prompt: { ...p.prompt, preset: sample.preset, style: sample.style },
        world: { sizeKm: sample.worldKm, reliefM: sample.reliefM },
        look: { ...d.look, ...sample.look },                      // each sample starts from its own look
      });
      await this.adopt({ satellite, depth, normals, watermap }, true);
    } catch (err) { this.fail(err); }
  }

  async adopt(maps, isNew) {
    const id = this.current.id;
    for (const name of ['satellite', 'depth', 'normals']) { this.rt.blobs[name] = maps[name]; await db.putImage(id, name, maps[name]); }
    if (maps.watermap) { this.rt.blobs.watermap = maps.watermap; await db.putImage(id, 'watermap', maps.watermap); }
    else { delete this.rt.blobs.watermap; await db.delImage(id, 'watermap'); }
    const size = await imageSize(maps.satellite);
    this.replace({ ...this.current, stage: 'generated', thumb: await thumbnail(maps.satellite), sourceSize: size.width });
    await db.saveProject(this.current);
    await this.rebuild({ managed: true });
    this.store.set({ busy: null });
    this.emit();
    this.setView('terrain');
    if (isNew) toast('Terrain ready');
  }

  /** Perception maps -> base height (after generation, or when the height grid / relief band changes). */
  async rebuild({ managed = false } = {}) {
    const p = this.current, id = p.id;
    if (!this.rt.blobs.depth || !this.rt.blobs.normals) return;
    if (!managed) this.busy('Rebuilding height', GENERATION_STEPS.slice(3));
    this.step('height', 'run');
    const out = await buildHeight(this.rt.blobs, p.shape, (l, f) => this.progress(l, f));
    if (this.current?.id !== id) return;
    this.rt.base = { n: out.n, height: out.height, water: out.water };
    await db.putHeight(id, 'base', out.height);
    if (out.water) await db.putBytes(id, 'water', Uint8Array.from(out.water, (v) => Math.min(Math.max(v, 0), 1) * 255));
    this.replace({ ...this.current, diagnostics: out.diagnostics, pipeline: PIPELINE });
    this.step('height', 'done');
    await this.derive({ managed: true, keepCamera: false });
    if (!managed) this.store.set({ busy: null });
    this.emit();
  }

  /** Base height -> eroded height and masks (when erosion or world settings change). */
  async derive({ managed = false, keepCamera = true } = {}) {
    const p = this.current, id = p.id;
    if (!this.rt.base) return;
    this.step('erode', 'run');
    if (!managed && !this.store.get().busy) this.store.set({ busy: { title: 'Updating terrain', steps: [], label: '', frac: 0, quiet: true } });
    const out = await deriveTerrain(this.rt.base.height, this.rt.base.n, {
      worldM: p.world.sizeKm * 1000, reliefM: p.world.reliefM, erosion: p.shape.erosion, seed: p.prompt.seed,
    }, (l, f) => this.progress(l, f));
    if (this.current?.id !== id) return;
    this.rt.derived = { n: this.rt.base.n, height: out.height, masks: out.masks, grad: out.grad };
    this.replace({ ...this.current, stats: out.stats });
    this.saveSoon();
    this.step('erode', 'done');
    await this.pushTerrain(keepCamera);
    if (!managed) { this.store.set({ busy: null }); this.emit(); }
  }

  async pushTerrain(keepCamera) {
    const p = this.current, d = this.rt.derived;
    if (!this.viewer || !d) return;
    await this.viewer.setTerrain({
      n: d.n, height: d.height, grad: d.grad, masks: d.masks, water: this.rt.base.water,
      satellite: this.rt.blobs.satellite, aiNormal: this.rt.blobs.normals,
      worldM: p.world.sizeKm * 1000, reliefM: p.world.reliefM,
      detailScale: p.diagnostics?.detailScale, normalSign: p.diagnostics?.normalSign,
      displaySize: p.look.textureSize, meshRes: p.look.meshRes,
    }, { keepCamera });
    this.viewer.setLook(p.look);
  }

  // ---- export ----
  async exportZip(heightSize) {
    if (!this.rt.derived) return toast('Generate or import a terrain first.', 'error');
    try {
      this.store.set({ busy: { title: 'Exporting', steps: [], label: 'Preparing export', frac: 0, quiet: true } });
      await exportBundle(this.current, this.rt, heightSize, (l, f) => this.progress(l, f));
      this.store.set({ busy: null });
    } catch (e) { this.fail(e); }
  }
  async exportMesh() {
    if (!this.rt.derived) return toast('Generate or import a terrain first.', 'error');
    try { await exportGlb(this.current, this.rt); } catch (e) { this.fail(e); }
  }
  async exportScreenshot() {
    if (!this.viewer?.terrain) return toast('Nothing to capture yet.', 'error');
    saveBlob(await this.viewer.screenshot(), `${this.current.name.replace(/\s+/g, '-').toLowerCase()}.png`);
  }
}
