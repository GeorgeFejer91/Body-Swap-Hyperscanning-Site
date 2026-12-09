import { Quaternion, Vector3 } from 'three';

const rotationJoint = /^(A|B)_(Torso|Head|(Left|Right)(Shoulder|Elbow|Wrist|Hip|Knee|Ankle))$/;
const rootJoint = /^(A|B)_BodyRoot$/;
const qualities = new Set(['estimated', 'interpolated', 'unavailable']);
const conditions = new Set(['control', 'swap-open', 'swap']);
const roles = new Set(['a', 'b', 'joint', null]);
const videoTimePrecision = .000001;

export function prepareRecording(data, model) {
  const { times, tracks } = data ?? {};
  if (data?.version !== 1 || typeof data.title !== 'string' || !data.title.trim() ||
      !conditions.has(data.condition) || !roles.has(data.role) ||
      (data.reference && !/^[0-9a-f]{64}$/.test(data.reference.sha256)) ||
      !Array.isArray(times) || times.length < 2 || times[0] !== 0 ||
      !times.every((t, i) => Number.isFinite(t) && (!i || t > times[i - 1])) ||
      !Array.isArray(tracks) || tracks.length !== 30) {
    throw new Error('The recording lacks a valid condition, role, clock, or two-avatar rig.');
  }
  const { curtainKeyframes } = data;
  if (curtainKeyframes !== undefined) {
    const sourceTimes = new Set(times);
    if (!Array.isArray(curtainKeyframes) || curtainKeyframes.length < 2 || curtainKeyframes[0]?.[0] !== 0 ||
        !curtainKeyframes.every((row, i) => Array.isArray(row) && row.length === 2 &&
          sourceTimes.has(row[0]) && (!i || row[0] > curtainKeyframes[i - 1][0]) &&
          Number.isFinite(row[1]) && row[1] >= 0 && row[1] <= 1)) {
      throw new Error("Curtain positions must use the recording's frame times and a deployment fraction between zero and one.");
    }
  }
  const seen = new Set();
  const bindings = tracks.map(({ name, property, values, quality }) => {
    const position = property === 'position';
    const isAllowed = position ? rootJoint.test(name) : property === 'quaternion' && rotationJoint.test(name);
    const node = isAllowed && model.getObjectByName(name);
    if (!node || seen.has(name) || !Array.isArray(values) || !Array.isArray(quality) ||
        values.length !== times.length || quality.length !== times.length || !values.every((value, i) =>
          qualities.has(quality[i]) && (value === null ? quality[i] === 'unavailable' :
          quality[i] !== 'unavailable' && Array.isArray(value) && value.length === (position ? 3 : 4) &&
          value.every(Number.isFinite) && (position || Math.abs(Math.hypot(...value) - 1) < .001)))) {
      throw new Error('The recording contains an invalid or duplicate joint track.');
    }
    seen.add(name);
    return { node, property, position, values, quality, first: position ? new Vector3() : new Quaternion(),
      second: position ? new Vector3() : new Quaternion() };
  });
  const { seatPositionsM } = data;
  const seats = seatPositionsM === undefined ? [] : ['A', 'B'].map(label => {
    const node = model.getObjectByName(`Participant_${label}`);
    const x = seatPositionsM?.[label];
    if (!node || !Number.isFinite(x) || Math.abs(x) < .4 || Math.abs(x) > 1.5 || Math.sign(x) !== (label === 'A' ? -1 : 1)) {
      throw new Error('The recording contains an invalid seat position.');
    }
    return { node, x };
  });
  return { ...data, duration: times.at(-1), bindings, seats };
}

export function captureRestPose(recording) {
  for (const seat of recording.seats) {
    seat.rest = seat.node.position.x;
    seat.node.position.x = seat.x;
  }
  for (const binding of recording.bindings) binding.rest = binding.node[binding.property].clone();
}

export function restoreRestPose(recording) {
  for (const binding of recording.bindings) binding.node[binding.property].copy(binding.rest);
  for (const seat of recording.seats) seat.node.position.x = seat.rest;
}

export function applyRecordingFrame(recording, time) {
  const { times, bindings } = recording;
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (times[mid] <= time) lo = mid;
    else hi = mid - 1;
  }
  // Browser video timestamps are reported to microsecond precision, even for a fractional source time base.
  const following = times[lo + 1];
  if (following !== undefined && following - time <= videoTimePrecision && following - time < time - times[lo]) lo++;
  const next = Math.min(lo + 1, times.length - 1);
  const onSample = Math.abs(time - times[lo]) <= videoTimePrecision;
  const fraction = next === lo || onSample ? 0 : Math.max(0, (time - times[lo]) / (times[next] - times[lo]));
  const counts = { estimated: 0, interpolated: 0, unavailable: 0 };
  for (const { node, property, position, rest, values, quality, first, second } of bindings) {
    const a = values[lo];
    const b = values[next];
    const change = node[property];
    if (!a || (fraction && (!b || times[next] - times[lo] > .20))) {
      change.copy(rest);
      counts.unavailable++;
      continue;
    }
    change.copy(first.fromArray(a));
    if (fraction) {
      second.fromArray(b);
      if (position) change.lerp(second, fraction);
      else change.slerp(second, fraction);
    }
    const status = fraction && quality[next] === 'interpolated' ? 'interpolated' : quality[lo];
    counts[status]++;
  }
  return counts;
}

export function describeRoles(role) {
  if (role === 'joint') return ['Joint action', 'Joint action'];
  if (role === 'a') return ['Leader', 'Follower'];
  if (role === 'b') return ['Follower', 'Leader'];
  return ['Role unresolved', 'Role unresolved'];
}

export function curtainDeploymentAt(keyframes, time) {
  const next = keyframes.findIndex(([timestamp]) => timestamp > time);
  if (next === -1) return keyframes.at(-1)[1];
  if (next === 0) return keyframes[0][1];
  const [startTime, start] = keyframes[next - 1];
  const [endTime, end] = keyframes[next];
  return start + (end - start) * (time - startTime) / (endTime - startTime);
}
