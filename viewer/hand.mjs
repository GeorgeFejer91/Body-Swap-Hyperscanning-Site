import * as T from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Resting hand in wrist-local millimetres. Each path gives centres and radii
// from the proximal end to the distal end. Negative z is the palm side.
const pads = [
  { depth: .72, path: [[0, -1, 0, 26], [-1, -24, 0, 27], [0, -46, 0, 27]] },
  { depth: .41, path: [[0, -46, 1, 34], [0, -61, 2, 37]] },
  { depth: .69, path: [[-13, -22, -5, 15], [-21, -47, -8, 17], [-22, -59, -6, 12]] },
  { depth: .70, path: [[17, -31, -3, 10], [24, -57, -6, 12], [25, -69, -3, 10]] },
];
const digits = [
  // The thumb opposes the palm. The four knuckles form a shallow arc.
  [[-21,-34,-6,15], [-35,-47,-10,12], [-46,-62,-17,10], [-52,-77,-23,8.5], [-51,-87,-29,7.3]],
  [[-24,-71, 2,11], [-28,-86, 7,9.3], [-32,-113, 7,8.3], [-34,-135, 0,7.5], [-33,-149, -8,6.6]],
  [[ -8,-75, 4,11], [ -9,-89, 9,9.6], [-10,-121, 8,8.5], [-10,-144,-1,7.6], [ -9,-158,-11,6.7]],
  [[ 10,-74, 3,10], [ 11,-87, 7,9.0], [ 13,-116, 6,8.0], [ 15,-137,-4,7.1], [ 15,-148,-16,6.3]],
  [[ 25,-65, 0, 9], [ 29,-77, 4,8.2], [ 34,-100, 1,6.9], [ 37,-117,-8,6.2], [ 37,-125,-19,5.6]],
];

// The anatomical centers in the same 21-point ordering as a hand landmarker.
// The extra center in each surface path shapes the knuckle transition.
export function handRestLandmarks(side) {
  return [[0, 0, 0], ...digits.flatMap(path =>
    [0, 2, 3, 4].map(index => path[index].slice(0, 3)))].map(([x, y, z]) =>
    [side * x / 1000, y / 1000, z / 1000]);
}

// Blend the pads and digits into a single skin surface, including the web
// between the thumb and index. The field is sampled only during GLB export.
function buildHand() {
  const size = 72, span = 216, centerY = -72;
  const grid = new MarchingCubes(size, undefined, false, false, 20000);
  grid.isolation = 0;
  grid.field.fill(-span);
  const blendDistance = 5;
  for (const { depth, path } of [...pads, ...digits.map(path => ({ depth: .88, path }))]) {
    const segments = path.slice(1).map(([x, y, z, radius], i) => {
      const [ax, ay, az, ar] = path[i];
      const dx = x - ax, dy = y - ay, dz = (z - az) / depth;
      return { ax, ay, az, ar, dx, dy, dz, dr: radius - ar, lengthSq: dx * dx + dy * dy + dz * dz };
    });
    const margin = Math.max(...path.map(p => p[3])) + 9;
    const ranges = [0, 1, 2].map(axis => {
      const coords = path.map(p => p[axis] - (axis === 1 ? centerY : 0));
      return [Math.max(0, Math.floor((Math.min(...coords) - margin) * size / span + size / 2)),
        Math.min(size - 1, Math.ceil((Math.max(...coords) + margin) * size / span + size / 2))];
    });
    for (let z = ranges[2][0]; z <= ranges[2][1]; z++) {
      for (let y = ranges[1][0]; y <= ranges[1][1]; y++) {
        for (let x = ranges[0][0]; x <= ranges[0][1]; x++) {
          const px = (x / size - .5) * span, py = (y / size - .5) * span + centerY;
          const pz = (z / size - .5) * span;
          let inside = -span;
          for (const s of segments) {
            const a = px - s.ax, b = py - s.ay, c = (pz - s.az) / depth;
            const t = T.MathUtils.clamp((a * s.dx + b * s.dy + c * s.dz) / s.lengthSq, 0, 1);
            inside = Math.max(inside, s.ar + t * s.dr - Math.hypot(a - t * s.dx, b - t * s.dy, c - t * s.dz));
          }
          const i = x + size * (y + size * z);
          const old = grid.field[i], blend = Math.max(0, 1 - Math.abs(old - inside) / blendDistance);
          grid.field[i] = Math.max(old, inside) + blendDistance * .25 * blend * blend;
        }
      }
    }
  }
  grid.update();
  const geometry = new T.BufferGeometry();
  for (const name of ['position', 'normal']) {
    geometry.setAttribute(name, new T.BufferAttribute(grid.geometry.attributes[name].array.slice(0, grid.count * 3), 3));
  }
  geometry.normalizeNormals();
  return mergeVertices(geometry).scale(span / 2000, span / 2000, span / 2000).translate(0, centerY / 1000, 0);
}

// Project each nail bed onto its distal phalanx so the nail follows the curl.
function buildNails(hand) {
  const skin = new T.Mesh(hand);
  const ray = new T.Raycaster();
  const vertices = [], indices = [];
  for (const [digit, path] of digits.entries()) {
    const tip = new T.Vector3(...path.at(-1).slice(0, 3)).multiplyScalar(.001);
    const previous = new T.Vector3(...path.at(-2).slice(0, 3)).multiplyScalar(.001);
    const along = tip.clone().sub(previous).normalize();
    const dorsal = new T.Vector3(digit === 0 ? -.9 : 0, 0, 1);
    const across = new T.Vector3().crossVectors(along, dorsal).normalize();
    const normal = new T.Vector3().crossVectors(across, along).normalize();
    const center = tip.clone().addScaledVector(along, -.0042);
    const radius = path.at(-1)[3] * .001;
    const start = vertices.length / 3;
    const sides = 14;
    function project(u, v, rise) {
      const point = center.clone().addScaledVector(across, u * radius * .70)
        .addScaledVector(along, v * radius * .94);
      ray.set(point.addScaledVector(normal, .025), normal.clone().negate());
      const [hit] = ray.intersectObject(skin);
      if (!hit) throw new Error('Nail lies outside the fingertip');
      vertices.push(...hit.point.addScaledVector(normal, rise).toArray());
    }
    project(0, 0, .0011);
    for (let i = 0; i < sides; i++) {
      const angle = 2 * Math.PI * i / sides;
      project(Math.cos(angle), Math.sin(angle), .0008);
      indices.push(start, start + 1 + i, start + 1 + (i + 1) % sides);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function mirror(geometry) {
  const reflected = geometry.clone().scale(-1, 1, 1);
  const index = reflected.index.array;
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 2]] = [index[i + 2], index[i]];
  return reflected;
}

const hands = new Map();
export function handParts(side) {
  if (!hands.size) {
    const skin = buildHand();
    const nails = buildNails(skin);
    hands.set(1, { skin, nails });
    hands.set(-1, { skin: mirror(skin), nails: mirror(nails) });
  }
  return hands.get(side);
}
