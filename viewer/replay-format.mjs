import { poseQualities } from './recording.mjs';

const version = 2;
const units = 1_000_000;
const maxComponent = 1_000_000_000;

function invalidReplay() {
  return new Error('Invalid packed replay.');
}

// Little-endian header length, JSON metadata, Float64 source timestamps, then each
// joint's quality bytes and component columns. Each column stores signed deltas
// from the previous available sample as ZigZag variable-length integers.
export function encodeReplay(clip) {
  const { condition, role, start, stop, times, tracks, seatPositionsM, curtainKeyframes } = clip;
  const metadata = new TextEncoder().encode(JSON.stringify({
    version, condition, role, start, stop, frames: times.length, seatPositionsM, curtainKeyframes,
    tracks: tracks.map(({ name, property }) => ({ name, property })),
  }));
  const bytes = new Uint8Array(4 + metadata.length + 8 * times.length +
    times.length * tracks.length * 21);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, metadata.length, true);
  bytes.set(metadata, 4);
  let cursor = 4 + metadata.length;
  for (const time of times) {
    view.setFloat64(cursor, time, true);
    cursor += 8;
  }
  for (const { property, quality, values } of tracks) {
    for (const status of quality) bytes[cursor++] = poseQualities.indexOf(status);
    const width = property === 'position' ? 3 : 4;
    for (let axis = 0; axis < width; axis++) {
      let previous = 0;
      for (const value of values) {
        if (value === null) continue;
        const component = Math.round(value[axis] * units);
        if (component / units !== value[axis] || Math.abs(component) > maxComponent) {
          throw new Error('A replay component exceeds the packed format range or precision.');
        }
        const delta = component - previous;
        previous = component;
        let encoded = ((delta << 1) ^ (delta >> 31)) >>> 0;
        while (encoded >= 128) {
          bytes[cursor++] = (encoded & 127) | 128;
          encoded >>>= 7;
        }
        bytes[cursor++] = encoded;
      }
    }
  }
  return bytes.subarray(0, cursor);
}

export function decodeReplay(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4) throw invalidReplay();
  const headerEnd = 4 + view.getUint32(0, true);
  if (headerEnd > bytes.length) throw invalidReplay();
  const { frames, tracks, ...metadata } = JSON.parse(new TextDecoder().decode(bytes.subarray(4, headerEnd)));
  if (metadata.version !== version || !Number.isSafeInteger(frames) || frames < 2 ||
      !Array.isArray(tracks) || tracks.length !== 30 || frames * (8 + tracks.length) > bytes.length - headerEnd) {
    throw invalidReplay();
  }
  let cursor = headerEnd;
  const times = new Float64Array(frames);
  for (let i = 0; i < frames; i++) {
    times[i] = view.getFloat64(cursor, true);
    cursor += 8;
  }

  function readDelta() {
    let encoded = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = bytes[cursor++];
      if (byte === undefined || (shift === 28 && byte > 15)) throw invalidReplay();
      encoded |= (byte & 127) << shift;
      if (byte < 128) return (encoded >>> 1) ^ -(encoded & 1);
    }
    throw invalidReplay();
  }

  const packedTracks = tracks.map(({ name, property }) => {
    const width = property === 'position' ? 3 : 4;
    const quality = bytes.subarray(cursor, cursor + frames);
    cursor += frames;
    if (quality.length !== frames || quality.some(status => status >= poseQualities.length)) throw invalidReplay();
    const values = new Float64Array(frames * width);
    for (let axis = 0; axis < width; axis++) {
      let component = 0;
      for (let i = 0; i < frames; i++) {
        if (!quality[i]) continue;
        component += readDelta();
        if (Math.abs(component) > maxComponent) throw invalidReplay();
        values[i * width + axis] = component / units;
      }
    }
    return { name, property, quality: Uint8Array.from(quality), values };
  });
  if (cursor !== bytes.length) throw invalidReplay();
  return { ...metadata, title: 'Recorded movement', times, tracks: packedTracks };
}
