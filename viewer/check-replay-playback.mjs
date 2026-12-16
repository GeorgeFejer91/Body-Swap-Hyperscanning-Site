import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const [site, executablePath, key, referencePath, fromArg, toArg] = process.argv.slice(2);
assert(site && executablePath && key && referencePath,
  'Usage: node viewer/check-replay-playback.mjs LOCAL_SITE CHROME TAKE SOURCE.mp4 [FROM TO]');
assert((fromArg === undefined) === (toArg === undefined), 'Provide both comparison boundaries.');
const from = fromArg === undefined ? 0 : Number(fromArg);
const requestedEnd = toArg === undefined ? undefined : Number(toArg);
assert(Number.isFinite(from) && from >= 0);
assert(requestedEnd === undefined || (Number.isFinite(requestedEnd) && requestedEnd > from));
const root = new URL(site);
assert(['localhost', '127.0.0.1', '[::1]'].includes(root.hostname), 'Serve the viewer locally to compare private footage.');
if (!root.pathname.endsWith('/')) root.pathname += '/';
const assets = new URL('assets/study/', root);
const index = await fetch(new URL('replay-library/index.json', assets));
assert(index.ok, `Could not load catalogue: ${index.status}`);
const matches = Object.values((await index.json()).dyads).flatMap(dyad => dyad.takes.filter(take => take.key === key));
assert.equal(matches.length, 1, `Expected one catalogue entry for ${key}`);
const take = matches[0];
const replay = await fetch(new URL(take.path, assets));
assert(replay.ok, `Could not load replay: ${replay.status}`);
const payload = Buffer.from(await replay.arrayBuffer());
const recording = JSON.parse((payload[0] === 31 && payload[1] === 139 ? gunzipSync(payload) : payload).toString());
const hash = createHash('sha256');
for await (const chunk of createReadStream(referencePath)) hash.update(chunk);
const sourceSha256 = hash.digest('hex');
assert.equal(sourceSha256, recording.reference?.sha256, 'The source does not match the selected replay.');
const reference = await open(referencePath, 'r');
const { size } = await reference.stat();

const refURL = new URL('./private-replay-reference.mp4', root);
let browser;
try {
  browser = await chromium.launch({ executablePath, headless: false,
    args: ['--window-position=0,0', '--window-size=1680,1010'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 875 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (/Using the released motion for this trial|Shader Error|GL_INVALID|Framebuffer incomplete/.test(message.text())) {
      errors.push(message.text().slice(0, 320));
    }
  });
  await page.route(url => url.href === refURL.href, async route => {
    const requested = route.request().headers().range;
    const range = requested?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = Math.min(range?.[2] ? Number(range[2]) : size - 1, size - 1, start + 2 * 1024 * 1024 - 1);
    if ((requested && !range) || start > end) {
      return route.fulfill({ status: 416, headers: { 'content-range': `bytes */${size}` } });
    }
    const { buffer, bytesRead } = await reference.read(Buffer.alloc(end - start + 1), 0, end - start + 1, start);
    assert.equal(bytesRead, end - start + 1);
    return route.fulfill({ status: 206, contentType: 'video/mp4',
      headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}` }, body: buffer });
  });

  const viewerURL = new URL(root);
  viewerURL.searchParams.set('trial', key);
  await page.goto(viewerURL.href);
  await page.waitForSelector('#stage[data-replay=ready]', { timeout: 60000 });
  assert.equal(await page.locator('#experiment [aria-current="step"]').getAttribute('value'), key);
  assert.equal(await page.locator('#stage').getAttribute('data-condition'), take.condition);
  await page.evaluate(async referenceURL => {
    document.documentElement.style.marginRight = '375px';
    const video = document.createElement('video');
    video.id = 'reference-video';
    video.style.cssText = 'position:fixed;right:5px;top:230px;width:365px;z-index:20';
    video.muted = true;
    video.preload = 'auto';
    document.body.append(video);
    await new Promise((resolve, reject) => {
      video.addEventListener('loadedmetadata', resolve, { once: true });
      video.addEventListener('error', () => reject(new Error('The original video could not load.')), { once: true });
      video.src = referenceURL;
    });
  }, refURL.href);
  const scene = page.locator('#scene');
  await scene.scrollIntoViewIfNeeded();
  for (let i = 0; i < 4; i++) await scene.press('ArrowDown');

  const result = await page.evaluate(async ({ from, requestedEnd }) => {
    const source = document.querySelector('#reference-video');
    const scene = document.querySelector('#scene');
    const slider = document.querySelector('#movement-time');
    const play = document.querySelector('#play');
    const views = [scene, document.querySelector('#pov-a'), document.querySelector('#pov-b'), source].map(element => {
      const { width, height, left, right, top, bottom } = element.getBoundingClientRect();
      if (width <= 0 || height <= 0 || left < 0 || right > innerWidth || top < 0 || bottom > innerHeight) {
        throw new Error(`${element.id} is outside the comparison viewport.`);
      }
      return { id: element.id, width, height };
    });
    const replayDuration = Number(slider.max);
    if (Math.abs(source.duration - replayDuration) > .20) throw new Error('The video and replay lengths differ.');
    const fullTake = requestedEnd === undefined;
    const end = requestedEnd ?? Math.min(source.duration, replayDuration);
    if (!(from < end && end <= Math.min(source.duration, replayDuration))) throw new Error('Invalid comparison interval.');
    const replayEnded = () => Number(slider.value) >= replayDuration - 1e-6 && !play.textContent.includes('Pause');
    function seekReplay(seconds) {
      slider.value = String(seconds);
      slider.dispatchEvent(new Event('input'));
    }
    async function within(promise, milliseconds, message) {
      let timer;
      try {
        return await Promise.race([promise, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(message)), milliseconds);
        })]);
      } finally {
        clearTimeout(timer);
      }
    }
    if (source.currentTime !== from) {
      const sought = new Promise(resolve => source.addEventListener('seeked', resolve, { once: true }));
      source.currentTime = from;
      await within(sought, 10000, 'The source could not seek to the comparison start.');
    }
    seekReplay(from);

    const sourceFrames = [], animation = [], visibilityChanges = [];
    document.addEventListener('visibilitychange', () => visibilityChanges.push([document.visibilityState, performance.now()]));
    let sourceFrameHandle;
    function sampleSource(now, frame) {
      sourceFrames.push([now, frame.expectedDisplayTime, frame.mediaTime, frame.presentedFrames]);
      sourceFrameHandle = source.requestVideoFrameCallback(sampleSource);
    }
    const sourceQuality = source.getVideoPlaybackQuality();
    sourceFrameHandle = source.requestVideoFrameCallback(sampleSource);
    await within(source.play(), 10000, 'The original video could not start playback.');
    // Begin normal replay from the original video's running media clock.
    seekReplay(source.currentTime);
    const started = { wall: performance.now(), media: Number(slider.value) };
    play.click();
    await within(new Promise(resolve => {
      const tick = now => {
        animation.push([now, source.currentTime, Number(slider.value)]);
        const complete = fullTake ? source.ended && replayEnded() : source.currentTime >= end || source.ended;
        if (complete) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }), 1000 * (end - from + 15), 'Playback did not reach the requested comparison end.');
    const sourceEndedNaturally = source.ended;
    const replayEndedNaturally = replayEnded();
    if (play.textContent.includes('Pause')) play.click();
    source.pause();
    source.cancelVideoFrameCallback(sourceFrameHandle);
    const quality = source.getVideoPlaybackQuality();
    const gl = scene.getContext('webgl2');
    const debug = gl?.getExtension('WEBGL_debug_renderer_info');
    return { start: from, end, fullTake, started, sourceDuration: source.duration, replayDuration,
      sourceThrough: source.currentTime, replayThrough: Number(slider.value),
      sourceEndedNaturally, replayEndedNaturally,
      clockDifferenceMs: 1000 * (Number(slider.value) - source.currentTime),
      sourceDropped: quality.droppedVideoFrames - sourceQuality.droppedVideoFrames,
      sourceTotal: quality.totalVideoFrames - sourceQuality.totalVideoFrames,
      sourceFrames, animation, views, visibilityChanges,
      display: { width: screen.width, height: screen.height, pixelRatio: devicePixelRatio },
      hardware: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
      overviewContext: gl.getContextAttributes(),
      assets: performance.getEntriesByType('resource').map(entry => entry.name).filter(name =>
        /\/assets\/study\/(preview\.js|setup\.glb|replay-reviews\/)/.test(name)),
    };
  }, { from, requestedEnd });
  assert.deepEqual(errors, []);
  assert(result.sourceFrames.length > 1, 'No source frame timing was observed.');
  assert(result.animation.length > 1, 'No animation timing was observed.');
  function intervals(samples) {
    const ordered = samples.slice(1).map((sample, i) => sample[0] - samples[i][0]).sort((a, b) => a - b);
    return ordered.length ? { count: ordered.length, medianMs: ordered[Math.floor(ordered.length / 2)],
      p95Ms: ordered[Math.floor(ordered.length * .95)], longestMs: ordered.at(-1) } : null;
  }
  console.log(JSON.stringify({ replay: key, sourceSha256,
    catalogueAssetSha256: createHash('sha256').update(payload).digest('hex'),
    browser: browser.version(), totals: {
      animation: intervals(result.animation), source: intervals(result.sourceFrames),
    }, ...result }, null, 2));
} finally {
  try {
    await browser?.close();
  } finally {
    await reference.close();
  }
}
