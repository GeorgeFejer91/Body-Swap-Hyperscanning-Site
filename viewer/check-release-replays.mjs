import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const [site, executablePath, ...requested] = process.argv.slice(2);
const expectedEnds = JSON.parse(process.env.REPLAY_ENDS ?? '{}');
const catalogUrl = new URL('./assets/study/replay-library/index.json', site);
const response = await fetch(catalogUrl);
assert(response.ok, `Could not load catalog: ${response.status}`);
const { dyads } = await response.json();
assert(Object.keys(dyads).length > 0);
const expectedRoles = new Map([
  ['a', ['Leader', 'Follower']],
  ['b', ['Follower', 'Leader']],
  ['joint', ['Joint action', 'Joint action']],
  [null, ['Role unresolved', 'Role unresolved']],
]);
const browser = await chromium.launch({ executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(site);
  const stage = page.locator('#stage');
  const timeline = page.getByRole('slider', { name: 'Movement time' });
  const play = page.getByRole('button', { name: 'Play movement' });
  const pause = page.getByRole('button', { name: 'Pause movement' });
  await page.waitForSelector('#stage[data-replay="ready"]', { timeout: 60000 });
  let tested = 0;
  for (const [dyad, { takes, participants }] of Object.entries(dyads)) {
    const selection = requested.length ? takes.filter(take => requested.includes(take.key)) : takes;
    if (!selection.length) continue;
    await page.getByLabel('Participant dyad', { exact: true }).selectOption(dyad);
    for (const take of selection) {
      try {
        await page.getByLabel('Trial', { exact: true }).selectOption(take.key);
        await page.waitForFunction(() => ['ready', 'unavailable'].includes(document.querySelector('#stage').dataset.replay));
        assert.equal(await stage.getAttribute('data-replay'), 'ready');
        assert.equal(await stage.getAttribute('data-condition'), take.condition);
        assert.equal(await page.locator('#identity-a').textContent(), `Participant ${participants.A}`);
        assert.equal(await page.locator('#identity-b').textContent(), `Participant ${participants.B}`);
        assert(expectedRoles.has(take.assignedRole), 'Missing or invalid reviewed role in catalogue');
        const [roleA, roleB] = expectedRoles.get(take.assignedRole);
        assert.equal(await page.locator('#role-a').textContent(), roleA);
        assert.equal(await page.locator('#role-b').textContent(), roleB);
        assert.equal(await page.locator('#pov-a-role').textContent(), roleA);
        assert.equal(await page.locator('#pov-b-role').textContent(), roleB);
        assert.equal(await page.locator('.eeg-traces canvas:visible').count(), take.views);
        const duration = Number(await timeline.getAttribute('max'));
        assert(duration > 0);
        if (take.sourceDisplayEnd) {
          const { seconds, conditionWindow } = take.sourceDisplayEnd;
          assert(Math.abs(duration - seconds) < 0.000001, `Playback ended at ${duration}s`);
          const { start, end, basis } = conditionWindow;
          const label = basis === 'visual' ? 'Visual movement window' : 'Estimated condition window';
          const window = page.locator('#eeg-condition');
          assert(await window.isVisible());
          const note = start < 0 || end > duration ? ' · extends beyond the source excerpt' : '';
          assert.equal(await window.textContent(), `${label} ${start.toFixed(2)} to ${end.toFixed(2)} s${note}`);
        }
        if (Object.hasOwn(expectedEnds, take.key)) {
          assert(Math.abs(duration - expectedEnds[take.key]) < 0.000001, `Playback ended at ${duration}s`);
        }
        await timeline.evaluate((input, duration) => {
          for (const value of [duration, duration / 2, 0]) {
            input.value = String(value);
            input.dispatchEvent(new Event('input'));
          }
        }, duration);
        await play.click();
        await page.waitForFunction(() => Number(document.querySelector('#movement-time').value) > 0);
        await pause.click();
        tested++;
        if (tested % 20 === 0) console.log(`Verified ${tested} replays`);
      } catch (error) {
        throw new Error(take.key, { cause: error });
      }
    }
  }
  if (requested.length) assert.equal(tested, new Set(requested).size);
  assert.deepEqual(errors, []);
  const visibleState = await page.locator('#replay-status').textContent();
  for (const [width, height] of [[320, 740], [390, 844], [844, 390], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      `Viewport overflows at ${width} × ${height}.`);
    for (const selector of ['.views figure', '.views canvas']) {
      const bounds = await page.locator(selector).evaluateAll(nodes => nodes.map(node => {
        const { top, bottom } = node.getBoundingClientRect();
        return [top, bottom];
      }));
      assert.equal(bounds.length, 3);
      const [overview, left, right] = bounds;
      const row = width > 992 ? bounds : [left, right];
      if (width <= 992) assert(overview[1] <= left[0], 'The overview overlaps the participant views');
      assert(row.every(([top, bottom]) => bottom > top &&
        Math.abs(top - left[0]) <= 1 && Math.abs(bottom - left[1]) <= 1),
        `${selector} misaligned at ${width} × ${height}: ${JSON.stringify(bounds)}`);
    }
    assert.equal(await page.locator('#replay-status').textContent(), visibleState);
  }
  await page.setViewportSize({ width: 640, height: 900 });
  const overrides = await page.addStyleTag({ content: 'html { font-size: 200% !important } .role, .pov-role { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important }' });
  assert(await page.evaluate(() => [...document.querySelectorAll('.role, .pov-role')].every(label =>
    label.clientWidth === 0 || label.scrollWidth <= label.clientWidth)));
  await overrides.evaluate(style => style.remove());
  await page.getByLabel('Participant dyad', { exact: true }).focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'trial');
  console.log(`Verified ${tested} replays, four viewport sizes and keyboard focus order.`);
} finally {
  await browser.close();
}
