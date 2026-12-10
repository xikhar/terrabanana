// Record the demo film frame by frame from the running app (npm run dev), then encode it with the music.
//
//   node demo/record.mjs                       full film -> demo/out/terrabanana-demo.mp4
//   node demo/record.mjs --times 0.5,7.9,16    stills only, for checking shots
//   node demo/record.mjs --fast                lighter terrains (quick look at timing)
//   node demo/record.mjs --from 6 --to 10      part of the film
//   node demo/record.mjs --film paint-desert   another film from src/demo/timeline.js (paint-<terrain>)
//
// Needs Google Chrome and ffmpeg. Frames are drawn on demand, so the result does not depend on machine speed.

import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1] ?? true; };
const has = (name) => process.argv.includes(`--${name}`);
const url = arg('url', 'http://localhost:5183/');
const out = resolve(arg('out', `${here}/out`));
const frames = resolve(arg('frames', `${out}/frames${arg('film') ? `-${arg('film')}` : ''}`));
const film = arg('film', 'main');
const W = 1920, H = 1080, UI = 1.5;      // the page is laid out at 1280x720 and drawn at 1.5x, so the interface reads on video

const browser = await chromium.launch({
  channel: 'chrome', headless: !has('headed'),
  args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--hide-scrollbars', `--window-size=${W},${H}`],
});
const page = await browser.newPage({ viewport: { width: W / UI, height: H / UI }, deviceScaleFactor: UI });
page.on('pageerror', (e) => console.error('page error:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
await page.goto(`${url}?demo=${film}${has('fast') ? '&fast' : ''}`);
console.log('gpu:', await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; }));
const t0 = Date.now();
await page.waitForFunction(() => window.__demo && (window.__demo.seek || window.__demo.error), null, { timeout: 600000 });
await page.evaluate(() => window.__demo.ready);
const { duration, fps } = await page.evaluate(() => ({ duration: window.__demo.duration, fps: window.__demo.fps }));
console.log(`terrains ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

mkdirSync(frames, { recursive: true });
const shoot = async (t, file) => { await page.evaluate((x) => window.__demo.seek(x), t); await page.screenshot({ path: file, type: 'jpeg', quality: 95 }); };

if (arg('times')) {
  for (const t of String(arg('times')).split(',').map(Number)) { await shoot(t, `${out}/still_${film}_${t.toFixed(2).padStart(5, '0')}.jpg`); }
  console.log('stills written to', out);
} else {
  const from = Math.round(parseFloat(arg('from', 0)) * fps), to = Math.round(parseFloat(arg('to', duration)) * fps);
  if (from === 0) { rmSync(frames, { recursive: true, force: true }); mkdirSync(frames, { recursive: true }); }
  const t1 = Date.now();
  for (let i = from; i < to; i++) {
    await shoot(i / fps, `${frames}/f_${String(i - from).padStart(5, '0')}.jpg`);
    if (i % 60 === 0) console.log(`frame ${i}/${to}  ${((Date.now() - t1) / 1000).toFixed(0)}s`);
  }
  const n = to - from, video = `${out}/${arg('name', film === 'main' ? 'terrabanana-demo' : film)}.mp4`, music = `${here}/audio/music.mp3`, len = n / fps;
  const audio = existsSync(music) && !has('silent');
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', `${frames}/f_%05d.jpg`,
    ...(audio ? ['-ss', String(from / fps), '-i', music] : []),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', String(fps),
    ...(audio ? ['-c:a', 'aac', '-b:a', '256k', '-af', `afade=t=in:d=0.05,afade=t=out:st=${Math.max(len - 1.2, 0)}:d=1.2`, '-t', String(len)] : []),
    video], { stdio: 'inherit' });
  console.log(r.status === 0 ? `video: ${video}` : 'ffmpeg failed');
}
await browser.close();
