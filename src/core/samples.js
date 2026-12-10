// Terrains bundled with the site, so it can be tried without a fal key. Each is a painted layout and the
// three maps generated from it (public/samples/<id>/); loading one runs the same processing as a generation.

export const SAMPLES = [
  { id: 'alpine-valley', name: 'Alpine valley', note: 'Snowy ridge, forest, a lake',
    preset: 'alpine', style: 'temperate alpine mountains and valleys in summer', worldKm: 20, reliefM: 2600, look: {} },
  { id: 'highland-valley', name: 'Highland valley', note: 'Rocky ridge, lake and winding rivers',
    preset: 'alpine', style: 'green highland valley in summer with a rocky mountain ridge, snow on the summits, forest patches, rolling hills, a lake and winding rivers',
    worldKm: 18, reliefM: 2200, look: {} },
  { id: 'desert-canyons', name: 'Desert canyons', note: 'Red mesas and a river canyon',
    preset: 'desert', style: 'arid desert with red sandstone mesas and buttes, a deep river canyon with side canyons, dry washes, dune fields and dark basalt outcrops',
    worldKm: 25, reliefM: 1100, look: { snowAmount: 0, treeLine: 0.2, sunElevation: 26, sunAzimuth: 230, heightScale: 1.5 } },
  { id: 'volcanic-island', name: 'Volcanic island', note: 'Crater, lava flows, beaches',
    preset: 'volcanic', style: 'volcanic island in a deep blue ocean: a central volcano with a crater, black lava flows reaching the sea, lush jungle on the lower slopes, white sand beaches and turquoise shallows',
    worldKm: 15, reliefM: 1400, look: { snowAmount: 0, sandLevel: 0.03 } },
];

export const sampleUrl = (sample, file) => `${import.meta.env.BASE_URL}samples/${sample.id}/${file}`;
