import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { encodeReplay } from './replay-format.mjs';
import { makeStudy } from './model.mjs';
import { curtainDeploymentAt, describeRoles, prepareRecording } from './recording.mjs';

const [manifestPath] = process.argv.slice(2);
if (!manifestPath) throw new Error('Provide the private manifest of nine approved replay exports.');

async function readJson(path, compressed = false) {
  const bytes = await readFile(path);
  return JSON.parse(compressed ? gunzipSync(bytes) : bytes);
}

const manifest = await readJson(manifestPath);
const expected = new Set(['control', 'swap-open', 'swap'].flatMap(condition =>
  ['a', 'b', 'joint'].map(role => `${condition}-${role}`)));
const model = makeStudy().world;
const clips = new Map();

for (const { condition, role, motion, report } of manifest) {
  const key = `${condition}-${role}`;
  if (!expected.delete(key)) throw new Error('Invalid or duplicate replay selection.');
  const source = await readJson(motion, true);
  const review = await readJson(report);
  const { conditionStart, conditionEnd } = review;
  const [roleA, roleB] = describeRoles(role);
  if (!review.referenceMatched || !review.playbackVerified || !review.conditionWithinVideo ||
      review.condition !== condition || review.displayedRoles?.join('/') !== `${roleA}/${roleB}` ||
      source.condition !== condition || source.role !== role || source.times.length !== review.frames ||
      !(conditionStart >= 0 && conditionStart < conditionEnd && conditionEnd <= source.times.at(-1))) {
    throw new Error(`The checked source clock or participant roles did not match ${key}.`);
  }

  // Retain the adjacent source samples so the exact trial boundaries can be interpolated.
  const first = Math.max(0, source.times.findIndex(time => time >= conditionStart) - 1);
  const last = source.times.findIndex(time => time >= conditionEnd);
  const offset = source.times[first];
  const clip = {
    version: 1,
    title: 'Recorded movement',
    condition,
    role,
    start: conditionStart - offset,
    stop: conditionEnd - offset,
    times: source.times.slice(first, last + 1).map(time => time - offset),
    tracks: source.tracks.map(({ name, property, quality, values }) => ({
      name, property,
      quality: quality.slice(first, last + 1),
      values: values.slice(first, last + 1).map(value =>
        value?.map(component => Math.round(component * 1e6) / 1e6) ?? null),
    })),
  };

  if (source.seatPositionsM) {
    const { A, B } = source.seatPositionsM;
    clip.seatPositionsM = { A, B };
  }
  if (source.curtainKeyframes) {
    const clock = source.curtainKeyframes;
    const end = source.times[last];
    clip.curtainKeyframes = [
      [0, curtainDeploymentAt(clock, offset)],
      ...clock.filter(([time]) => time > offset && time < end).map(([time, value]) => [time - offset, value]),
      [end - offset, curtainDeploymentAt(clock, end)],
    ];
  }
  prepareRecording(clip, model);
  clips.set(key, gzipSync(encodeReplay(clip), { level: 9 }));
  console.log(`${key} ${(clip.stop - clip.start).toFixed(2)} seconds, ${clip.times.length} source frames`);
}

if (expected.size) throw new Error('The approved replay selection does not cover all nine combinations.');
const assets = new URL('../docs/assets/study/replays/', import.meta.url);
await mkdir(assets, { recursive: true });
await Promise.all([...clips].map(([key, bytes]) =>
  writeFile(new URL(`${key}.bin.gz`, assets), bytes)));
