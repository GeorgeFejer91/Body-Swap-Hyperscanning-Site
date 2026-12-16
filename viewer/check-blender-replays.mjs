import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { prepareRecording, captureRestPose, restoreRestPose, applyRecordingFrame } from './recording.mjs';
import { decodeMotion, conditionEeg, conditionEcg, mergeMotion } from './blender-replay.mjs';
import { prepareEcg } from './ecg-replay.mjs';

const root = new URL('./assets/study/', process.argv[2] ?? new URL('../docs/', import.meta.url));
async function read(path) {
  const url = new URL(path, root);
  if (url.protocol === 'file:') return readFile(url);
  const response = await fetch(url);
  assert(response.ok, `Could not load ${url} (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}
async function index(name) {
  return JSON.parse(await read(name + '/index.json'));
}
async function bytes(folder, hash, extension = 'bin') {
  const raw = gunzipSync(await read(folder + '/' + hash + '.' + extension + '.gz'));
  assert.equal(createHash('sha256').update(raw).digest('hex'), hash);
  return raw;
}

const glb = await read('setup.glb');
const model = (await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '')).scene;
const archive = await index('replay-library');
const previews = await index('motion');
const cardiac = await index('ecg');
const dyads = mergeMotion(archive.dyads, previews.dyads);
let frames = 0, count = 0, eeg = 0, ecg = 0, withBoth = 0;
const combinations = new Set();
for (const [dyad, { participants, takes }] of Object.entries(dyads)) {
  assert.equal(dyad, participants.B + '-' + participants.A);
  assert.equal(new Set(takes.map(t => t.key)).size, takes.length);
  for (const take of takes) {
    const { motion, key } = take;
    if (!motion) continue;
    assert.equal(key.split('/')[0], dyad);
    combinations.add(key.split('/')[1]);
    const data = decodeMotion(await bytes('motion', motion.sha256), take, participants);
    const recording = prepareRecording(data, model);
    assert(data.displayEnd > recording.duration);
    frames += data.times.length;
    count++;
    for (const seat of ['A', 'B']) {
      const joints = recording.bindings.filter(b => b.node.name.startsWith(seat + '_') && !b.position);
      assert.equal(joints.length, 14);
      assert(joints.some(({ values }) => values.some((q, i) => Math.abs(q - values[i % 4]) > .001)),
        `Static avatar ${seat} in ${key}`);
    }
    captureRestPose(recording);
    for (const t of [0, data.displayEnd / 2, data.displayEnd]) {
      assert.equal(applyRecordingFrame(recording, t).estimated, 30);
    }
    restoreRestPose(recording);
    assert.equal(take.views, Object.keys(motion.eeg?.sources ?? {}).length);
    if (motion.eeg) {
      const raw = await bytes(motion.eeg.folder, motion.eeg.sha256);
      const panel = conditionEeg(motion.eeg, participants, data.displayEnd,
        new Int8Array(raw.buffer, raw.byteOffset, raw.length));
      for (const trace of panel.traces.filter(t => t.times.length)) {
        assert(trace.channels.some(c => c.values.some(Number.isFinite)));
        eeg++;
      }
    }
    if (motion.ecg || cardiac.replays[key]) {
      let mapped;
      if (motion.ecg) {
        const signal = JSON.parse(await bytes('motion/ecg', motion.ecg, 'json'));
        mapped = prepareEcg(signal, take, participants, undefined, data.displayEnd);
      } else {
        const clock = motion.clock;
        const signal = JSON.parse(await bytes('ecg', cardiac.replays[key], 'json'));
        assert.equal(clock.archiveSha256, signal.replaySha256);
        prepareEcg(signal, take.archive, participants, { sha256: clock.reference }, clock.duration);
        mapped = conditionEcg(signal, clock.offset, data.displayEnd);
      }
      for (const trace of mapped.traces) {
        assert(trace.times[0] >= -.0001 && trace.times.at(-1) <= data.displayEnd + .0001);
        ecg++;
      }
      if (motion.eeg) withBoth++;
    }
  }
}
assert.equal(combinations.size, 9);
console.log({ dyads: Object.keys(dyads).length, count, frames, eeg, ecg, withBoth });
