import assert from 'node:assert/strict';
import test from 'node:test';
import { Group } from 'three';
import { decodeReplay, encodeReplay } from './replay-format.mjs';
import { applyRecordingFrame, captureRestPose, poseQualities, prepareRecording, recordingFrameAt } from './recording.mjs';

const times = [0, 1001 / 30000, .07123456789, .106];
const trackNames = ['Torso', 'Head', ...['Left', 'Right'].flatMap(side =>
  ['Shoulder', 'Elbow', 'Wrist', 'Hip', 'Knee', 'Ankle'].map(joint => side + joint)), 'BodyRoot'];
const tracks = ['A', 'B'].flatMap(avatar => trackNames.map(joint => {
  const position = joint === 'BodyRoot';
  return {
    name: `${avatar}_${joint}`,
    property: position ? 'position' : 'quaternion',
    quality: ['estimated', 'interpolated', 'unavailable', 'estimated'],
    values: position ? [[0, 0, 0], [.123456, -.000001, .04], null, [-.14322, .02, 0]]
      : [[0, 0, 0, 1], [.28, 0, 0, .96], null, [-.28, 0, 0, .96]],
  };
}));
const clip = {
  version: 1, title: 'Recorded movement', condition: 'swap', role: 'joint',
  start: .01, stop: .092, times, tracks,
  seatPositionsM: { A: -.98, B: .98 },
  curtainKeyframes: [[0, 0], [times[1], .75], [times.at(-1), 1]],
};

function model() {
  const root = new Group();
  for (const name of ['Participant_A', 'Participant_B', ...tracks.map(track => track.name)]) {
    const node = new Group();
    node.name = name;
    root.add(node);
  }
  return root;
}

test('binary replay round-trips the irregular source clock, joint samples and trial metadata', () => {
  const decoded = decodeReplay(encodeReplay(clip));
  assert.deepEqual([...decoded.times], times);
  assert.deepEqual(decoded.seatPositionsM, clip.seatPositionsM);
  assert.deepEqual(decoded.curtainKeyframes, clip.curtainKeyframes);
  assert.equal(decoded.start, clip.start);
  assert.equal(decoded.stop, clip.stop);
  for (const [index, { name, property, quality, values }] of decoded.tracks.entries()) {
    const width = property === 'position' ? 3 : 4;
    assert.deepEqual([name, property], [tracks[index].name, tracks[index].property]);
    assert.deepEqual(Array.from(quality, status => poseQualities[status]), tracks[index].quality);
    assert.deepEqual(Array.from(quality, (status, i) => status ?
      [...values.subarray(i * width, (i + 1) * width)] : null), tracks[index].values);
  }

  const packed = prepareRecording(decoded, model());
  const legacy = prepareRecording(clip, model());
  captureRestPose(packed);
  captureRestPose(legacy);
  assert.equal(recordingFrameAt(decoded.times, .033367), 1);
  assert.equal(recordingFrameAt(decoded.times, .06), 1);
  for (const time of [clip.start, ...times, clip.stop]) {
    assert.deepEqual(applyRecordingFrame(packed, time), applyRecordingFrame(legacy, time));
    for (const [index, { node, property }] of packed.bindings.entries()) {
      assert.deepEqual(node[property].toArray(), legacy.bindings[index].node[property].toArray());
    }
  }
  assert.equal(applyRecordingFrame(packed, times[2]).unavailable, 30);
});

test('binary replay rejects incomplete data and components outside the export precision', () => {
  const bytes = encodeReplay(clip);
  assert.throws(() => decodeReplay(bytes.subarray(0, -1)));
  const invalid = structuredClone(clip);
  invalid.tracks[0].values[0][0] = .0000001;
  assert.throws(() => encodeReplay(invalid), /precision/);
});
