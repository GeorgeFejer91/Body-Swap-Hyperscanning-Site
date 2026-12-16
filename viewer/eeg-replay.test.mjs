import assert from 'node:assert/strict';
import test from 'node:test';
import * as replay from './eeg-replay.mjs';

const eeg = {
  referenceSha256: 'camera-clip', condition: 'swap', videoDuration: 6,
  conditionStart: 1, conditionEnd: 1.02, scale: 50,
  traces: ['A', 'B'].map(wearer => ({ wearer, channel: 'Cz', times: [1, 1.01], values: [0, 1] })),
};
const take = { key: '005-006/1pp_leader', trial: '005-006/1pp_leader', condition: 'swap' };
const participants = { A: '006', B: '005' };
const channels = Array.from({ length: 24 }, (_, i) => i === 17 ? 'Cz' : 'E' + i);
const entry = { ...take, referenceSha256: 'camera-clip', participants, wearers: ['A', 'B'],
  conditionStart: 1, conditionEnd: 1.02, videoDuration: 6, basis: 'native_start_stop' };

test('places every channel on the condition clock and keeps wearer order and sample gaps', () => {
  const bytes = new Int8Array(2 * 24 * 3);
  bytes.set([4, -128, -8], 23 * 3);
  bytes.set([12, 0, 0], 24 * 3);
  const result = replay.decodeEegChannels(eeg, take, participants, entry, channels, bytes);
  assert.deepEqual(result.traces.map(t => t.wearer), ['A', 'B']);
  assert.deepEqual(result.traces[0].times, [1, 1.008, 1.016]);
  assert.deepEqual(result.traces[0].channels.map(c => c.name), channels);
  assert.deepEqual(result.traces[0].channels[23].values, [1, null, -2]);
  assert.equal(result.traces[1].channels[0].values[0], 3);
});

test('rejects a different attempt, seat, clock, condition, marker or incomplete channel set', () => {
  const bytes = new Int8Array(144);
  for (const change of [{ key: take.key + '/attempt-2' }, { participants: { A: '005', B: '006' } },
    { referenceSha256: 'wrong camera' }, { condition: 'control' }, { conditionEnd: 1.01 }]) {
    assert.throws(() => replay.decodeEegChannels(eeg, take, participants, { ...entry, ...change }, channels, bytes),
      /EEG/);
  }
  assert.throws(() => replay.decodeEegChannels(eeg, take, participants, entry, channels, bytes.slice(3)), /EEG/);
});

test('preserves the recorded reference label on just the wearer who has it', () => {
  const sources = { A: {}, B: { channels: ['ref', ...channels.slice(1)] } };
  const result = replay.decodeEegChannels(eeg, take, participants, { ...entry, sources }, channels, new Int8Array(144));
  assert.deepEqual(result.traces.map(t => t.channels[0].name), ['E0', 'ref']);
});

test('clips at the exact annotated end of an excerpt with only one available wearer', () => {
  const excerpt = { ...eeg, videoDuration: 1.016, conditionEnd: 5, traces: [
    { wearer: 'A', times: [], values: [] }, eeg.traces[1],
  ] };
  const markers = { ...entry, videoDuration: 1.01599999, conditionEnd: 5, wearers: ['B'] };
  const result = replay.decodeEegChannels(excerpt, take, participants, markers, channels, new Int8Array(48));
  assert.deepEqual(result.traces[0].times, []);
  assert.deepEqual(result.traces[1].times, [1, 1.008]);
});
