# Demo film

A 40-second film of Terrabanana, drawn by the app itself. The app has a scripted mode (`?demo`) in which
every frame is a pure function of time, so the recording is frame-exact and can be repeated.

## Re-record

```bash
npm run dev
```

```bash
node demo/record.mjs
```

The result is `demo/out/terrabanana-demo.mp4` (1920×1080, 30 fps, with the music). It needs Google Chrome
and ffmpeg. Other ways to run it:

| Command | What it does |
| --- | --- |
| `node demo/record.mjs --times 0.5,7.9,16` | Stills only, to check shots |
| `node demo/record.mjs --fast` | Lighter terrains, for checking timing |
| `node demo/record.mjs --from 6 --to 10 --name part` | Part of the film |
| `node demo/record.mjs --silent` | No music |
| `node demo/record.mjs --film paint-desert` | Only the painting turning into terrain, for one terrain (`paint-alpine`, `paint-desert`, `paint-island`, `paint-highlands`); 5.2 s, written to `demo/out/paint-desert.mp4` |
| `http://localhost:5183/?demo&play` | Play it live in a browser (not frame-exact) |
| `http://localhost:5183/?demo&t=8.2` | Show one moment |

## Where things are

| Path | What |
| --- | --- |
| `src/demo/timeline.js` | The film as data: shots, cameras, sliders, captions. Edit this to change the film. |
| `src/demo/director.js` | Builds the terrains in memory and draws any moment (`window.__demo.seek(t)`). |
| `src/demo/overlay.js`, `demo.css` | Title, captions, the big slider, end card. |
| `src/demo/stage.js` | Dark backdrop and the side walls under each terrain. |
| `demo/make_layouts.py` | Writes the three painted layouts as brushstrokes. |
| `demo/assets/<id>/strokes.json` | The brushstrokes: `{ base, strokes: [{ colour, width, points }] }` on a 1024 canvas. |
| `demo/assets/<id>/sketch.png` | The same strokes drawn; this is what was sent to the image model. |
| `demo/assets/<id>/{satellite.jpg, depth.png, normals.png, water.png}` | Generated maps (4K; the water mask is 2K). Not in git (about 50 MB per terrain). |
| `demo/audio/music.mp3` | Music, 41 s. |
| `demo/record.mjs` | Frame-by-frame capture and encode. |

The film never touches browser storage, and nothing in `demo/` is part of the production build.

## The painted terrain

All four terrains have saved brushstrokes, so each can be shown being painted (`--film paint-<id>`). Alpine is
the bundled sample, which only had a finished sketch image: its `strokes.json` is traced from that image
(`traced.png` is the trace drawn, about 9% of pixels differ from the sample's sketch), and its maps stay in
`public/samples/alpine-valley/`.

The terrain that is painted in the main film is `highlands`. `PaintCanvas.replay(layout, progress)` redraws
`strokes.json` on the real paint canvas up to any fraction of its points, so the painting in the film is the
same layout the maps were generated from. To change it, edit `highlands()` in `make_layouts.py`, run

```bash
.venv/bin/python demo/make_layouts.py
```

and regenerate its maps (below).

## How the assets were generated (2026-12-10)

The same calls the app makes, with the same prompts, run outside the app.

1. `google/nano-banana-3/edit` with `sketch.png`, the app's system prompt and `satellitePrompt({ style, worldKm })`
   (`style` and `worldKm` are in each `strokes.json`), 1:1, 4K, JPEG, thinking high.
2. `google/nano-banana-3/dense-perception` on that image, three times: `metric_depth` with
   `depthPrompt({ worldKm })` and `surface_normals` with `normalsPrompt()` at 4K, and `instance_segmentation`
   with target `water surface` and `waterPrompt()` at 2K; thinking high.
3. Music: `elevenlabs/music/v2.5`, 41 s, instrumental, prompt: upbeat modern electronic for a product demo,
   124 BPM, no long intro.

The opening terrain is the bundled sample in `public/samples/alpine-valley/`.

With a fal key in the app, the same maps come from painting the layout (or loading `sketch.png` with the
Image button) and pressing Generate; export the zip and copy the maps into `demo/assets/<id>/` (the water mask as `water.png`).
