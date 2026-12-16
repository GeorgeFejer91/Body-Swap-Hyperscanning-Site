import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeMotion, mergeMotion, conditionEeg, conditionEcg } from './blender-replay.mjs';

const participants = { A: '006', B: '005' };
const trial = '005-006/control_leader';
const take = { key: trial, trial, condition: 'control', motion: { frames: 2, ticks: 1100 } };

function packed() {
  const header = Buffer.from(JSON.stringify({ version: 1, participants, trial, frames: 2, ticks: 1100,
    condition: 'control', seatPositionsM: { A: -.98, B: .98 } }));
  const raw = Buffer.alloc(4 + header.length + 4 + 2 * 28 * 8);
  raw.writeUInt32LE(header.length);
  header.copy(raw, 4);
  raw.writeUInt16LE(980, header.length + 4);
  raw.writeUInt16LE(120, header.length + 6);
  const body = raw.subarray(8 + header.length);
  for (let joint = 0; joint < 28; joint++) body[joint * 16 + 14] = 32; // 4096 w
  body[4 * 16 + 1] = 199; // -100 x on A's left wrist at picture 2
  body[4 * 16 + 13] = 1; // -1 w
  return raw;
}

test('motion keeps irregular onsets, terminal hold and anatomical wrist binding', () => {
  const raw = packed();
  const data = decodeMotion(raw, take, participants);
  assert.deepEqual([...data.times], [0, 980 / 30000]);
  assert.equal(data.displayEnd, 1100 / 30000);
  const wrist = name => data.tracks.find(track => track.name === name).values[4];
  assert(wrist('A_LeftWrist') < -.024);
  assert.equal(wrist('B_LeftWrist'), 0);
  assert.throws(() => decodeMotion(raw, take, { A: '005', B: '006' }));
  assert.throws(() => decodeMotion(raw, { ...take, key: trial + '/attempt-2' }, participants));
  assert.throws(() => decodeMotion(raw.subarray(1), take, participants));
  raw[raw.readUInt32LE() + 6] = 1;
  assert.throws(() => decodeMotion(raw, take, participants));
});

test('a condition replaces only its own preview and keeps interrupted attempts separate', () => {
  const attempt = { key: trial + '/attempt-2', trial };
  const pair = { participants, takes: [{ key: trial, trial, condition: 'control' }, attempt] };
  const result = mergeMotion({ pair }, { pair: { participants, takes: [take] } });
  assert.deepEqual(result.pair.takes.map(t => t.key), [trial, attempt.key]);
  assert.equal(result.pair.takes[0].motion.ticks, 1100);
  assert.equal(pair.takes[0].motion, undefined);
});

test('the EEG grid and ECG samples retain the camera offset through a clipped leading hold', () => {
  const channels = Array.from({ length: 24 }, (_, i) => i ? 'C' + i : 'Cz');
  const entry = { first: .003, count: 2, sources: { B: { participant: '005', channels } } };
  const raw = new Int8Array(48);
  raw.set([-128, 16]);
  const eeg = conditionEeg(entry, participants, .016, raw);
  assert.deepEqual(eeg.traces[0].times, []);
  assert.deepEqual(eeg.traces[1].times, [.003, .011]);
  assert.deepEqual(eeg.traces[1].channels[0].values, [null, 4]);
  assert.throws(() => conditionEeg(entry, { A: '005', B: '006' }, .016, raw));
  const ecg = { conditionStart: .25, conditionEnd: 1.25, traces: [{ times: [.26, .85] }] };
  const trace = conditionEcg(ecg, .25, 1);
  assert.deepEqual(trace.traces[0].times.map(t => Math.round(t * 1000)), [10, 600]);
  assert.equal(trace.videoDuration, 1);
  assert.throws(() => conditionEcg(ecg, .5, 1));
});
