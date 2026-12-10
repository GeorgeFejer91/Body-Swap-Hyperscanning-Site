import { readFile, readdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { Vector3 } from 'three';
import { makeStudy } from './model.mjs';
import { applyRecordingFrame, captureRestPose, prepareRecording, restoreRestPose } from './recording.mjs';
import { decodeReplay } from './replay-format.mjs';
import { applyReviewedMotion, reviewedMotionFor } from './reviewed-motion.mjs';

const studyAssets = new URL('../docs/assets/study/', import.meta.url);
const replayDirectory = new URL('replays/', studyAssets);
const catalogueMode = process.argv[2] === '--catalogue';

// The points approximate visible landmarks in the exported rig.
const landmarks = [
  ['Torso', [0, .42, 0]],
  ['Head', [0, 0, .15]],
  ['LeftWrist', [0, -.13, 0]],
  ['RightWrist', [0, -.13, 0]],
  ['LeftAnkle', [0, -.08, .13]],
  ['RightAnkle', [0, -.08, .13]],
];
if (catalogueMode) {
  landmarks.push(['BodyRoot', [0, .525, -.018]]);
  for (const side of ['Left', 'Right']) {
    for (const joint of ['Shoulder', 'Elbow', 'Hip', 'Knee']) landmarks.push([side + joint, [0, 0, 0]]);
  }
}

const model = makeStudy().world;
const probes = ['A', 'B'].flatMap(seat => landmarks.map(([joint, offset]) => {
  const name = seat + '_' + joint;
  return { name, node: model.getObjectByName(name), offset, points: [new Vector3(), new Vector3(), new Vector3()] };
}));
const candidateDeviationM = .04;

function inspectRecording(recording) {
  const { times, start, stop } = recording;
  const reversals = [];
  const predicted = new Vector3();
  let examinedTriplets = 0;
  let framesWithMissingPoses = 0;
  let maxFrameGap = 0;
  for (const [frame, time] of times.entries()) {
    const pose = applyRecordingFrame(recording, time, frame);
    if (time >= start && time <= stop) {
      framesWithMissingPoses += Number(pose.unavailable > 0);
      if (frame) maxFrameGap = Math.max(maxFrameGap, time - times[frame - 1]);
    }
    const center = frame - 1;
    const centerTime = times[center];
    const inspect = center >= 1 && centerTime >= start && centerTime <= stop && time - times[center - 1] <= .20;
    const fraction = inspect ? (centerTime - times[center - 1]) / (time - times[center - 1]) : 0;
    examinedTriplets += Number(inspect);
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
  reversals.sort((a, b) => b.deviation - a.deviation);
  const witnesses = [];
  for (const reversal of reversals) {
    if (witnesses.some(witness => Math.abs(reversal.time - witness.time) < .20)) continue;
    witnesses.push(reversal);
    if (witnesses.length === 5) break;
  }
  return {
    frames: times.length, examinedTriplets, maxFrameGap, framesWithMissingPoses,
    reversals: reversals.length,
    reversalsOver25cm: reversals.reduce((count, sample) => count + Number(sample.deviation >= .25), 0),
    witnesses,
  };
}

function inspectWithRestPose(recording) {
  captureRestPose(recording);
  try {
    return inspectRecording(recording);
  } finally {
    restoreRestPose(recording);
  }
}

if (catalogueMode) {
  const { dyads } = JSON.parse(await readFile(new URL('replay-library/index.json', studyAssets), 'utf8'));
  const takes = [];
  for (const { takes: entries, participants } of Object.values(dyads)) {
    for (const take of entries) {
      const data = JSON.parse(gunzipSync(await readFile(new URL(take.path, studyAssets))));
      if (data.title !== take.trial || data.condition !== take.condition ||
          data.participants?.A !== participants.A || data.participants?.B !== participants.B) {
        throw new Error(`Trial labels do not match ${take.key}.`);
      }
      const recording = prepareRecording(data, model);
      recording.start = 0;
      recording.stop = recording.duration;
      const review = reviewedMotionFor(take.key, recording);
      if (review) {
        const bytes = gunzipSync(await readFile(new URL(review.path, studyAssets)));
        applyReviewedMotion(review, recording, model, bytes);
      }
      takes.push({
        key: take.key, condition: take.condition, role: take.assignedRole,
        referenceSha256: data.reference?.sha256, appliedReview: review?.path ?? null,
        ...inspectWithRestPose(recording),
      });
    }
  }
  console.log(JSON.stringify({ candidateDeviationM, takes }, null, 2));
} else {
  const files = (await readdir(replayDirectory)).filter(file => file.endsWith('.bin.gz')).sort();
  for (const file of files) {
    const key = file.slice(0, -7);
    const bytes = await readFile(new URL(file, replayDirectory));
    const recording = prepareRecording(decodeReplay(gunzipSync(bytes)), model);
    const { reversals, witnesses } = inspectWithRestPose(recording);
    console.log(`${key} · ${reversals} candidate reversals`);
    for (const { time, name, deviation } of witnesses) {
      console.log(`  ${time.toFixed(3)} s · ${name} · ${(100 * deviation).toFixed(1)} cm`);
    }
  }
}
