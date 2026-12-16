import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const [site, executablePath, ...requested] = process.argv.slice(2);
const expectedEnds = JSON.parse(process.env.REPLAY_ENDS ?? '{}');
const catalogUrl = new URL('./assets/study/replay-library/index.json', site);
const response = await fetch(catalogUrl);
assert(response.ok, `Could not load catalog: ${response.status}`);
const { dyads } = await response.json();
const phaseMap = await (await fetch(new URL('./assets/study/timeline.json', site))).json();
const eegIndex = await (await fetch(new URL('./assets/study/eeg/index.json', site))).json();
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
  await page.goto(new URL('?archive=1', site).href);
  const stage = page.locator('#stage');
  const timeline = page.getByRole('slider', { name: 'Movement time' });
  const play = page.getByRole('button', { name: 'Play movement' });
  const pause = page.getByRole('button', { name: 'Pause movement' });
  await page.waitForSelector('#stage[data-replay="ready"]', { timeout: 60000 });
  const full = page.getByLabel('Full dataset', { exact: true });
  const partial = page.getByLabel('Partial dataset', { exact: true });
  const track = page.getByRole('group', { name: 'Experiment timeline' });
  const active = track.locator('[aria-current="step"]');
  const fullPairs = Object.keys(dyads).filter(id => {
    const trials = dyads[id].takes.filter(take => take.extent === 'full_trial' && take.views === 2);
    return new Set(trials.map(take => take.trial)).size === 9;
  });
  const options = picker => picker.locator('option:enabled').evaluateAll(items => items.map(item => item.value));
  assert.deepEqual(await options(full), fullPairs);
  assert.deepEqual(await options(partial), Object.keys(phaseMap).sort().filter(id => !fullPairs.includes(id)));
  for (const [id, entry] of Object.entries(phaseMap)) {
    await (fullPairs.includes(id) ? full : partial).selectOption(id);
    const mapped = await track.locator('button').evaluateAll(nodes =>
      nodes.map(b => [b.dataset.phase, b.value, Number(b.dataset.step)]));
    let n = 0;
    for (const [i, p] of entry.phases.entries()) {
      assert.deepEqual(mapped[i], [p.id, p.replay ?? '', n + 1], id);
      if (!p.replay?.includes('/attempt-')) n++;
    }
    assert.equal(mapped.length, entry.phases.length);
    assert.equal(n, 21);
  }
  await partial.selectOption('001-002');
  await track.locator('[data-phase="001-002/rs2"]').click();
  assert(await page.locator('#replay-view').isHidden());
  assert(await page.locator('#next-replay').isHidden());
  assert.match(await page.locator('#phase-evidence').innerText(), /unverified/);
  await full.selectOption('017-018');
  await track.locator('[data-phase="017-018/rs7"]').click();
  assert.match(await page.locator('#phase-evidence').innerText(), /Conflicting/);
  await page.locator('#next-replay').click();
  await page.waitForSelector('#stage[data-replay="ready"]');
  assert.equal(await active.getAttribute('value'), '017-018/1pp_leader');
  await pause.click();
  let tested = 0;
  for (const [dyad, { takes, participants }] of Object.entries(dyads)) {
    const selection = requested.length ? takes.filter(take => requested.includes(take.key)) : takes;
    if (!selection.length) continue;
    const [picker, other] = fullPairs.includes(dyad) ? [full, partial] : [partial, full];
    await picker.selectOption(dyad);
    assert.equal(await other.inputValue(), '');
    const phases = await track.locator('button').evaluateAll(buttons => buttons.map(box => box.value || box.innerText));
    const tasks = phases.filter(key => key.includes('/'));
    assert.deepEqual([...tasks].sort(), takes.map(take => take.key).sort());
    const protocol = phases.filter(label => !label.includes('/attempt-'));
    assert.equal(protocol.length, 21);
    assert.equal(protocol[0], 'Eye gaze\nBefore');
    assert.equal(protocol.at(-1), 'Eye gaze\nAfter');
    assert.deepEqual([1, 2, 3, 4, 8, 9, 13, 14, 18, 19].map(i => protocol[i]),
      Array.from({ length: 10 }, (_, i) => `RS${i}`));
    const rests = await track.locator('.rest').evaluateAll(boxes => boxes.map(box => ({
      name: box.getAttribute('aria-label'), open: Boolean(box.querySelector('.eye.open')),
    })));
    rests.forEach(({ name, open }, i) => {
      assert.equal(open, i % 2 === 0);
      assert(name.includes(open ? 'Eyes open' : 'Eyes closed'));
    });
    if (dyads[dyad].trialOrder) {
      assert.deepEqual(tasks.filter(key => !key.includes('/attempt-')),
        dyads[dyad].trialOrder.filter(id => takes.some(take => take.key === id)));
    }
    for (const take of selection) {
      try {
        const box = track.locator(`[value="${take.key}"]`);
        if (await active.getAttribute('value') !== take.key) await box.click();
        await page.waitForFunction(() => ['ready', 'unavailable'].includes(document.querySelector('#stage').dataset.replay));
        assert.equal(await active.getAttribute('value'), take.key);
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
        assert.equal(await page.locator('.eeg-labels span').count(), 24 * take.views);
        const eeg = eegIndex.replays[take.key];
        if (take.views) {
          assert.equal(eeg.condition, take.condition);
          await timeline.evaluate((input, start) => {
            input.value = String(Math.max(0, start));
            input.dispatchEvent(new Event('input'));
          }, eeg.conditionStart);
        }
        for (const seat of ['a', 'b']) {
          const panel = page.locator(`#eeg-${seat}`);
          const source = eeg?.sources[seat.toUpperCase()];
          assert.equal(await panel.locator('canvas').isVisible(), Boolean(source));
          if (!await panel.locator('canvas').isVisible()) continue;
          assert((await panel.locator('h3').textContent()).includes(participants[seat.toUpperCase()]));
          assert.deepEqual(await panel.locator('.eeg-labels span').allTextContents(), source.channels ?? eegIndex.channels);
          await panel.scrollIntoViewIfNeeded();
          await page.waitForFunction(id => document.querySelector(id).dataset.cursorTime !== undefined,
            `#eeg-${seat} canvas`);
          assert(await panel.locator('canvas').evaluate(canvas => {
            const { width, height } = canvas;
            const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
            return pixels.some((value, i) => i % 4 === 0 && Math.abs(value - pixels[i + 1]) > 30);
          }), 'No colored EEG samples were drawn');
        }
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
        const positions = await timeline.evaluate((input, duration) => {
          const current = document.querySelector('#experiment [aria-current]');
          const progress = [];
          for (const value of [duration, duration / 2, 0]) {
            input.value = String(value);
            input.dispatchEvent(new Event('input'));
            progress.push(Math.round(parseFloat(current.style.getPropertyValue('--progress'))));
          }
          return progress;
        }, duration);
        assert.deepEqual(positions, [100, 50, 0]);
        if (take.views) {
          const cursors = await page.locator('.eeg-traces canvas:visible').evaluateAll(nodes =>
            nodes.map(canvas => Number(canvas.dataset.cursorTime)));
          assert.deepEqual(cursors, Array(take.views).fill(0));
        }
        await play.click();
        await page.waitForFunction(() => Number(document.querySelector('#movement-time').value) > 0);
        await pause.click();
        const fraction = await active.evaluate(box => parseFloat(box.style.getPropertyValue('--progress')) / 100);
        assert(fraction > 0 && Math.abs(fraction * duration - Number(await timeline.inputValue())) < .001);
        if (!tested && tasks.indexOf(take.key) < tasks.length - 1) {
          await timeline.evaluate(input => {
            input.value = String(Number(input.max) - .1);
            input.dispatchEvent(new Event('input'));
          });
          await play.click();
          await page.waitForFunction(next =>
            document.querySelector('#experiment [aria-current]').value === next &&
            document.querySelector('#stage').dataset.replay === 'ready',
          tasks[tasks.indexOf(take.key) + 1]);
          await pause.click();
          assert(Number(await timeline.inputValue()) < 5);
        }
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
    for (const selector of ['.views figure', '#scene, .pov-image']) {
      const bounds = await page.locator(selector).evaluateAll(nodes => nodes.map(node => {
        const { top, bottom } = node.getBoundingClientRect();
        return [top, bottom];
      }));
      assert.equal(bounds.length, 3);
      const [overview, left, right] = bounds;
      const row = width > 992 ? bounds : width > 512 ? [left, right] : [left];
      if (width <= 512) assert(left[1] <= right[0], 'The participant panels overlap');
      if (width <= 992) assert(overview[1] <= left[0], 'The overview overlaps the participant views');
      assert(row.every(([top, bottom]) => bottom > top &&
        Math.abs(top - left[0]) <= 1 && Math.abs(bottom - left[1]) <= 1),
        `${selector} misaligned at ${width} × ${height}: ${JSON.stringify(bounds)}`);
    }
    assert.equal(await page.locator('#replay-status').textContent(), visibleState);
  }
  await page.setViewportSize({ width: 640, height: 900 });
  const overrides = await page.addStyleTag({ content: 'html { font-size: 200% !important } .role, .pov-role, .phase span, .replay-picker label { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important }' });
  assert(await page.evaluate(() => [...document.querySelectorAll('.role, .pov-role, .phase, .phase span, .replay-picker label')].every(label =>
    label.clientWidth === 0 || label.scrollWidth <= label.clientWidth)));
  await overrides.evaluate(style => style.remove());
  await partial.focus();
  await page.keyboard.press('Tab');
  assert(await page.locator('#coverage-help a[href*="coverage=synchronized"]').evaluate(link => document.activeElement === link));
  await page.keyboard.press('Tab');
  assert(await track.locator('button:enabled').first().evaluate(button => document.activeElement === button));
  console.log(`Verified ${tested} replays, four viewport sizes and keyboard focus order.`);
} finally {
  await browser.close();
}
