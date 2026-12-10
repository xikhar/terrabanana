// The fixed prompt contract. Only the style line, the world size and the legend entries actually used
// vary between terrains.

import { PALETTE } from '../core/palette.js';

export const SYSTEM_PROMPT =
  'You are a cartographic renderer that produces accurate, shadow-free orthophoto imagery of natural terrain ' +
  'from layout maps. Priorities: follow the layout\'s regions exactly; strictly top-down orthographic view; ' +
  'physically plausible landforms and drainage; even lighting with no cast shadows; no text.';

export function satellitePrompt({ style, worldKm }) {
  const legend = PALETTE.map((p) => `- ${p.name.toLowerCase()} colour (${p.hex}): ${p.meaning}`).join('\n');
  return (
    'The reference image is a hand-painted LAYOUT MAP of a landscape seen from directly above. Each flat colour ' +
    `marks what the land is at that place:\n${legend}\n\n` +
    'Turn this layout into a photorealistic TOP-DOWN ORTHOGRAPHIC SATELLITE IMAGE (nadir view, camera looking ' +
    `straight down, no perspective, no horizon) of a real landscape about ${worldKm} km across. Follow the layout ` +
    'exactly: every region stays at the same position, size and shape, and the rough painted edges become natural ' +
    'transitions (tree line, scree, shoreline, river banks). Invent believable natural detail inside each region: ' +
    'ridgelines, aretes and gullies with dendritic drainage in mountains, scree aprons and alluvial fans at their ' +
    'feet, glaciers flowing from snow, forest texture, meandering rivers with gravel bars, shallows near shores.\n\n' +
    'Lighting: soft, even, overcast daylight from directly above. No cast shadows and no dark shaded slopes: ' +
    'colours show the true surface colour only, as in a shadow-free orthophoto. The terrain fills the whole frame ' +
    'edge to edge. No text, no labels, no legend, no borders, no clouds, no haze, no buildings, no roads.\n\n' +
    `Style of the landscape: ${style || 'natural terrain'}.`
  );
}

export const depthPrompt = ({ worldKm }) =>
  `This is a top-down orthographic (nadir) aerial view of a natural landscape about ${worldKm} km across, ` +
  'photographed from high above looking straight down. Predict depth from the camera, which here means terrain ' +
  'elevation: the highest summits and ridge crests are nearest to the camera; valley floors, rivers and lake or ' +
  'sea surfaces are farthest. Reconstruct the true landform relief with smooth continuous gradients: ridges, ' +
  'peaks, valleys, gullies and fans. Do not follow colour or brightness: snow is not automatically high and dark ' +
  'forest is not automatically low. Water surfaces are perfectly flat. No flat per-region shading; keep fine ' +
  'relief detail.';

/** Water is read from the generated image, not from the painted layout: the model decides where the shoreline
 *  and the river channel actually are, so only a mask of its own picture matches them. */
export const WATER_TARGET = 'water surface';
export const waterPrompt = () =>
  'This is a top-down orthographic aerial view of a natural landscape. Mask every open water surface: lakes, ' +
  'ponds, sea, and river channels where water is visible. Everything that is not water stays black. Do not mask ' +
  'snow, ice, shadows, dry riverbeds, gravel bars, beaches or wet ground.';

export const normalsPrompt = () =>
  'This is a top-down orthographic (nadir) aerial view of a natural landscape, camera looking straight down. ' +
  'Predict the terrain surface normals in camera space: flat ground and water face straight at the camera; ' +
  'slopes tilt away according to their true aspect and steepness; ridges and gullies must show opposite-facing ' +
  'sides. Keep fine relief detail. Ignore colour, vegetation and snow.';
