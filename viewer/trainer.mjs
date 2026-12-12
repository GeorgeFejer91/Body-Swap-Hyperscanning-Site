import * as T from 'three';

// Half outlines from the back of the heel to the tip, in millimetres.
// Each row pairs the outsole (width, depth) with the sock opening (width, depth, height).
const outline = [
  [ 0, -57,  0, -42, 105], [28, -50, 25, -34, 102],
  [41, -28, 38, -18,  94], [44,   7, 40,   3,  87],
  [42,  52, 37,  21,  88], [48,  99, 30,  33,  98],
  [53, 139, 23,  38, 105], [49, 166, 16,  42, 109],
  [31, 187,  8,  44, 112], [ 0, 196,  0,  45, 113],
];

function loop(points) {
  return new T.CatmullRomCurve3(points, true).getSpacedPoints(44).slice(0, -1);
}

// Connect closed horizontal sections, wrapping the last vertex back to the first.
function shell(rings, closeBottom = false) {
  const count = rings[0].length;
  const positions = rings.flat().flatMap(p => p.toArray());
  const indices = [];
  for (let row = 1; row < rings.length; row++) {
    for (let i = 0; i < count; i++) {
      const a = (row - 1) * count + i, b = (row - 1) * count + (i + 1) % count;
      indices.push(a, a + count, b, b, a + count, b + count);
    }
  }
  if (closeBottom) {
    const center = positions.length / 3;
    positions.push(0, 1, 60);
    for (let i = 0; i < count; i++) indices.push(center, i, (i + 1) % count);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry.scale(.001, .001, .001);
}

const pairs = new Map();

export function trainerParts(side) {
  if (pairs.has(side)) return pairs.get(side);
  const perimeter = [...outline, ...outline.slice(1, -1).reverse().map(([w, z, c, d, h]) => [-w, z, -c, d, h])];
  // The toe points slightly towards the big toe. Both heels stay on the mapped ankle.
  const base = loop(perimeter.map(([w, z]) => {
    const offset = -side * 6 * T.MathUtils.smoothstep(z, 65, 185);
    const lift = 1 + 9 * T.MathUtils.smoothstep(z, 145, 196);
    return new T.Vector3(w + offset, lift, z);
  }));
  const collar = loop(perimeter.map(([, , w, z, h]) => new T.Vector3(w, h, z)));
  const soleRing = (scale, height) => base.map(p => new T.Vector3(
    p.x * scale, p.y + height, 65 + (p.z - 65) * scale));
  const top = soleRing(.99, 20);
  const upper = [[0, 0], [.025, .17], [.13, .32], [.42, .50], [.72, .74], [1, 1]]
    .map(([inset, rise]) => top.map((p, i) => new T.Vector3(
      T.MathUtils.lerp(p.x, collar[i].x, inset), T.MathUtils.lerp(p.y, collar[i].y, rise),
      T.MathUtils.lerp(p.z, collar[i].z, inset))));
  upper.push(collar.map(p => new T.Vector3(p.x * .92, p.y - 1.4, p.z * .92)),
    collar.map(p => new T.Vector3(p.x * .90, p.y - 10, p.z * .90)));
  const parts = {
    outsole: shell([soleRing(.965, 0), soleRing(1, 2), soleRing(1, 5)], true),
    midsole: shell([soleRing(1, 5), soleRing(1, 17), top]),
    upper: shell(upper),
  };
  pairs.set(side, parts);
  return parts;
}
