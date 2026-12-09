import { Quaternion, Vector3 } from 'three';

const rotationJoint = /^(A|B)_(Torso|Head|(Left|Right)(Shoulder|Elbow|Wrist|Hip|Knee|Ankle))$/;
const rootJoint = /^(A|B)_BodyRoot$/;
export const poseQualities = ['unavailable', 'estimated', 'interpolated'];
const conditions = new Set(['control', 'swap-open', 'swap']);
const roles = new Set(['a', 'b', 'joint', null]);
const videoTimePrecision = .000001;

export function isRecordingJoint(name) {
  return rootJoint.test(name) || rotationJoint.test(name);
}

export function prepareRecording(data, model) {
  const { times, tracks } = data ?? {};
  const packed = data?.version === 2;
  if ((data?.version !== 1 && !packed) || typeof data.title !== 'string' || !data.title.trim() ||
      !conditions.has(data.condition) || !roles.has(data.role) ||
      (data.reference && !/^[0-9a-f]{64}$/.test(data.reference.sha256)) ||
      !(packed ? times instanceof Float64Array : Array.isArray(times)) || times.length < 2 || times[0] !== 0 ||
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
    const width = position ? 3 : 4;
    if (!node || seen.has(name)) throw new Error('The recording contains an invalid or duplicate joint track.');
    seen.add(name);
    let components = values;
    let statuses = quality;
    if (packed) {
      if (!(values instanceof Float64Array) || values.length !== times.length * width ||
          !(quality instanceof Uint8Array) || quality.length !== times.length) {
        throw new Error('The recording contains an invalid packed joint track.');
      }
      for (let i = 0; i < times.length; i++) {
        if (quality[i] === 0 || position) continue;
        const offset = i * width;
        const norm = Math.hypot(values[offset], values[offset + 1], values[offset + 2], values[offset + 3]);
        if (!(Math.abs(norm - 1) < .001)) throw new Error('The recording contains an invalid joint rotation.');
      }
    } else {
      if (!Array.isArray(values) || !Array.isArray(quality) ||
          values.length !== times.length || quality.length !== times.length) {
        throw new Error('The recording contains an invalid joint track.');
      }
      components = new Float64Array(times.length * width);
      statuses = new Uint8Array(times.length);
      for (let i = 0; i < times.length; i++) {
        const value = values[i];
        const status = poseQualities.indexOf(quality[i]);
        if (status < 0 || (value === null ? status !== 0 :
            status === 0 || !Array.isArray(value) || value.length !== width ||
            !value.every(Number.isFinite) || (!position && Math.abs(Math.hypot(...value) - 1) >= .001))) {
          throw new Error('The recording contains an invalid joint sample.');
        }
        if (value !== null) components.set(value, i * width);
        statuses[i] = status;
      }
    }
    return { node, property, position, width, values: components, quality: statuses,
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

// Keep the full release clock and its other data while applying a matching motion excerpt.
export function overlayRecording(recording, correction, firstFrame) {
  const start = recording.times[firstFrame];
  if (recording.condition !== correction.condition || recording.role !== correction.role ||
      !Number.isInteger(firstFrame) || firstFrame < 0 ||
      firstFrame + correction.times.length > recording.times.length ||
      !correction.times.every((time, i) => Math.abs(recording.times[firstFrame + i] - start - time) <= videoTimePrecision)) {
    throw new Error('The reviewed motion does not match the released frame clock.');
  }

  // Both recordings were validated against the same rig before this copy.
  const bindings = new Map(recording.bindings.map(track => [track.node.name, track]));
  for (const track of correction.bindings) {
    const target = bindings.get(track.node.name);
    target.values.set(track.values, firstFrame * target.width);
    target.quality.set(track.quality, firstFrame);
  }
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

export function recordingFrameAt(times, time) {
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
  return lo;
}

export function applyRecordingFrame(recording, time, lo = recordingFrameAt(recording.times, time)) {
  const { times, bindings } = recording;
  const next = Math.min(lo + 1, times.length - 1);
  const onSample = Math.abs(time - times[lo]) <= videoTimePrecision;
  const fraction = next === lo || onSample ? 0 : Math.max(0, (time - times[lo]) / (times[next] - times[lo]));
  const counts = { estimated: 0, interpolated: 0, unavailable: 0 };
  for (const { node, property, position, width, rest, values, quality, second } of bindings) {
    const change = node[property];
    if (!quality[lo] || (fraction && times[next] - times[lo] > .20)) {
      change.copy(rest);
      counts.unavailable++;
      continue;
    }
    change.fromArray(values, lo * width);
    // A missing next sample takes effect at its own timestamp.
    const blend = fraction > 0 && quality[next] > 0;
    if (blend) {
      second.fromArray(values, next * width);
      if (position) change.lerp(second, fraction);
      else change.slerp(second, fraction);
    }
    const status = blend && quality[next] === 2 ? 2 : quality[lo];
    counts[poseQualities[status]]++;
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
