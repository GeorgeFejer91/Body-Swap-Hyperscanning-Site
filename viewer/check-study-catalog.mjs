import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright-core';

const [site, executablePath] = process.argv.slice(2);
const url = new URL('./catalog/', site);
const index = await fetch(new URL('./catalog.json', url)).then(r => r.json());
const publication = await fetch(new URL('./published-downloads.json', url)).then(r => r.json());
assert.equal(index.dyads.length, 48);
assert.equal(index.participant_count, 96);
assert.equal(index.trials.length, 432);
const previews = await fetch(new URL('./assets/study/motion/index.json', site)).then(r => r.json());
const motionKeys = new Set(Object.values(previews.dyads).flatMap(d => d.takes.map(t => t.key)));
const ready = index.trials.filter(t => t.replays.length || motionKeys.has(t.id)).length;
const replayCount = index.trials.flatMap(t => t.replays).length;
assert.equal(replayCount, index.tables.find(t => t.path === "tables/replay-files.csv").rows);
assert(ready > 0 && ready < index.trials.length);
if (index.tables.some(t => t.path === 'tables/trial-eeg-windows.csv')) {
  const companion = index.trials.find(t => t.id === '005-006/control_leader');
  assert.equal(companion.eeg_wearers, 2);
  assert(companion.participants.every(p => p.eeg_finite_cz_samples_in_window > 0));
}
assert(index.downloads.every(v => Number(v.bytes) < 2 * 1024 ** 3));
for (const table of index.tables) {
  const response = await fetch(new URL(table.path, url));
  assert(response.ok, String(response.url));
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length, table.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), table.sha256);
}

const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  await page.goto(url.href);
  const rows = page.locator('#trial-rows > li');
  const dyad = page.getByLabel('Participant dyad', { exact: true });
  const view = page.getByLabel('Viewing condition', { exact: true });
  const coverage = page.getByLabel('Replay coverage', { exact: true });
  await page.waitForFunction(count => document.querySelectorAll('#archive-rows > li').length === count, index.downloads.length);
  assert.equal(await rows.count(), 9);
  assert.equal(await dyad.locator('option').count(), 49);
  assert.equal(await page.locator('#table-rows > li').count(), index.tables.length);
  assert.equal(await page.locator('#archive-rows a').count(), publication.assets.length);
  const missingReplayDyad = index.dyads.find(pair =>
    !index.trials.some(trial => trial.dyad === pair && (trial.replays.length || motionKeys.has(trial.id))));
  assert(missingReplayDyad, 'Expected a dyad with unqualified replay coverage.');
  await dyad.selectOption(missingReplayDyad);
  assert.equal(await rows.count(), 9);
  assert.equal(await rows.locator('a').count(), 0);
  await coverage.selectOption('available');
  assert.equal(await rows.count(), 0);
  await dyad.selectOption('');
  assert.equal(await rows.count(), ready);
  assert.equal(await rows.locator('a').count(), publication.replays ? replayCount + motionKeys.size : 0);
  const cardiac = await fetch(new URL('./assets/study/ecg/index.json', site)).then(r => r.json());
  const matched = Object.values(previews.dyads).flatMap(d => d.takes).filter(t =>
    t.views && (t.motion.ecg || (t.motion.clock && cardiac.replays[t.key])));
  await coverage.selectOption('synchronized');
  assert.equal(await rows.count(), matched.length);
  assert.equal(await rows.locator('a').filter({ hasText: 'Play Blender preview' }).count(), matched.length);
  await coverage.selectOption('');
  assert.equal(await rows.count(), 432);
  const modeCandidates = index.trials.filter(trial => trial.camera.startsWith('Viewing mode unresolved'));
  if (modeCandidates.length) {
    const pair = modeCandidates[0].dyad;
    await dyad.selectOption(pair);
    const candidates = rows.filter({ hasText: 'Viewing mode unresolved' });
    const expected = modeCandidates.filter(trial => trial.dyad === pair);
    assert.equal(await candidates.count(), expected.length);
    const candidateLinks = expected.reduce((count, trial) => count + trial.replays.length + Number(motionKeys.has(trial.id)), 0);
    assert.equal(await candidates.locator('a').count(), publication.replays ? candidateLinks : 0);
  }
  await dyad.selectOption('017-018');
  await view.selectOption('1pp');
  assert.equal(await rows.count(), 3);
  if (publication.replays) {
    const link = await rows.locator('a').first().getAttribute('href');
    assert(new URL(link, url).searchParams.get('trial').startsWith('017-018/1pp_'));
  }
  await dyad.focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'view-filter');
  for (const [width, height] of [[320, 740], [390, 844], [844, 390], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      `Catalogue overflows at ${width} × ${height}.`);
  }
  await page.setViewportSize({ width: 640, height: 900 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important } * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important } p { margin-block-end: 2em !important }' });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  assert.deepEqual(failures, []);
  console.log(`Verified ${index.trials.length} trial rows, ${index.tables.length} HTTP table checksums, ${index.downloads.length} indexed archive volumes and catalogue filtering, focus and reflow.`);
} finally {
  await browser.close();
}
