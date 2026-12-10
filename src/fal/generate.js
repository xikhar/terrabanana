// The generation flow: painted layout -> satellite image -> depth + normals + water mask.

import { ENDPOINTS, run, upload, download } from './client.js';
import { SYSTEM_PROMPT, satellitePrompt, depthPrompt, normalsPrompt, waterPrompt, WATER_TARGET } from './prompts.js';
import { toJpegUnder } from '../pipeline/images.js';

const PERCEPTION_LIMIT = 19 * 1024 * 1024;        // the perception endpoint rejects inputs over 20 MB

/**
 * @param {Blob} sketch  the painted layout (PNG)
 * @param {object} project
 * @param {(step: string, state: 'run'|'done', note?: string) => void} onStep
 * @returns {Promise<{satellite: Blob, depth: Blob, normals: Blob, watermap: Blob|null}>}  watermap is null if that call failed
 */
export async function generateMaps(sketch, project, onStep) {
  const { prompt, world } = project;
  const ctx = { style: prompt.style, worldKm: world.sizeKm };

  onStep('upload', 'run');
  const sketchUrl = await upload(sketch, 'layout.png');
  onStep('upload', 'done');

  onStep('satellite', 'run');
  const sat = await run(ENDPOINTS.edit, {
    prompt: satellitePrompt(ctx),
    system_prompt: SYSTEM_PROMPT,
    image_urls: [sketchUrl],
    aspect_ratio: '1:1',
    resolution: prompt.resolution,
    output_format: 'jpeg',
    thinking_level: prompt.thinking,
    num_images: 1,
    seed: prompt.seed,
  }, (s) => onStep('satellite', 'run', s));
  let satUrl = sat.images[0].url;
  const satellite = await download(satUrl);
  onStep('satellite', 'done');

  if (satellite.size > PERCEPTION_LIMIT) {
    onStep('perception', 'run', 'recompressing');
    satUrl = await upload(await toJpegUnder(satellite, PERCEPTION_LIMIT), 'satellite.jpg');
  }

  onStep('perception', 'run');
  const common = { image_url: satUrl, aspect_ratio: '1:1', resolution: prompt.resolution, thinking_level: 'high' };
  // the water mask is only needed at the height grid's size; without it the terrain still builds (painted lakes are used)
  const [d, n, w] = await Promise.all([
    run(ENDPOINTS.perception, { ...common, task: 'metric_depth', prompt: depthPrompt(ctx) }),
    run(ENDPOINTS.perception, { ...common, task: 'surface_normals', prompt: normalsPrompt() }),
    run(ENDPOINTS.perception, { ...common, resolution: '2K', task: 'instance_segmentation', target: WATER_TARGET, prompt: waterPrompt() })
      .catch((err) => { console.warn('Water mask failed', err); return null; }),
  ]);
  const [depth, normals, watermap] = await Promise.all([download(d.image.url), download(n.image.url), w ? download(w.image.url) : null]);
  onStep('perception', 'done');
  return { satellite, depth, normals, watermap };
}

export const GENERATION_STEPS = [
  { id: 'upload', label: 'Upload layout' },
  { id: 'satellite', label: 'Satellite image' },
  { id: 'perception', label: 'Depth, normals and water' },
  { id: 'height', label: 'Build height' },
  { id: 'erode', label: 'Erosion and masks' },
];
