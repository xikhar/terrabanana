# Findings log

Measured results only, newest first.

## 2026-12-10 — water must be read from the generated image, not the painted layout

Reported: blue translucent bands over the land beside rivers, like highlighter strokes.

- **Cause.** Water surfaces were every layout pixel painted in a lake or river colour. A river stroke is
  12-15 px wide on a 1024 canvas (over 200 m on an 18 km world); the river the model draws is a few metres
  wide and wanders inside the stroke. The stroke is an instruction to the image model, not a measurement,
  so the shader tinted a wide band of forest and scree as water. Lakes had the same fault in a smaller
  way: a river stroke or a sand dab painted across a lake left a hole in the water.
- **Fix: one more perception call.** `dense-perception` with `task: instance_segmentation`,
  `target: "water surface"` on the satellite image returns flat colours on black for the sea, lakes and
  river channels exactly as generated (checked on all four samples: alpine 4.1% of the area, highland
  valley 7.4%, desert 1.1%, island 59.6%, each overlaying its satellite image correctly). Any non-black
  pixel is water. 2K is enough because the mask is used on the 2K height grid. Measured cost: $0.14-$0.20
  per mask.
- **Fallback.** A terrain without a mask (older ones, or if that call fails) uses only painted lake / sea
  areas; river strokes are never treated as water. The inspector shows which source a terrain uses.
- **Stored terrains.** Projects carry the processing version they were built with; older ones are rebuilt
  from their maps when opened, so the bands disappear without regenerating.

## 2026-12-10 — demo film: three more layouts through the same contract

Three layouts were authored as brushstrokes (`demo/make_layouts.py`), generated at 4K with the app's
prompts, and built by the app's own pipeline.

- **The layout is followed for non-alpine styles too.** Desert (red rock blotches on sand, a river canyon),
  volcanic island (sand ring, jungle, rock and lava centre, lava flows) and highland valley (ridge with snow
  dabs, forest blotches, lake, rivers) all came back with the painted regions in place and shadow-free.
  One call each, no retries.
- **Relief setting matters per style.** The island at the preset's 1800 m looked spiky (the land is only
  about half the 15 km frame, so slopes are twice as steep as the number suggests); 1400 m reads right.
  The desert at 1100 m is faint from far away and is shown at 1.5x exaggeration.
- **Rule-based materials are alpine-biased.** With rules only, steep ground becomes pale rock everywhere
  and reads like snow (visible in the film's "Rock above slope" shot). Desert and island are shown with
  snow off and mostly satellite colour. Per-biome material rules are the fix (plan item 7).
- **Recording cost.** Headless Chrome on the GPU (ANGLE Metal) draws and captures 1920x1080 frames from a
  3840x2160 render at about 13 frames per second; the whole film takes about 2 minutes after about 35 s of
  terrain building.

## 2026-12-10 — Terrabanana app: layout painting, 8K, materials, browser pipeline

**Painted layout → satellite image** (run `gen/t02-sketch`, 4K). A flat-colour layout (legend of ten
land types) passed as the reference image, with a prompt listing the legend, comes back as a top-down
satellite image that keeps every painted region in place: the diagonal ridge with snow, the river
crossing it, the lake and the sand corner. Lighting is even (overcast contract); no cast shadows seen.

**Depth maps do not always keep to the colour legend.** On that image the depth map came back with
hillshade-style shading painted over the code: only 17.5% of pixels on the exact legend (99.99% on the
first probe, same prompt family). Hue still encodes elevation. The decoder now reads hue for off-legend
pixels; with that, depth/normals agreement on this map is 0.90 (0.35 without) and 1,587 codes are used.
The app reports the exact-legend and from-hue percentages per terrain.

**8K** (run `gen/t03-8k`): satellite 8192² arrives as a 55 MB JPEG, over the perception limit (20 MB);
re-encoded at JPEG q88 = 16.8 MB it is accepted. 8K holds more detail than 4K enlarged (mean
pixel-to-pixel contrast 7.5 vs 4.9, +54%; a different sample of the same prompt, so indicative).
Perception at 8K works: depth 91 MB PNG, normals 80 MB PNG; in the app: 87.6% from hue, 1,682 codes,
depth/normals agreement 0.906, slopes median 24.5° / 95th percentile 50.2°. Import + processing in
the browser: 7.8 s (height grid 2048).

**Materials.** Six PATINA sets (rock, scree, grass, soil, snow, sand) at 1024²: left/right seam
difference is 0.91–1.34× the interior neighbour difference, i.e. they tile. Colours are evenly lit.

**Browser pipeline** (Apple Silicon, Chrome): rebuild height + erosion + masks at 2048² in 4.6 s;
4K height export with fine relief from normals in 3.4 s (added relief: std 0.03% of relief ≈ 1 m,
max 0.7% ≈ 18 m); zip bundle of all maps 62 MB in 0.9 s; GLB 25 MB. The 16-bit PNG writer was
checked against PIL (mode I;16, values exact).

**fal from the browser.** fal's file host sends `access-control-allow-origin: *`, so results are
fetched directly. Requests from the app reach fal: a placeholder key gets a clean "rejected" error
for both a model call and an upload. A complete in-app generation with a real key has not been run.

**Not measured:** how far erosion moves features from the draped colour; behaviour of other presets
(desert, volcanic, ...); frame rate; Safari.

## 2026-12-10 — depth→elevation curve calibrated from the normal map (terrain `t01-sat-fused`)

- **Problem:** converting the depth map's decoded metres linearly to elevation gave a plateau cut by a
  trench; the decoded values (0.3–12 "m") are stretched toward the far end.
- **Change:** use the map's own code (position on the colour path) as the variable, then fit a monotone
  curve elevation = f(code) whose slopes match the normal map's, band by band of code
  (`terra.fuse.calibrate_transfer`, 48 bands, all with positive slope).
- **Result:** depth-based and normal-based relief now correlate 0.91 in the band both resolve (0.46
  before); sign agreement of normal tilts with the elevation gradient 0.86 / 0.84 (0.41 / 0.39 before).
  The fitted curve compresses low ground and steepens high ground (slope gain low:high = 0.32).
  Slopes: median 22°, 95th percentile 47°. Fine relief added by the normals: 0.6% of relief in std.
- **Render:** reads as an alpine landscape — sharp glaciated peaks, gullied slopes, braided river on a
  flat valley floor, lake flat in its basin — from one generated image plus two perception maps.
- Still guessed: world size (20 km) and total relief (2,600 m). Nothing eroded or material-painted yet.

## 2026-12-10 — first probe (run `gen/t01-alpine-probe`, 4K)

Two ways of getting height out of Nano Banana 3, same subject ("20 km alpine region"), seed 11.

**A. Ask directly for a grayscale heightmap (text → image).**
- Looks like a professionally eroded heightmap: branching drainage on every slope, ridges, fans.
- It is 8-bit: exactly 256 gray levels (channels agree within 7 of 255). Over 3,000 m relief that is
  ~12 m per level, which terraces. `terra.build.dequantise` removes the staircase without moving any
  pixel outside the half-level it is known to.
- Re-encoding that image through `dense-perception` `metric_depth` (colour path) gives 1,173 distinct
  codes against 256 and keeps the shape (rank correlation 0.999, slope direction agreement 0.98), but
  values inside one gray level spread over ~4 levels and 37% of pixels are off the colour legend. So it
  is extra variation to be fused under the gray level's bound, not a clean precision gain.

**B. Generate a top-down satellite image, then ask perception for depth and normals of it.**
- Satellite image is convincing (glaciated ridge, braided river, lake, forest, scree) and doubles as the
  terrain's colour texture, registered to the height by construction.
- `metric_depth` with a prompt explaining "nadir view, depth = elevation": clean elevation map, ridges
  near, main valley far, lake flat; 99.99% of pixels on the legend, 1,352 distinct codes. Smooth, with
  little fine relief.
- `surface_normals`: rich fine relief (gullies, ridgelines, opposite-facing slopes).
- Normal convention here: decoded X and Y tilts both correlate **positively** with the elevation
  gradient (0.41, 0.39), i.e. Google's documented R = (1 − nx)/2 layout. The sign is calibrated from
  the data per map (`terra.fuse`), never assumed.
- **Fusion** (`terra.fuse`): low frequencies from depth, high frequencies from the normal map integrated
  by Frankot–Chellappa, amplitude fitted in the band both resolve (correlation there 0.46). Removes the
  terracing seen with depth alone and adds gullies; added detail is 0.3% of relief (≈8 m) in std.
- The perception endpoint rejects inputs over 20 MB; a 4K photographic PNG is 36 MB. Send JPEG q95.

**Open problems seen in the first render**
- Depth → elevation curve. The decoded "metres" run 0.3–12 and are stretched toward the far end, so a
  linear mapping gives a plateau cut by a trench. The normal map's slope magnitudes can calibrate a
  monotone transfer curve; not done yet.
- World scale and relief are currently guessed per terrain (`--world-km`, `--relief-m`).
- Nothing is eroded, masked or material-painted yet; colour is the draped satellite image.
- Probe is 4K. 8K generation, and whether perception stays reliable at 8K, are untested.
