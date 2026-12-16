import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { gunzipSync } from 'node:zlib';

const [site, executablePath] = process.argv.slice(2);
const study = new URL('./assets/study/', site);
async function file(path) {
  const response = await fetch(new URL(path, study));
  assert(response.ok, `${path}: ${response.status}`);
  return response;
}
const { dyads } = await (await file('motion/index.json')).json();
const { replays } = await (await file('ecg/index.json')).json();
const takes = new Map(Object.values(dyads).flatMap(entry => entry.takes.map(take => [take.key, take])));
const cardiac = [...takes.keys()].filter(key => takes.get(key).motion.ecg || replays[key]);
const initial = '005-006/control_leader';
assert.equal(dyads['005-006'].takes.length, 9);
assert(cardiac.length);
const browser = await chromium.launch({ executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1340, height: 1700 }, deviceScaleFactor: .75 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'warning' && /preview unavailable|could not be loaded/i.test(m.text())) console.warn(m.text()); });
  page.on('requestfailed', r => { if (!r.failure()?.errorText.includes('ABORTED')) console.warn(r.url(), r.failure()); });
  page.on('response', r => {
    if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(r.status() + ' ' + r.url());
  });
  const slider = page.locator('#movement-time');
  const ready = async key => {
    await page.locator(`#experiment button[value="${key}"][aria-current="step"]`).waitFor();
    await page.locator('#stage[data-replay="ready"]').waitFor({ timeout: 60000 });
    assert.match(await page.locator('#replay-status').innerText(), /Blender motion preview/);
    assert.equal(Number(await slider.getAttribute('max')), takes.get(key).motion.ticks / 30000);
  };
  const seek = t => slider.evaluate((range, time) => {
    range.value = time;
    range.dispatchEvent(new Event('input'));
  }, t);
  async function check(key) {
    const take = takes.get(key);
    const dyad = key.split('/')[0];
    const picker = page.locator(`select:has(option[value="${dyad}"])`);
    if (await picker.inputValue() !== dyad) await picker.selectOption(dyad);
    const button = page.locator(`#experiment button[value="${key}"]`);
    if (!await button.getAttribute('aria-current')) await button.click();
    await ready(key);
    const expected = Object.keys(take.motion.eeg?.sources ?? {}).map(side => 'eeg-' + side.toLowerCase());
    let time = take.motion.ticks / 60000;
    if (replays[key] || take.motion.ecg) {
      const digest = take.motion.ecg ?? replays[key];
      const response = await file((take.motion.ecg ? 'motion/' : '') + 'ecg/' + digest + '.json.gz');
      const data = JSON.parse(gunzipSync(await response.arrayBuffer()));
      for (const trace of data.traces) expected.push('ecg-' + trace.side.toLowerCase());
      const times = data.traces[0].times;
      time = times[Math.floor(times.length / 2)] - (take.motion.ecg ? 0 : take.motion.clock.offset);
    }
    await seek(time);
    for (const id of ['eeg-a', 'eeg-b', 'ecg-a', 'ecg-b']) {
      const panel = page.locator('#' + id);
      if (!expected.includes(id)) {
        if (id.startsWith('ecg')) await panel.getByText('No aligned ECG waveform for this condition.').waitFor();
        assert(!await panel.locator('canvas').isVisible(), 'Stale chart ' + id);
        continue;
      }
      await panel.locator('canvas').waitFor();
      await panel.scrollIntoViewIfNeeded();
      await page.waitForFunction(([id, value]) => Math.abs(Number(
        document.querySelector('#' + id + ' canvas').dataset.cursorTime) - value) < .00001, [id, time]);
    }
    console.log(key, time.toFixed(3), expected.join(' '));
    if (key === '071-072/control_freeflow') {
      if (process.env.PLAYBACK_SCREENSHOT) await page.screenshot({ path: process.env.PLAYBACK_SCREENSHOT });
      await page.locator('#play').click();
      await page.waitForFunction(t => Number(document.querySelector('#movement-time').value) > t + .25, time);
      await page.locator('#play').click();
      const paused = Number(await slider.inputValue());
      assert(paused > time);
      for (const id of expected) {
        const cursor = await page.locator('#' + id + ' canvas').getAttribute('data-cursor-time');
        assert(Math.abs(Number(cursor) - paused) < .00001, 'Drift at pause ' + id);
      }
    }
  }
  await page.goto(site);
  await ready('093-094/control_freeflow');
  await page.goto(new URL('?trial=' + encodeURIComponent(initial), site).href);
  await ready(initial);
  assert.equal(await page.locator('#experiment button').count(), 21);
  await check(initial);
  const sequence = await page.locator('#experiment .task[value]').evaluateAll(boxes => boxes.map(b => b.value));
  assert.equal(sequence.length, 9);
  await seek(takes.get(initial).motion.ticks / 30000 - .15);
  await page.locator('#play').click();
  await ready(sequence[1]);
  await page.locator('#play').click();
  for (const key of sequence.slice(1)) await check(key);
  for (const key of cardiac) await check(key);
  await check('005-006/3pp_follower');
  await page.locator('#experiment .rest').first().click();
  await page.waitForFunction(() => document.querySelector('#stage').dataset.replay !== 'loading');
  assert(!await page.locator('#replay-status').isVisible() ||
    !/Blender motion preview/.test(await page.locator('#replay-status').innerText()));
  await check(initial);
  assert.deepEqual(errors, []);
  console.log(`Verified 9 conditions, auto-advance, pause, seek and ${cardiac.length} synchronized ECG previews.`);
} finally {
  await browser.close();
}
