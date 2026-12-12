import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Quaternion, Vector3 } from 'three';
import { encodeReplay } from './replay-format.mjs';
import { verifyAvatarMappings } from './avatar-mapping.mjs';
import { makeStudy } from './model.mjs';
import { curtainDeploymentAt, describeRoles, prepareRecording } from './recording.mjs';
import poseRepairs from './reviewed-pose-repairs.json' with { type: 'json' };

const [manifestPath] = process.argv.slice(2);
if (!manifestPath) throw new Error('Provide the private manifest of nine approved replay exports.');

async function readJson(path) {
  return JSON.parse(await readFile(path));
}

function repairReviewedPoses(source, repair, key, first, last) {
  const { replay, seats = {}, joints = [] } = repair;
  const { times, tracks } = source;
  const invalidRepair = () => new Error(`The reviewed pose repair does not match ${key}.`);
  if (replay !== key) throw invalidRepair();

  const groups = Object.entries(seats).map(([seat, spans]) => {
    if (seat !== 'A' && seat !== 'B') throw invalidRepair();
    return { names: tracks.filter(({ name }) => name.startsWith(seat + '_')).map(({ name }) => name), spans };
  });
  const claimed = new Set();
  for (const { names, spans } of [...groups, ...joints]) {
    const groupTracks = names.map(name => {
      const track = tracks.find(track => track.name === name);
      if (!track || claimed.has(name)) throw invalidRepair();
      claimed.add(name);
      return track;
    });
    let previousEnd = first - 1;
    for (const [from, to] of spans) {
      const before = from - 1;
      const after = to + 1;
      const duration = times[after] - times[before];
      if (!Number.isInteger(from) || !Number.isInteger(to) || from > to ||
          from <= previousEnd + 1 || after > last || !(duration > 0 && duration <= .55)) throw invalidRepair();
      previousEnd = to;
      for (const { property, quality, values } of groupTracks) {
        if (!values[before] || !values[after]) continue;
        const Transform = property === 'position' ? Vector3 : Quaternion;
        const left = new Transform().fromArray(values[before]);
        const right = new Transform().fromArray(values[after]);
        for (let frame = from; frame <= to; frame++) {
          if (!values[frame]) continue;
          const fraction = (times[frame] - times[before]) / duration;
          const pose = left.clone();
          values[frame] = (property === 'position' ? pose.lerp(right, fraction) : pose.slerp(right, fraction)).toArray();
          quality[frame] = 'interpolated';
        }
      }
    }
  }
}

const manifest = await readJson(manifestPath);
const expected = new Set(['control', 'swap-open', 'swap'].flatMap(condition =>
  ['a', 'b', 'joint'].map(role => `${condition}-${role}`)));
const model = makeStudy().world;
verifyAvatarMappings(model);
const clips = new Map();

for (const { condition, role, motion, report, includeSourceContext = false } of manifest) {
  const key = `${condition}-${role}`;
  if (!expected.delete(key) || typeof includeSourceContext !== 'boolean') {
    throw new Error('Invalid or duplicate replay selection.');
  }
  const bytes = await readFile(motion);
  const source = JSON.parse(gunzipSync(bytes));
  const motionSha256 = createHash('sha256').update(bytes).digest('hex');
  const review = await readJson(report);
  if (review.motionSha256 !== undefined && review.motionSha256 !== motionSha256) {
    throw new Error(`The checked motion export does not match ${key}.`);
  }
  const { conditionStart, conditionEnd } = review;
  const [roleA, roleB] = describeRoles(role);
  if (!review.referenceMatched || !review.playbackVerified || !review.conditionWithinVideo ||
      review.condition !== condition || review.displayedRoles?.join('/') !== `${roleA}/${roleB}` ||
      source.condition !== condition || source.role !== role || source.times.length !== review.frames ||
      !(conditionStart >= 0 && conditionStart < conditionEnd && conditionEnd <= source.times.at(-1))) {
    throw new Error(`The checked source clock or participant roles did not match ${key}.`);
  }

  // Keep the full clock when a catalogue repair spans the video lead-in or
  // outro. The representative player still uses the checked trial boundaries.
  const first = includeSourceContext ? 0 : Math.max(0, source.times.findIndex(time => time >= conditionStart) - 1);
  const last = includeSourceContext ? source.times.length - 1 : source.times.findIndex(time => time >= conditionEnd);
  // The comparison footage confirmed these brief pose failures. Bind
  // the repairs to the reviewed export so a replacement take never inherits them.
  const repair = poseRepairs[motionSha256];
  if (repair) repairReviewedPoses(source, repair, key, first, last);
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
