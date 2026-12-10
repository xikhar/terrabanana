// The demo films as data: which terrain, camera, controls and captions are on screen at each moment.
// Every value is a pure function of time, so any frame can be drawn on its own (see director.js).
// FILMS.main is the 40-second film; FILMS['paint-<terrain>'] is just the painting turning into terrain.

export const FPS = 30;

export const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const ramp = (t, a, b) => clamp01((t - a) / (b - a));
export const ease = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const pct = (v) => `${Math.round(v * 100)}%`;
const deg = (v) => `${Math.round(v)}°`;

/** Terrains in the film. `dir` is relative to the site root (the dev server serves `demo/assets`, which is
 *  not part of the build); `strokes` is the recorded painting; `look` overrides the project defaults. */
export const TERRAINS = {
  alpine: { name: 'Alpine valley', dir: 'samples/alpine-valley/', strokes: 'demo/assets/alpine/strokes.json', worldKm: 20, reliefM: 2600, look: { haze: 0.25 } },
  desert: { name: 'Desert canyons', dir: 'demo/assets/desert/', strokes: 'demo/assets/desert/strokes.json', worldKm: 25, reliefM: 1100, look: { snowAmount: 0, treeLine: 0.2, sunElevation: 26, sunAzimuth: 230, heightScale: 1.5, haze: 0.25 } },
  island: { name: 'Volcanic island', dir: 'demo/assets/island/', strokes: 'demo/assets/island/strokes.json', worldKm: 15, reliefM: 1400, look: { snowAmount: 0, sandLevel: 0.03, haze: 0.25 } },
  highlands: { name: 'Highland valley', dir: 'demo/assets/highlands/', strokes: 'demo/assets/highlands/strokes.json', worldKm: 18, reliefM: 2200, look: { haze: 0.25 } },
};

// camera: az and polar in degrees (polar 0 = straight down), dist in world widths,
// at = [u, v, height as a fraction of the relief] is the point looked at
const cam = (az, polar, dist, at) => ({ az, polar, dist, at });
export const mixCam = (a, b, t) => ({
  az: lerp(a.az, b.az, t), polar: lerp(a.polar, b.polar, t), dist: lerp(a.dist, b.dist, t),
  at: a.at.map((v, i) => lerp(v, b.at[i], t)),
});
const move = (a, b, shape = ease) => (s) => mixCam(a, b, shape(s.u));

const turn = (t) => -64 + 17 * t;                               // one continuous turn across the opening cuts
const wide = (s) => cam(turn(s.t), 60, 1.4, [0.5, 0.5, 0.05]);

// a slider that moves on its own: holds, travels, holds
const slider = (label, key, from, to, min, max, format) => ({ label, key, from, to, min, max, format });

// the painting replayed on the real canvas, then the same square tilting away while the terrain rises
const settled = (tau) => cam(-38 + 13 * tau, 60, 1.45, [0.5, 0.5, 0.05]);
const paintToTerrain = (terrain) => [
  { id: 'paint', len: 1.4, terrain, view: 'paint', paint: (s) => ramp(s.tau, 0.15, 0.95),
    caption: ['Paint', 'Sketch the land in flat colours'], flash: (s) => 0.9 * ramp(s.tau, s.dur - 0.1, s.dur) },
  { id: 'rise', len: 2.6, terrain,
    cam: (s, c) => mixCam(c.topDown, settled(s.tau), ease(ramp(s.tau, 0.05, 1.7))),
    fx: (s) => ({ reveal: lerp(-0.12, 1.6, ramp(s.tau, 0.2, 1.95)), rise: 1 }),
    caption: ['Generate', 'Nano Banana 3 → satellite · depth · normals'], flash: (s) => 0.9 * (1 - ramp(s.tau, 0, 0.22)) },
];

const shots = [
  // ---- open on a finished project, then fold the interface away ----
  { id: 'intro', len: 1.5, terrain: 'alpine', ui: () => 0, cam: wide, title: (s) => 1 - ramp(s.t, 1.36, 1.5) },
  { id: 'fold', len: 2.0, terrain: 'alpine', ui: (s) => ease(s.tau / 0.75), cam: wide },
  { id: 'desert', len: 1.25, terrain: 'desert', cam: wide },
  { id: 'island', len: 1.25, terrain: 'island', cam: wide },

  // ---- paint a layout, then watch it become terrain ----
  ...paintToTerrain('highlands'),

  // ---- look around ----
  { id: 'zoom', len: 2.4, terrain: 'highlands', caption: ['Explore', 'Mountains'],
    cam: move(settled(2.6), cam(18, 71, 0.3, [0.32, 0.34, 0.55])) },
  { id: 'river', len: 1.3, terrain: 'highlands', caption: ['Explore', 'Lakes and rivers'],
    cam: move(cam(-70, 70, 0.34, [0.62, 0.7, 0.05]), cam(-52, 74, 0.26, [0.68, 0.68, 0.05]), (x) => x) },
  { id: 'hills', len: 1.3, terrain: 'highlands', caption: ['Explore', 'Forest and hills'],
    cam: move(cam(150, 72, 0.36, [0.62, 0.22, 0.15]), cam(168, 75, 0.3, [0.56, 0.2, 0.15]), (x) => x) },

  // ---- controls, one big slider at a time ----
  { id: 'snow', len: 2.5, terrain: 'highlands', caption: ['Tune', 'Materials follow height and slope'],
    look: { imageGuide: 0.1, satelliteMix: 0.4, snowAmount: 1 }, slider: slider('Snow line', 'snowLine', 0.98, 0.4, 0.2, 1.05, pct),
    cam: move(cam(-10, 68, 0.62, [0.36, 0.36, 0.35]), cam(8, 68, 0.56, [0.36, 0.36, 0.35]), (x) => x) },
  { id: 'rock', len: 2.5, terrain: 'highlands', caption: ['Tune', 'Rock takes the steep ground'],
    look: { imageGuide: 0, satelliteMix: 0.3, snowAmount: 0 }, slider: slider('Rock above slope', 'rockSlopeDeg', 62, 22, 15, 65, deg),
    cam: move(cam(205, 66, 0.5, [0.34, 0.42, 0.3]), cam(222, 66, 0.46, [0.34, 0.42, 0.3]), (x) => x) },
  { id: 'colour', len: 2.3, terrain: 'highlands', caption: ['Tune', 'Painted rules or generated colour'],
    slider: slider('Colour: rules ↔ satellite', 'satelliteMix', 0, 1, 0, 1, pct),
    cam: move(cam(-120, 62, 0.95, [0.5, 0.5, 0.2]), cam(-104, 62, 0.9, [0.5, 0.5, 0.2]), (x) => x) },
  { id: 'sunDir', len: 2.7, terrain: 'highlands', caption: ['Light', 'Ray-marched sun shadows'],
    look: { sunElevation: 16, shadows: 1 }, slider: slider('Sun direction', 'sunAzimuth', 70, 300, 0, 360, deg),
    cam: move(cam(30, 60, 0.85, [0.42, 0.42, 0.25]), cam(44, 60, 0.8, [0.42, 0.42, 0.25]), (x) => x) },
  { id: 'sunHeight', len: 2.3, terrain: 'highlands', caption: ['Light', 'Noon to golden hour'],
    look: { sunAzimuth: 250, shadows: 1 }, slider: slider('Sun height', 'sunElevation', 72, 8, 2, 88, deg),
    cam: move(cam(-150, 72, 0.5, [0.4, 0.38, 0.35]), cam(-136, 72, 0.46, [0.4, 0.38, 0.35]), (x) => x) },
  { id: 'exaggerate', len: 2.4, terrain: 'highlands', caption: ['Shape', 'Vertical exaggeration'],
    slider: slider('Vertical exaggeration', 'heightScale', 0.4, 2.1, 0.3, 3, (v) => `${v.toFixed(2)}×`),
    cam: move(cam(60, 74, 0.8, [0.45, 0.45, 0.1]), cam(74, 74, 0.76, [0.45, 0.45, 0.1]), (x) => x) },
  { id: 'layers', len: 2.8, terrain: 'highlands', caption: ['Inspect', 'Erosion data behind the paint'],
    layers: [['flow', 'Flow'], ['wear', 'Wear'], ['slope', 'Slope'], ['normals', 'Normals']],
    cam: move(cam(-60, 58, 1.0, [0.5, 0.5, 0.2]), cam(-30, 58, 0.92, [0.5, 0.5, 0.2]), (x) => x) },

  // ---- the three finished scenes again, each from a different moving camera ----
  { id: 'alpine2', len: 1.5, terrain: 'alpine',
    cam: move(cam(120, 76, 0.5, [0.5, 0.5, 0.3]), cam(142, 78, 0.38, [0.5, 0.48, 0.3]), (x) => x) },
  { id: 'desert2', len: 1.5, terrain: 'desert',
    cam: move(cam(-20, 30, 0.7, [0.55, 0.5, 0.2]), cam(4, 62, 0.5, [0.55, 0.52, 0.2]), easeOut) },
  { id: 'island2', len: 1.5, terrain: 'island',
    cam: move(cam(200, 80, 0.75, [0.52, 0.48, 0.25]), cam(236, 77, 0.6, [0.52, 0.48, 0.25]), (x) => x) },

  // ---- end card ----
  { id: 'end', len: 3.0, terrain: 'highlands', cam: (s) => cam(-30 + 9 * s.tau, 61, 1.4, [0.5, 0.5, 0.05]),
    card: (s) => ease(ramp(s.tau, 0.05, 0.6)), fade: (s) => ramp(s.tau, s.dur - 0.45, s.dur) },
];

// a short film per terrain: paint, rise, and a second of the finished terrain turning
const clip = (terrain) => [
  ...paintToTerrain(terrain),
  { id: 'turn', len: 1.2, terrain, cam: (s) => settled(2.6 + s.tau), fade: (s) => ramp(s.tau, s.dur - 0.3, s.dur) },
];

function film(list) {
  let at = 0;
  const placed = list.map((s) => { const start = at; at += s.len; return { ...s, start, end: at }; });
  return { shots: placed, duration: Math.round(at * 1000) / 1000 };
}

export const FILMS = { main: film(shots) };
for (const id of Object.keys(TERRAINS)) FILMS[`paint-${id}`] = film(clip(id));
