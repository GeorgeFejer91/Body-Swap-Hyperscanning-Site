import { readFile, readdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { Vector3 } from 'three';
import { makeStudy } from './model.mjs';
import { applyRecordingFrame, captureRestPose, prepareRecording, restoreRestPose } from './recording.mjs';
import { decodeReplay } from './replay-format.mjs';

const replayDirectory = new URL('../docs/assets/study/replays/', import.meta.url);
// The points approximate visible landmarks in the exported rig.
const landmarks = [
  ['Torso', [0, .42, 0]],
  ['Head', [0, 0, .15]],
  ['LeftWrist', [0, -.13, 0]],
  ['RightWrist', [0, -.13, 0]],
  ['LeftAnkle', [0, -.08, .13]],
  ['RightAnkle', [0, -.08, .13]],
];
const model = makeStudy().world;
const probes = ['A', 'B'].flatMap(seat => landmarks.map(([joint, offset]) => {
  const name = seat + '_' + joint;
  return { name, node: model.getObjectByName(name), offset, points: [new Vector3(), new Vector3(), new Vector3()] };
}));
const candidateDeviationM = .04;

function findReversals(recording) {
  const { times, start, stop } = recording;
  const reversals = [];
  const predicted = new Vector3();
  for (const [frame, time] of times.entries()) {
    applyRecordingFrame(recording, time, frame);
    const center = frame - 1;
    const centerTime = times[center];
    const inspect = center >= 1 && centerTime >= start && centerTime <= stop && time - times[center - 1] <= .20;
    const fraction = inspect ? (centerTime - times[center - 1]) / (time - times[center - 1]) : 0;
    for (const { name, node, offset, points } of probes) {
      node.updateWorldMatrix(true, false);
      const point = points[frame % 3].fromArray(offset).applyMatrix4(node.matrixWorld);
      if (!inspect) continue;
      const before = points[(frame - 2) % 3];
      const current = points[center % 3];
      predicted.copy(before).lerp(point, fraction);
      const deviation = current.distanceTo(predicted);
      // Flag an excursion whose endpoints agree. Footage review determines
      // whether this was a reconstruction artifact or a real movement.
      if (deviation >= candidateDeviationM && before.distanceTo(point) <= deviation / 2) {
        reversals.push({ time: centerTime - start, name, deviation });
      }
    }
  }
  return reversals.sort((a, b) => b.deviation - a.deviation);
}

const files = (await readdir(replayDirectory)).filter(file => file.endsWith('.bin.gz')).sort();
for (const file of files) {
  const key = file.slice(0, -7);
  const bytes = await readFile(new URL(file, replayDirectory));
  const recording = prepareRecording(decodeReplay(gunzipSync(bytes)), model);
  captureRestPose(recording);
  const reversals = findReversals(recording);
  restoreRestPose(recording);
  console.log(`${key} · ${reversals.length} candidate reversals`);
  const witnesses = [];
  for (const reversal of reversals) {
    if (witnesses.some(time => Math.abs(time - reversal.time) < .20)) continue;
    witnesses.push(reversal.time);
    console.log(`  ${reversal.time.toFixed(3)} s · ${reversal.name} · ${(100 * reversal.deviation).toFixed(1)} cm`);
    if (witnesses.length === 5) break;
  }
}
