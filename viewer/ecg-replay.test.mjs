import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareEcg } from './ecg-replay.mjs';

const digest = '2'.repeat(64);
const take = { key: '077-078/1pp_leader/attempt-2', trial: '077-078/1pp_leader',
  condition: 'swap', path: `test.json.gz?v=${digest.slice(0, 12)}` };
const participants = { A: '078', B: '077' };
const reference = { sha256: '3'.repeat(64) };
const duration = 6;
const trace = { participant: '078', side: 'A', kind: 'group_range', inferredWearer: false, scale: 12,
  times: [.051, 1.123, 1.546], values: [9, 8, 1], lows: [-6, -7, -4] };
const data = { version: 1, replayId: take.key, trial: take.trial, condition: take.condition,
  replaySha256: digest, referenceSha256: reference.sha256, videoDuration: duration,
  conditionStart: -.1, conditionEnd: 1.546, conditionBasis: 'native_start_stop', traces: [trace] };
const prepare = (value) => prepareEcg(value, take, participants, reference, duration);

test('preserves exact group times, range bounds and wearable side', () => {
  assert.deepEqual(prepare(data), data);
});

test('rejects a wrong attempt, condition, clip digest, camera or duration', () => {
  for (const fields of [{ replayId: take.trial }, { condition: 'control' },
    { replaySha256: reference.sha256 }, { referenceSha256: digest }, { videoDuration: 7 }]) {
    assert.throws(() => prepare({ ...data, ...fields }), /replay clock/);
  }
});

test('rejects swapped wearers, unordered times, samples outside the condition and invalid ranges', () => {
  for (const fields of [{ participant: '077' }, { times: [.051, .051, 1.546] },
    { times: [.051, 1.123, 1.55] }, { lows: [-6, 9, -4] }]) {
    assert.throws(() => prepare({ ...data, traces: [{ ...trace, ...fields }] }), /wearer assignment/);
  }
});
