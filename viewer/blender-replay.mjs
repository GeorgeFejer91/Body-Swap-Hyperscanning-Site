const sides = ['A', 'B'];
const joints = ['Torso', 'Head', ...['Left', 'Right'].flatMap(side =>
  ['Shoulder', 'Elbow', 'Wrist', 'Hip', 'Knee', 'Ankle'].map(name => side + name))];
const ticksPerSecond = 30000;

export function mergeMotion(archive, previews) {
  const result = { ...archive };
  for (const [dyad, entry] of Object.entries(previews)) {
    const previous = archive[dyad];
    if (previous && sides.some(s => previous.participants[s] !== entry.participants[s])) {
      throw new Error('Motion participant mismatch.');
    }
    const takes = new Map(previous?.takes.map(t => [t.key, t]));
    for (const take of entry.takes) {
      const old = takes.get(take.key);
      if (old && (old.condition !== take.condition || old.trial !== take.trial)) {
        throw new Error('Motion condition mismatch.');
      }
      takes.set(take.key, { ...take, archive: old });
    }
    result[dyad] = { ...entry, ...previous, takes: [...takes.values()] };
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

export async function readPreview(folder, digest, signal) {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error('Invalid preview identifier.');
  const response = await fetch(new URL('./' + folder + '/' + digest + '.bin.gz', import.meta.url), { signal });
  if (!response.ok || !response.body) throw new Error('Preview unavailable.');
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== digest) {
    throw new Error('Preview checksum mismatch.');
  }
  return new Uint8Array(bytes);
}

// Each column holds one byte plane of the signed changes in a local quaternion.
export function decodeMotion(bytes, take, participants) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = view.getUint32(0, true) + 4;
  const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(4, end)));
  const { frames, ticks, trial, condition, seatPositionsM } = meta;
  if (meta.version !== 1 || trial !== take.key || trial !== take.trial || condition !== take.condition ||
      sides.some(s => meta.participants[s] !== participants[s]) ||
      !Number.isSafeInteger(frames) || frames < 2 || frames !== take.motion.frames || ticks !== take.motion.ticks ||
      end + frames * (2 + 2 * joints.length * 8) !== bytes.length) {
    throw new Error('Motion identity or length mismatch.');
  }
  const times = new Float64Array(frames);
  let total = 0;
  for (let i = 0; i < frames; i++) {
    times[i] = total / ticksPerSecond;
    const hold = view.getUint16(end + 2 * i, true);
    if (!hold) throw new Error('Empty picture hold.');
    total += hold;
  }
  if (total !== ticks) throw new Error('Motion clock mismatch.');
  let cursor = end + frames * 2;
  const tracks = [];
  const quality = new Uint8Array(frames).fill(1);
  for (const side of sides) {
    tracks.push({ name: side + '_BodyRoot', property: 'position', values: new Float64Array(frames * 3), quality });
    for (const joint of joints) {
      const values = new Float64Array(frames * 4);
      for (let axis = 0; axis < 4; axis++, cursor += 2 * frames) {
        let value = 0;
        for (let i = 0; i < frames; i++) {
          const delta = bytes[cursor + i] | (bytes[cursor + frames + i] << 8);
          value += (delta >>> 1) ^ -(delta & 1);
          values[i * 4 + axis] = value / 4096;
        }
      }
      for (let k = 0; k < values.length; k += 4) {
        const norm = Math.hypot(values[k], values[k+1], values[k+2], values[k+3]);
        if (Math.abs(norm - 1) > .00025) throw new Error('Invalid Blender rotation.');
        for (let j = k; j < k + 4; j++) values[j] /= norm;
      }
      tracks.push({ name: side + '_' + joint, property: 'quaternion', values, quality });
    }
  }
  return { version: 2, title: trial, condition, role: take.assignedRole, participants, seatPositionsM,
    times, tracks, displayEnd: total / ticksPerSecond };
}

export function conditionEeg(entry, participants, duration, bytes) {
  const { count, first, sources } = entry;
  const size = Object.keys(sources).length;
  if (!Number.isSafeInteger(count) || count < 2 || !Number.isFinite(first) || first < -.00005 ||
      first > .00805 || Math.abs(duration - first - (count - 1) / 125) > .00805 ||
      !size || bytes.length !== 24 * size * count) throw new Error('Invalid condition EEG clock.');
  const times = Array.from({ length: count }, (_, i) => first + i / 125);
  let offset = 0;
  const traces = sides.map(wearer => {
    const src = sources[wearer];
    if (!src) return { wearer, times: [] };
    if (src.participant !== participants[wearer] || src.channels.length !== 24 ||
        new Set(src.channels).size !== 24 || !src.channels.includes('Cz') ||
        !src.channels.every(name => /^[A-Za-z0-9]{1,6}$/.test(name))) throw new Error('Invalid EEG wearer or channels.');
    const channels = src.channels.map(name => {
      const values = Array.from(bytes.subarray(offset, offset + count), x => x === -128 ? null : x / 4);
      offset += count;
      return { name, values };
    });
    return { wearer, times, channels, flatCz: src.flatCz };
  });
  if (offset !== bytes.length) throw new Error('Unmatched EEG data.');
  return { traces, videoDuration: duration, conditionStart: 0, conditionEnd: duration, scale: 25,
    alignment: 'estimated', basis: 'native_start_stop', filter: '1–40 Hz' };
}

// ECG previews use the original replay's local zero, which can fall inside the condition.
export function conditionEcg(data, offset, duration) {
  if (!Number.isFinite(offset) || Math.abs(data.conditionStart - offset) > .00005 ||
      Math.abs(data.conditionEnd - offset - duration) > .00005) throw new Error('ECG condition mismatch.');
  return { ...data, videoDuration: duration, conditionStart: 0, conditionEnd: duration,
    traces: data.traces.map(trace => ({ ...trace, times: trace.times.map(time => time - offset) })) };
}
