// The painting legend. One source of truth for the brush colours, the prompt that explains them to the
// image model, and the classifier that reads water back out of a layout.

export const PALETTE = [
  { id: 'snow', name: 'Snow & ice', hex: '#F4F7FB', meaning: 'permanent snow and glacier ice on the highest summits' },
  { id: 'rock', name: 'Rock mountains', hex: '#8D8F94', meaning: 'bare rock mountains, ridges and cliffs (high ground)' },
  { id: 'meadow', name: 'Alpine meadow', hex: '#A9B87A', meaning: 'alpine meadow and tundra on upper slopes' },
  { id: 'forest', name: 'Forest', hex: '#2F6B3A', meaning: 'dense forest' },
  { id: 'grass', name: 'Grassland', hex: '#7FB24D', meaning: 'grassland and low rolling ground' },
  { id: 'sand', name: 'Sand', hex: '#E2C487', meaning: 'sand, dunes, beach or dry ground' },
  { id: 'canyon', name: 'Red rock', hex: '#B5613C', meaning: 'red sandstone mesas, canyons and badlands' },
  { id: 'lava', name: 'Volcanic', hex: '#3B3338', meaning: 'dark volcanic rock, lava fields and cinder' },
  { id: 'water', name: 'Lake / sea', hex: '#2F78C4', meaning: 'lake or sea, perfectly flat water' },
  { id: 'river', name: 'River', hex: '#57B4E6', meaning: 'a river flowing along the stroke' },
];

export const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
// Fallback when a terrain has no water mask of its generated image: only painted lake / sea areas become
// water surfaces. A river stroke tells the image model where a river runs; the river it draws is thinner
// than the stroke and wanders inside it, so the stroke is not a measurement of where the water is
// (treating it as one drew a blue band over the land beside the river).
export const WATER_COLOURS = PALETTE.filter((p) => p.id === 'water').map((p) => hexToRgb(p.hex));
const ALL = PALETTE.map((p) => hexToRgb(p.hex));

/** 1 where the layout pixel is closest to a water colour, else 0. */
export function classifyWater(rgba, count, waterColours) {
  const out = new Float32Array(count);
  const isWater = ALL.map((c) => waterColours.some((w) => w[0] === c[0] && w[1] === c[1] && w[2] === c[2]));
  for (let i = 0; i < count; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    let best = Infinity, bi = 0;
    for (let k = 0; k < ALL.length; k++) {
      const d = (r - ALL[k][0]) ** 2 + (g - ALL[k][1]) ** 2 + (b - ALL[k][2]) ** 2;
      if (d < best) { best = d; bi = k; }
    }
    out[i] = isWater[bi] ? 1 : 0;
  }
  return out;
}
