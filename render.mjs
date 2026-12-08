import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname);
const args = process.argv.slice(2);
const stillsArg = args.includes('--stills') ? args[args.indexOf('--stills') + 1] : null;
const onlyFrames = stillsArg ? stillsArg.split(',').map(Number) : null;

const framesDir = path.join(ROOT, onlyFrames ? 'qa_stills' : 'frames');
fs.mkdirSync(framesDir, { recursive: true });

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

import os from 'node:os';
import { readdirSync } from 'node:fs';

function findChrome() {
  if (process.env.CHROME && fs.existsSync(process.env.CHROME)) return process.env.CHROME;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cache)) {
    for (const d of readdirSync(cache).filter(d => d.startsWith('chromium-')).sort().reverse()) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const candidate = path.join(cache, d, rel);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error('No Chromium found. Run: npx playwright install chromium');
}

function ffmpegHasEncoder(bin) {
  try {
    const r = spawnSync(bin, ['-hide_banner', '-encoders'], { encoding: 'utf8', maxBuffer: 32 << 20 });
    return typeof r.stdout === 'string' && /libx264/.test(r.stdout);
  } catch { return false; }
}

function findFfmpeg() {
  // 1. explicit override
  if (process.env.FFMPEG && fs.existsSync(process.env.FFMPEG)) return process.env.FFMPEG;
  // 2. PATH — the static build installed by CI lands here
  for (const p of (process.env.PATH || '').split(path.delimiter)) {
    const c = path.join(p, 'ffmpeg');
    if (fs.existsSync(c) && ffmpegHasEncoder(c)) return c;
  }
  // 3. Playwright's cache last: it ships a screen-recording build with no libx264
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cache)) {
    for (const d of readdirSync(cache).filter(d => d.startsWith('ffmpeg-')).sort().reverse()) {
      const c = path.join(cache, d, 'ffmpeg-linux');
      if (fs.existsSync(c) && ffmpegHasEncoder(c)) return c;
    }
  }
  throw new Error('No full ffmpeg (with libx264) found. Install one or set $FFMPEG.');
}

const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
  ],
});

const page = await browser.newPage();
page.on('console', msg => {
  if (msg.type() === 'error' || msg.type() === 'warn') console.log('[browser]', msg.text());
});
page.on('pageerror', err => console.log('[pageerror]', err.message));

await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${port}/index.html`);
await page.waitForFunction('window.REEL && window.REEL.ready === true && window.TIMELINE && window.TIMELINE.segments.length > 0', { timeout: 60000 });

const info = await page.evaluate(() => ({ totalFrames: window.REEL.totalFrames, fps: window.REEL.fps }));
console.log(`Loaded timeline: ${info.totalFrames} frames @ ${info.fps} fps`);

const list = onlyFrames || Array.from({ length: info.totalFrames }, (_, i) => i);
const t0 = Date.now();

for (const i of list) {
  await page.evaluate(idx => window.REEL.renderFrame(idx), i);
  const dataUrl = await page.evaluate(() => window.REEL.grab());
  const outName = onlyFrames ? `still_${String(i).padStart(4, '0')}.png` : `f_${String(i).padStart(5, '0')}.png`;
  fs.writeFileSync(path.join(framesDir, outName), Buffer.from(dataUrl.split(',')[1], 'base64'));
  if (!onlyFrames && i % 50 === 0) {
    console.log(`Rendered frame ${i}/${info.totalFrames} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
}

await browser.close();
server.close();
console.log(`Finished rendering ${list.length} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

const FFMPEG_BIN = findFfmpeg();
console.log('ffmpeg:', FFMPEG_BIN);

if (!onlyFrames) {
  const frameFiles = fs.readdirSync(framesDir).filter(f => f.endsWith('.png'));
  if (frameFiles.length !== info.totalFrames) {
    throw new Error(`expected ${info.totalFrames} frames, found ${frameFiles.length}`);
  }
  const outMp4 = path.join(ROOT, 'nepali_tole_reel.mp4');
  const res = spawnSync(
    FFMPEG_BIN,
    [
      '-y',
      '-loglevel', 'error',
      '-framerate', String(info.fps),
      '-i', path.join(framesDir, 'f_%05d.png'),
      '-i', path.join(ROOT, 'audio_mix.wav'),
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-crf', '17',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-shortest',
      outMp4,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  if (res.error) throw new Error(`could not run ffmpeg: ${res.error.message}`);
  if (res.status !== 0) {
    if (res.stdout) console.log(res.stdout.slice(-2000));
    if (res.stderr) console.log(res.stderr.slice(-2000));
    throw new Error(`ffmpeg encoding failed (exit ${res.status})`);
  }
  console.log('Muxed final video:', outMp4);
}
