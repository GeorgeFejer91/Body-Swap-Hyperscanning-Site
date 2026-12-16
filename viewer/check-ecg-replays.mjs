import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { prepareEcg } from './ecg-replay.mjs';

const [site, executablePath] = process.argv.slice(2);
const study = new URL('./assets/study/', site);
async function fetchFile(relative) {
  const response = await fetch(new URL(relative, study));
  assert(response.ok, `Could not load ${relative}: ${response.status}`);
  return response;
}

const { dyads } = await (await fetchFile('replay-library/index.json')).json();
const { replays } = await (await fetchFile('ecg/index.json')).json();
const pairs = Object.entries(dyads).flatMap(([dyad, data]) =>
  data.takes.map(take => ({ dyad, take, participants: data.participants })));
const all = new Map(pairs.map(item => [item.take.key, item]));
const previews = [];
for (const [id, digest] of Object.entries(replays)) {
  const item = all.get(id);
  assert(item, `Missing replay for ${id}`);
  const bytes = gunzipSync(Buffer.from(await (await fetchFile(`ecg/${digest}.json.gz`)).arrayBuffer()));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  const preview = JSON.parse(bytes);
  const recordingBytes = Buffer.from(await (await fetchFile(item.take.path)).arrayBuffer());
  assert.equal(createHash('sha256').update(recordingBytes).digest('hex'), preview.replaySha256);
  const recording = JSON.parse(gunzipSync(recordingBytes));
  assert.equal(recording.title, item.take.trial);
  prepareEcg(preview, item.take, item.participants, recording.reference, preview.videoDuration);
  previews.push({ ...item, preview });
}
assert(previews.length);

const absent = pairs.find(item => !Object.hasOwn(replays, item.take.key) && item.take.views);
assert(absent);
const browser = await chromium.launch({ executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('?archive=1', site).href);
  await page.waitForSelector('#stage[data-replay="ready"]', { timeout: 60000 });
  const timeline = page.getByRole('slider', { name: 'Movement time' });
  async function select({ dyad, take }) {
    const option = page.locator(`select option[value="${dyad}"]`).first();
    const picker = option.locator('xpath=..');
    if (await picker.inputValue() !== dyad) await picker.selectOption(dyad);
    const choice = page.locator(`button[value="${take.key}"]`);
    if (await choice.getAttribute('aria-current') !== 'step') await choice.click();
    await page.waitForSelector(`button[value="${take.key}"][aria-current="step"]`);
    await page.waitForSelector('#stage[data-replay="ready"]', { timeout: 60000 });
  }
  async function check(entry, stacked) {
    await select(entry);
    for (const side of ['b', 'a']) {
      const ecg = page.locator(`#ecg-${side}`);
      const eeg = page.locator(`#eeg-${side}`);
      const trace = entry.preview?.traces.find(t => t.side.toLowerCase() === side);
      assert((await ecg.locator('h3').textContent()).includes(entry.participants[side.toUpperCase()]));
      if (!trace) {
        await ecg.getByText('No aligned ECG waveform for this condition.').waitFor();
        assert(!await ecg.locator('canvas').isVisible());
        continue;
      }
      const canvas = ecg.locator('canvas');
      await canvas.waitFor();
      const ecgBox = await ecg.boundingBox();
      const eegBox = await eeg.boundingBox();
      assert(ecgBox.y >= eegBox.y + eegBox.height - 1);
      const cursor = trace.times[Math.floor(trace.times.length / 2)];
      await timeline.evaluate((input, value) => {
        input.value = String(value);
        input.dispatchEvent(new Event('input'));
      }, cursor);
      await ecg.scrollIntoViewIfNeeded();
      await page.waitForFunction(([selector, value]) => Math.abs(Number(
        document.querySelector(selector).dataset.cursorTime) - value) < .001, [`#ecg-${side} canvas`, cursor]);
      assert(await canvas.evaluate(element => {
        const pixels = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
        return pixels.some((red, i) => i % 4 === 0 && pixels[i+3] && Math.abs(red - pixels[i+1]) > 33);
      }), 'No colored ECG samples were drawn');
      if (!stacked) {
        await eeg.scrollIntoViewIfNeeded();
        await page.waitForFunction(([selector, value]) => Math.abs(Number(
          document.querySelector(selector).dataset.cursorTime) - value) < .001, [`#eeg-${side} canvas`, cursor]);
      }
    }
  }
  for (const entry of previews) await check(entry, false);
  await check(absent, false);
  await page.setViewportSize({ width: 360, height: 800 });
  await check(previews.find(item => item.preview.traces.length === 2) ?? previews[0], true);
  const width = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth, page: document.documentElement.scrollWidth,
  }));
  assert(width.page <= width.viewport, 'Mobile layout overflows horizontally');
  assert.deepEqual(errors, []);
  console.log(`Verified all ${previews.length} ECG replay assets and tested each in the browser.`);
} finally {
  await browser.close();
}
