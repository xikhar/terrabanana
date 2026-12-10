// The project model: everything that defines one terrain, plus presets.

export const PRESETS = {
  alpine: { name: 'Alpine range', style: 'temperate alpine mountains and valleys in summer', worldKm: 20, reliefM: 2600 },
  desert: { name: 'Desert canyons', style: 'arid desert with red sandstone mesas, deep canyons, dry washes and dune fields', worldKm: 25, reliefM: 1100 },
  volcanic: { name: 'Volcanic island', style: 'volcanic island with a central crater, lava fields, black sand beaches and surrounding ocean', worldKm: 15, reliefM: 1800 },
  hills: { name: 'Rolling hills', style: 'gentle rolling green hills with scattered woodland, hedgerows of trees and small streams', worldKm: 12, reliefM: 450 },
  arctic: { name: 'Arctic fjords', style: 'arctic coast with fjords, glaciers reaching the sea, bare rock and tundra', worldKm: 30, reliefM: 1500 },
  badlands: { name: 'Badlands', style: 'eroded badlands with striped clay hills, gullies, dry riverbeds and sparse scrub', worldKm: 10, reliefM: 400 },
  tropical: { name: 'Tropical coast', style: 'tropical coast with jungle-covered mountains, river deltas, white beaches and turquoise shallows', worldKm: 18, reliefM: 1200 },
};

export const RESOLUTIONS = ['2K', '4K', '8K'];

/** Bumped when the height / water processing changes, so stored terrains are rebuilt from their maps on open. */
export const PIPELINE = 2;

export function newProject(name = 'Untitled terrain') {
  const now = Date.now();
  return {
    id: `t-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    createdAt: now,
    updatedAt: now,
    stage: 'draft',                    // draft -> generated
    thumb: null,
    prompt: { preset: 'alpine', style: PRESETS.alpine.style, resolution: '4K', thinking: 'high', seed: Math.floor(Math.random() * 100000) },
    world: { sizeKm: PRESETS.alpine.worldKm, reliefM: PRESETS.alpine.reliefM },
    shape: {
      heightRes: 2048,
      detailSigma: 24,
      erosion: { enabled: true, strength: 0.35, droplets: 400000, thermal: 0.4, talusDeg: 38 },
    },
    look: {
      heightScale: 1,
      layer: 'final',
      meshRes: 1024,
      textureSize: 4096,
      wireframe: false,
      satelliteMix: 0.7,
      imageGuide: 0.6,
      textureScale: 1,
      detailNormal: 1,
      closeDetail: 1,
      snowLine: 0.72, snowSlopeDeg: 48, snowAmount: 0.6,
      rockSlopeDeg: 36, screeAmount: 0.6, treeLine: 0.62, sandLevel: 0.06,
      water: true,
      sunAzimuth: 215, sunElevation: 34, exposure: 1, haze: 0.5, shadows: 0.85, occlusion: 0.8,
    },
    pipeline: null,                    // PIPELINE the stored height and water were built with
    diagnostics: null,
    stats: null,
    sourceSize: null,
  };
}

/** Fill in fields added after a project was saved, so old saves keep loading. */
export function upgradeProject(p) {
  const d = newProject(p.name);
  return {
    ...d, ...p,
    prompt: { ...d.prompt, ...p.prompt },
    world: { ...d.world, ...p.world },
    shape: { ...d.shape, ...p.shape, erosion: { ...d.shape.erosion, ...p.shape?.erosion } },
    look: { ...d.look, ...p.look },
  };
}
