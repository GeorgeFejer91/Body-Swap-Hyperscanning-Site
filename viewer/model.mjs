import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { patchGeometry, plugAngle } from './patch.mjs';

const vector = values => new T.Vector3(...values);
const up = new T.Vector3(0, 1, 0);
const down = new T.Vector3(0, -1, 0);
const sphere = new T.SphereGeometry(1, 24, 16);
const smallSphere = new T.SphereGeometry(1, 12, 8);
const boxes = new Map();
const keyGeometry = new T.BoxGeometry(.016, .003, .016);
const unitCylinder = new T.CylinderGeometry(1, 1, 1, 16);
const material = (name, color, roughness = .78, metalness = 0) =>
  new T.MeshStandardMaterial({ name, color, roughness, metalness });

const metal = material('Powder-coated steel', '#354449', .38, .32);
const brushed = material('Brushed aluminium', '#a8afb0', .3, .65);
const rubber = material('Rubber', '#292e30');
const upholstery = material('Warm grey chair fabric', '#85837c');
const upholsterySeam = material('Chair edge stitching', '#737169');
const capFabric = material('SMARTING cap · black textile', '#282c36', .94);
const capSeam = material('Cap stitched trim', '#48525d');
const electrodeBase = material('Electrode socket', '#b6a682', .55);
const electrodeCore = material('Electrode insert', '#ded6ba', .32, .2);
const referenceBase = material('Reference and ground sockets', '#9c9991');
const wire = material('EEG leads', '#787e85', .72);
const cable = material('VR tether', '#252a2d');
const strap = material('VIVE webbing', '#27292c', .96);
const shell = material('VIVE housing', '#1b2025', .48);
const faceplate = material('VIVE faceplate', '#303840', .42);
const gasket = material('VIVE face cushion', '#353535', .95);
const sensorRim = material('Recessed tracking sensor surround', '#171d22', .65);
const sensorLens = material('Tracking sensor window', '#29343a', .25, .48);
const blueGlass = material('Front camera glass', '#244759', .19, .45);
const led = new T.MeshStandardMaterial({
  name: 'Power indicator', color: '#b7eee0', emissive: '#59beab', emissiveIntensity: .65,
});
const soles = material('Shoe sole', '#d2cabe');
const laces = material('Cotton laces', '#ebdfce');

function group(parent, name, position) {
  const part = new T.Group();
  part.name = name;
  if (position) part.position.set(...position);
  parent.add(part);
  return part;
}

function mesh(parent, name, geometry, paint, position) {
  geometry.deleteAttribute('uv');
  const part = new T.Mesh(geometry, paint);
  part.name = name;
  if (position) part.position.set(...position);
  part.castShadow = true;
  part.receiveShadow = true;
  parent.add(part);
  return part;
}

function oval(parent, name, position, radii, paint) {
  const geometry = Math.max(...radii) < .02 ? smallSphere : sphere;
  const part = mesh(parent, name, geometry, paint, position);
  part.scale.set(...radii);
  return part;
}

function box(parent, name, position, size, radius, paint) {
  const key = [...size, radius].join(',');
  if (!boxes.has(key)) boxes.set(key, new RoundedBoxGeometry(...size, 3, radius));
  return mesh(parent, name, boxes.get(key), paint, position);
}

function cylinder(parent, name, start, end, radius, paint) {
  const a = vector(start);
  const direction = vector(end).sub(a);
  const part = mesh(parent, name, unitCylinder, paint, a.addScaledVector(direction, .5).toArray());
  part.quaternion.setFromUnitVectors(up, direction.clone().normalize());
  part.scale.set(radius, direction.length(), radius);
  return part;
}

function tube(parent, name, points, radius, paint, steps = 20) {
  const path = new T.CatmullRomCurve3(points.map(vector));
  return mesh(parent, name, new T.TubeGeometry(path, steps, radius, 6), paint);
}

// Smooth ring profiles for the head, clothing, arms, and hands.
// Ring coordinates are [x, y, z, transverse radius, sagittal radius].
function loft(parent, name, rings, paint, sides = 28) {
  const profile = new T.CatmullRomCurve3(rings.map(ring => vector(ring.slice(0, 3))));
  const radii = new T.CatmullRomCurve3(rings.map(ring => new T.Vector3(ring[3], ring[4], 0)));
  const rows = rings.length * 3;
  const points = [];
  const indices = [];
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const center = profile.getPoint(t);
    const radius = radii.getPoint(t);
    for (let side = 0; side < sides; side++) {
      const angle = 2 * Math.PI * side / sides;
      points.push(center.x + Math.max(.0005, radius.x) * Math.cos(angle), center.y,
        center.z + Math.max(.0005, radius.y) * Math.sin(angle));
      if (row === rows) continue;
      const a = row * sides + side;
      const b = row * sides + (side + 1) % sides;
      indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const capCount = points.length / 3;
  points.push(...rings[0].slice(0, 3), ...rings.at(-1).slice(0, 3));
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    indices.push(capCount, i, next, capCount + 1, rows * sides + next, rows * sides + i);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return mesh(parent, name, geometry, paint);
}

// Cross sections orthogonal to the path, used to contour bent trousers and fingers.
function fittedTube(parent, name, rings, paint, sides = 22) {
  const path = new T.CatmullRomCurve3(rings.map(ring => vector(ring.slice(0, 3))));
  const radii = new T.CatmullRomCurve3(rings.map(ring => new T.Vector3(ring[3], ring[4], 0)));
  const frames = rings.length * 4;
  const vertices = [];
  const indices = [];
  for (let i = 0; i <= frames; i++) {
    const t = i / frames;
    const center = path.getPoint(t);
    const tangent = path.getTangent(t);
    const depth = new T.Vector3(1, 0, 0).cross(tangent).normalize();
    const right = tangent.clone().cross(depth).normalize();
    const radius = radii.getPoint(t);
    for (let j = 0; j < sides; j++) {
      const angle = j * 2 * Math.PI / sides;
      vertices.push(...center.clone()
        .addScaledVector(right, Math.max(.0005, radius.x) * Math.cos(angle))
        .addScaledVector(depth, Math.max(.0005, radius.y) * Math.sin(angle)).toArray());
      if (i === frames) continue;
      const a = i * sides + j;
      const b = i * sides + (j + 1) % sides;
      indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const cap = vertices.length / 3;
  vertices.push(...rings[0].slice(0, 3), ...rings.at(-1).slice(0, 3));
  for (let j = 0; j < sides; j++) {
    const next = (j + 1) % sides;
    indices.push(cap, j, next, cap + 1, frames * sides + next, frames * sides + j);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return mesh(parent, name, geometry, paint);
}

function makeChair(parent) {
  const chair = group(parent, 'Chair');
  box(chair, 'Rounded upholstered seat', [0, .426, .002], [.49, .067, .453], .031, upholstery);
  box(chair, 'Seat shell', [0, .389, .002], [.472, .022, .438], .009, metal);
  const back = group(chair, 'Chair back', [0, .782, -.223]);
  back.rotation.x = -.105;
  box(back, 'Upholstered backrest', [0, 0, 0], [.442, .302, .067], .032, upholstery);
  box(back, 'Backrest shell', [0, 0, -.035], [.444, .305, .024], .011, metal);
  tube(back, 'Backrest edge seam', [[-.184, -.111, .032], [-.196, .05, .033],
    [-.174, .128, .032], [0, .136, .034], [.178, .128, .032], [.196, .051, .033],
    [.184, -.111, .032]], .0025, upholsterySeam);
  for (const x of [-.201, .201]) {
    const side = Math.sign(x);
    for (const z of [-.182, .177]) {
      const base = [x + side * .030, .018, z + Math.sign(z) * .057];
      cylinder(chair, 'Splayed tubular leg', base, [x, .398, z], .013, metal);
      oval(chair, 'Chair foot', [base[0], .013, base[2]], [.017, .012, .017], rubber);
    }
    tube(chair, 'Backrest frame', [[x, .392, -.176], [x, .502, -.211], [x, .665, -.23],
      [x, .858, -.225]], .012, metal);
  }
}

function shoe(parent, x, z, side, paint) {
  const foot = group(parent, 'Low-top trainer', [x, 0, z]);
  foot.rotation.y = side * .115;
  box(foot, 'Outsole', [0, .015, .068], [.108, .026, .256], .011, rubber);
  box(foot, 'Midsole', [0, .032, .072], [.11, .03, .256], .014, soles);
  oval(foot, 'Textile upper', [0, .067, .071], [.051, .046, .118], paint);
  oval(foot, 'Padded heel collar', [0, .083, -.003], [.046, .045, .052], paint);
  tube(foot, 'Toe panel seam', [[-.043, .057, .137], [-.026, .076, .153],
    [0, .084, .158], [.027, .076, .153], [.044, .058, .139]], .0016, soles);
  for (const [i, depth] of [.045, .063, .081, .099].entries()) {
    tube(foot, 'Lace', [[-.025, .098, depth], [0, .107 - i * .001, depth + .003],
      [.025, .098, depth + .005]], .0021, laces, 8);
  }
}

function bindTrouserMesh(mesh, skeleton) {
  const { geometry, material, name } = mesh;
  let scene = mesh.parent;
  while (scene.parent) scene = scene.parent;
  const positions = geometry.getAttribute('position');
  const indices = new Uint16Array(positions.count * 4);
  const weights = new Float32Array(positions.count * 4);
  for (let i = 0; i < positions.count; i++) {
    const shinWeight = 1 - T.MathUtils.smoothstep(positions.getY(i), .405, .507);
    if (shinWeight > 0) indices[i * 4 + 1] = 1;
    weights[i * 4] = 1 - shinWeight;
    weights[i * 4 + 1] = shinWeight;
  }
  geometry.setAttribute('skinIndex', new T.BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new T.BufferAttribute(weights, 4));
  mesh.updateWorldMatrix(true, false);
  geometry.applyMatrix4(mesh.matrixWorld);
  const skin = new T.SkinnedMesh(geometry, material);
  skin.name = name;
  skin.castShadow = mesh.castShadow;
  skin.receiveShadow = mesh.receiveShadow;
  skin.frustumCulled = false;
  mesh.removeFromParent();
  scene.add(skin);
  skin.bind(skeleton, new T.Matrix4());
}

function legs(parent, colors, fit, label, articulated) {
  oval(parent, 'Seated hips', [0, .525, -.018], [.185 * fit, .092, .139], colors.trousers);
  for (const side of [-1, 1]) {
    const sitX = side * .103 * fit;
    const kneeX = side * .152 * fit;
    const ankleX = side * .159 * fit;
    const trousers = fittedTube(parent, 'Seated trouser leg', [
      [sitX, .526, -.086, .071, .063],
      [sitX, .537, .035, .097, .08],
      [side * .127 * fit, .526, .202, .085, .075],
      [kneeX, .509, .316, .068, .067],
      [kneeX, .451, .382, .062, .063],
      [kneeX, .332, .370, .059, .060],
      [ankleX, .20, .337, .049, .048],
      [ankleX, .104, .326, .042, .039],
    ], colors.trousers);
    const seam = tube(parent, 'Trouser side seam', [
      [side * .177 * fit, .509, .018], [side * .203 * fit, .505, .204], [side * .215 * fit, .48, .365],
      [side * .207 * fit, .329, .377], [side * .197 * fit, .108, .334],
    ], .00155, colors.seam);
    if (!articulated) {
      oval(parent, 'Sock above heel', [ankleX, .096, .326], [.041, .047, .039], rubber);
      shoe(parent, ankleX, .326, side, colors.shoe);
      continue;
    }
    const prefix = label + '_' + (side < 0 ? 'Right' : 'Left');
    const hip = new T.Bone();
    hip.name = prefix + 'Hip';
    hip.position.set(sitX, .526, -.086);
    parent.add(hip);
    const knee = new T.Bone();
    knee.name = prefix + 'Knee';
    knee.position.set(kneeX - sitX, .451 - .526, .382 + .086);
    hip.add(knee);
    const ankle = new T.Bone();
    ankle.name = prefix + 'Ankle';
    ankle.position.set(ankleX - kneeX, .104 - .451, .326 - .382);
    knee.add(ankle);
    const foot = group(ankle, prefix + 'FootGeometry', [0, -.104, 0]);
    oval(foot, 'Sock above heel', [0, .096, 0], [.041, .047, .039], rubber);
    shoe(foot, 0, 0, side, colors.shoe);
    hip.updateWorldMatrix(true, true);
    const skeleton = new T.Skeleton([hip, knee, ankle]);
    bindTrouserMesh(trousers, skeleton);
    bindTrouserMesh(seam, skeleton);
  }
}

function hands(parent, side, colors) {
  fittedTube(parent, 'Wrist and palm', [
    [0, .008, 0, .027, .019], [0, -.023, .001, .034, .019],
    [0, -.056, .005, .04, .020], [0, -.083, .008, .034, .016],
  ], colors.skin, 20);
  const fingers = [
    [-.028, .049, .0093], [-.010, .064, .010], [.009, .060, .0095], [.026, .046, .0084],
  ];
  for (const [i, [x, length, radius]] of fingers.entries()) {
    const px = x * side;
    const y = -.067 + .44 * Math.abs(x);
    const bend = .012 + .006 * Math.abs(i - 1);
    fittedTube(parent, ['Index finger', 'Middle finger', 'Ring finger', 'Little finger'][i], [
      [px, y, .008, radius, radius], [px * 1.19, y - .42 * length, .009, radius * .95, radius * .91],
      [px * 1.24, y - .80 * length, .006, radius * .76, radius * .77],
      [px * 1.24, y - length, .006 - bend, .001, .001],
    ], colors.skin, 12);
  }
  fittedTube(parent, 'Thumb', [
    [-side * .023, -.029, -.005, .013, .013], [-side * .048, -.050, -.008, .014, .013],
    [-side * .055, -.065, -.017, .010, .010], [-side * .054, -.082, -.027, .001, .001],
  ], colors.skin, 14);
}

function makeArm(parent, prefix, side, fit, colors) {
  const upperLength = .273 * fit;
  const foreLength = .238 * fit;
  const upperMaterial = colors.sleeves ? colors.shirt : colors.skin;
  const foreMaterial = colors.sleeves === 'wrist' ? colors.shirt : colors.skin;
  const shoulder = group(parent, prefix + 'Shoulder', [side * .174 * fit, 1.009, -.022]);
  const elbow = group(shoulder, prefix + 'Elbow', [0, -upperLength, 0]);
  const wrist = group(elbow, prefix + 'Wrist', [0, -foreLength, 0]);

  fittedTube(shoulder, 'Shirt sleeve', [
    [0, .054 * fit, 0, .016, .014],
    [0, .018 * fit, 0, .066 * fit, .059 * fit],
    [0, -.050 * fit, 0, .074 * fit, .066 * fit],
    [0, -.113 * fit, -.002, .065 * fit, .059 * fit],
    [0, -.147 * fit, -.002, .060 * fit, .055 * fit],
  ], colors.shirt);
  if (!colors.sleeves) {
    cylinder(shoulder, 'Short sleeve hem', [0, -.146 * fit, -.002], [0, -.153 * fit, -.002], .060 * fit, colors.trim)
      .scale.z *= .925;
  } else if (colors.sleeves === 'wrist') {
    cylinder(elbow, 'Long sleeve cuff', [0, -foreLength + .016, 0], [0, -foreLength + .002, 0], .0275, colors.trim)
      .scale.z *= .80;
  }

  fittedTube(shoulder, 'Upper arm', [
    [0, -.066 * fit, -.001, .050 * fit, .050 * fit],
    [0, -.146 * fit, -.001, .056 * fit, .050 * fit],
    [0, -.203 * fit, .001, .048 * fit, .044 * fit],
    [0, -upperLength + .006, 0, .040 * fit, .039 * fit],
    [0, -upperLength - .034, .001, .013, .013],
  ], upperMaterial);
  oval(elbow, 'Elbow', [0, 0, 0], [.040 * fit, .041 * fit, .039 * fit], upperMaterial);
  fittedTube(elbow, 'Forearm', [
    [0, .019, 0, .028, .028],
    [0, -.033 * fit, 0, .042 * fit, .042 * fit],
    [0, -.082 * fit, .004, .043 * fit, .037 * fit],
    [0, -.158 * fit, .002, .031 * fit, .028 * fit],
    [0, -foreLength, 0, .026, .019],
  ], foreMaterial);
  if (colors.sleeves === 'forearm') {
    fittedTube(elbow, 'Rolled sleeve', [
      [0, .023 * fit, 0, .035 * fit, .034 * fit],
      [0, -.021 * fit, 0, .048 * fit, .046 * fit],
      [0, -.078 * fit, .004, .047 * fit, .044 * fit],
      [0, -.148 * fit, .002, .038 * fit, .035 * fit],
      [0, -.178 * fit, .001, .034 * fit, .029 * fit],
    ], colors.shirt);
    cylinder(elbow, 'Rolled sleeve cuff', [0, -.166 * fit, .001], [0, -.179 * fit, .001],
      .0348 * fit, colors.trim).scale.z *= .86;
  }
  hands(wrist, side, colors);
  return { shoulder, elbow, wrist, upperLength, foreLength, side };
}

function poseArm(arm, shoulderDirection, forearmDirection, roll = 0) {
  const upper = new T.Quaternion().setFromUnitVectors(down, vector(shoulderDirection).normalize());
  const fore = new T.Quaternion().setFromUnitVectors(down, vector(forearmDirection).normalize());
  const elbow = upper.clone().invert().multiply(fore);
  const wrist = new T.Quaternion().setFromEuler(new T.Euler(.08, roll, 0));
  return [upper, elbow, wrist];
}

function setArm(arm, pose) {
  [arm.shoulder, arm.elbow, arm.wrist].forEach((part, i) => part.quaternion.copy(pose[i]));
}

const montage = [
  ['Fp1', -90, -72], ['Fp2', 90, 72], ['F3', -60, -51], ['F4', 60, 51],
  ['C3', -45, 0], ['C4', 45, 0], ['P3', -60, 51], ['P4', 60, -51],
  ['O1', -90, 72], ['O2', 90, -72], ['F7', -90, -36], ['F8', 90, 36],
  ['T7', -90, 0], ['T8', 90, 0], ['P7', -90, 36], ['P8', 90, -36],
  ['Fz', 45, 90], ['Cz', 0, 0], ['Pz', 45, -90], ['M1', -120, 18],
  ['M2', 120, -18], ['AFz', 67, 90], ['CPz', 22, -90], ['POz', 67, -90],
  ['CMS', 23, 90], ['DRL', 90, 90],
];

const radians = T.MathUtils.degToRad;
const headRadii = [.087, .108, .096];

function scalp(theta, phi, offset = 0) {
  const pitch = radians(theta);
  const bearing = radians(phi);
  return new T.Vector3((headRadii[0] + offset) * Math.sin(pitch) * Math.cos(bearing),
    .039 + (headRadii[1] + offset) * Math.cos(pitch),
    -.010 + (headRadii[2] + offset) * Math.sin(pitch) * Math.sin(bearing));
}

const capEdge = phi => 102 - 8 * Math.sin(radians(phi));
const capPoint = (phi, fraction, offset = .001) => scalp(fraction * capEdge(phi), phi, offset).toArray();

function ribbon(parent, name, centers, width, transverse, paint) {
  const points = [];
  const faces = [];
  for (const [i, center] of centers.entries()) {
    const direction = transverse(center, i).multiplyScalar(width / 2);
    points.push(...vector(center).sub(direction).toArray(), ...vector(center).add(direction).toArray());
    if (i > 0) faces.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i, 2 * i + 1, 2 * i - 1);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  return mesh(parent, name, geo, paint);
}

function makeCap(head, label) {
  const cap = group(head, label + '_SMARTING');
  const vertices = [0, .1485, -.01];
  const indices = [];
  const rows = 20;
  const cols = 64;
  for (let row = 1; row <= rows; row++) {
    for (let col = 0; col < cols; col++) {
      const phi = 360 * col / cols;
      vertices.push(...capPoint(phi, row / rows));
      const current = 1 + (row - 1) * cols + col;
      const next = 1 + (row - 1) * cols + (col + 1) % cols;
      if (row === 1) indices.push(0, next, current);
      else indices.push(current - cols, next - cols, current, next - cols, next, current);
    }
  }
  const surface = new T.BufferGeometry();
  surface.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  surface.setIndex(indices);
  surface.computeVertexNormals();
  mesh(cap, 'EASYCAP SMARTING RBE-24-STD textile', surface, capFabric);
  tube(cap, 'Cap binding', Array.from({ length: 49 }, (_, i) => capPoint(i * 360 / 48, 1, .0017)),
    .0021, capSeam, 64);
  for (const side of [-1, 1]) {
    const binding = strap.clone();
    binding.side = T.DoubleSide;
    ribbon(cap, 'Chin retention strap', [
      [side * .085, .029, -.023], [side * .075, -.027, .001], [side * .057, -.058, .022],
      [side * .028, -.081, .035], [0, -.085, .040],
    ], .008, () => new T.Vector3(0, 0, 1), binding);
  }

  for (const [index, [site, theta, phi]] of montage.entries()) {
    const mastoid = site === 'M1' || site === 'M2';
    const side = site === 'M1' ? -1 : 1;
    const point = mastoid ? vector([side * .069, -.022, -.040]) : scalp(theta, phi, .0018);
    const normal = mastoid ? vector([side, -.32, -.4]).normalize()
      : point.clone().sub(vector([0, .039, -.01])).normalize();
    const sensor = group(cap, label + '_EEG_' + site, point.toArray());
    sensor.quaternion.setFromUnitVectors(up, normal);
    sensor.userData = { site, type: index < 24 ? 'recording channel' : site, channel: index < 24 ? index + 1 : null };
    cylinder(sensor, 'Electrode socket', [0, 0, 0], [0, .0039, 0], .0063,
      index < 24 ? electrodeBase : referenceBase);
    cylinder(sensor, 'Electrode center', [0, .0036, 0], [0, .0045, 0], .0025, electrodeCore);
  }

  const amplifier = group(cap, 'mBrainTrain SMARTING posterior amplifier', [0, -.012, -.115]);
  amplifier.rotation.x = .30;
  box(amplifier, 'SMARTING amplifier body', [0, 0, 0], [.080, .050, .013], .008, shell);
  box(amplifier, 'Amplifier front panel', [0, 0, -.007], [.073, .042, .004], .002, faceplate);
  box(amplifier, 'EEG multipin connector', [0, .026, .002], [.037, .014, .012], .003, rubber);
  oval(amplifier, 'Amplifier status indicator', [.026, .012, -.010], [.003, .003, .0012], led);
  for (let i = 0; i < 10; i++) {
    const side = i < 5 ? -1 : 1;
    const inset = (i % 5) * .0065;
    tube(cap, 'Occipital EEG lead bundle', [
      [side * (.046 + inset), .054 - inset * .7, -.094 + inset * .5],
      [side * (.034 + inset * .2), .036, -.106 + inset * .2],
      [side * (.012 + inset * .15), .017, -.115 - inset * .15],
      [side * (.004 + inset * .34), .008, -.108],
    ], .0013, i % 4 === 1 ? capSeam : wire, 12);
  }
}

function visorShape() {
  const shape = new T.Shape();
  shape.moveTo(-.106, .020);
  shape.bezierCurveTo(-.106, .042, -.086, .050, -.060, .052);
  shape.bezierCurveTo(-.021, .055, .024, .055, .061, .052);
  shape.bezierCurveTo(.089, .050, .106, .043, .107, .020);
  shape.lineTo(.103, -.019);
  shape.bezierCurveTo(.101, -.033, .091, -.042, .074, -.043);
  shape.lineTo(.031, -.042);
  shape.bezierCurveTo(.021, -.041, .018, -.038, .015, -.031);
  shape.bezierCurveTo(.010, -.017, -.009, -.017, -.015, -.031);
  shape.bezierCurveTo(-.018, -.038, -.021, -.041, -.031, -.042);
  shape.lineTo(-.074, -.043);
  shape.bezierCurveTo(-.091, -.042, -.101, -.033, -.103, -.019);
  shape.closePath();
  return shape;
}

function visorPanel(parent, name, depth, position, paint, size, bevel) {
  const geo = new T.ExtrudeGeometry(visorShape(), {
    depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 8,
  });
  const panel = mesh(parent, name, geo, paint, [0, .018, position]);
  panel.scale.set(size, size, 1);
  return panel;
}

function makeHeadset(head, label) {
  const hmd = group(head, label + '_VIVE');
  visorPanel(hmd, 'Padded eyes and brow interface', .015, .062, gasket, .964, .007);
  visorPanel(hmd, 'VIVE front housing', .051, .077, shell, 1, .008);
  visorPanel(hmd, 'Sensor faceplate', .002, .137, faceplate, .989, .005);
  const sensors = [
    [-.084,.034],[-.059,.048],[-.028,.051],[0,.052],[.028,.051],[.059,.048],[.084,.034],
    [-.097,.010],[-.069,.016],[-.038,.017],[0,.024],[.038,.017],[.069,.016],[.097,.010],
    [-.092,-.014],[-.067,-.018],[-.040,-.010],[.040,-.010],[.067,-.018],[.092,-.014],
    [-.069,-.033],[-.045,-.032],[.045,-.032],[.069,-.033],
  ];
  for (const [x, y] of sensors) {
    const z = .144 - Math.max(0, Math.abs(x) - .087) * .18;
    oval(hmd, 'Recessed tracking sensor surround', [x, y + .018, z], [.0047, .0047, .0018], sensorRim);
    oval(hmd, 'Tracking sensor optical window', [x, y + .018, z + .00075], [.0024, .0024, .0011], sensorLens);
  }
  oval(hmd, 'Front-facing camera surround', [0, .012, .145], [.009, .0085, .0024], sensorRim);
  oval(hmd, 'Integrated VIVE camera lens', [0, .012, .147], [.0043, .0043, .0021], blueGlass);
  const external = group(hmd, label + '_External_Camera', [0, .043, .151]);
  external.userData = { purpose: "Separate eye-level video camera; feed goes to the other station in the swap configuration" };
  const insulation = cameraInsulation[label];
  const cableSide = label === 'A' ? -1 : 1;
  const housing = material('External camera graphite housing', '#272d31', .57);
  box(external, 'Camera mount centered on visor', [0, -.006, .001], [.054, .031, .010], .004, housing);
  box(external, 'Camera housing outline', [0, .007, .031], [.058, .049, .008], .004, insulation);
  box(external, 'Forward-facing external video camera', [0, .007, .019], [.043, .035, .034], .006, shell);
  cylinder(external, 'Camera outer lens barrel', [0, .007, .034], [0, .007, .043], .013, housing);
  cylinder(external, 'Optical lens trim', [0, .007, .042], [0, .007, .044], .010, insulation);
  oval(external, 'External video lens', [0, .007, .044], [.0084, .0084, .002], blueGlass);
  cylinder(external, 'Camera cable connector', [cableSide * .019,.014,.025],
    [cableSide * .030,.014,.025], .006, insulation);
  const rearExit = [cableSide * .025, .042, -.137];
  group(hmd, label + '_Camera_Cable_Exit', rearExit);
  tube(hmd, 'External camera lead across visor and strap', [
    [cableSide * .030,.057,.176], [cableSide * .028,.093,.149],
    [cableSide * .024,.132,.073], [cableSide * .024,.161,.002],
    [cableSide * .024,.147,-.066], [cableSide * .025,.104,-.108], rearExit,
  ], .0055, insulation, 34);
  for (const side of [-1, 1]) {
    const hinge = group(hmd, 'Side strap attachment pivot', [side * .111, .018, .087]);
    oval(hinge, 'Pivot housing', [0, 0, 0], [.010, .022, .017], shell);
    oval(hinge, 'Pivot adjuster', [side * .007, 0, 0], [.005, .012, .012], faceplate);
  }
  oval(hmd, 'Headset power indicator', [.101, .025, .132], [.0027, .0016, .0015], led);

  const webbing = strap.clone();
  webbing.side = T.DoubleSide;
  const top = new T.CatmullRomCurve3([
    vector([0, .071, .110]), vector([0, .123, .065]), vector([0, .154, -.001]),
    vector([0, .139, -.056]), vector([0, .104, -.089]), vector([0, .065, -.109]),
  ]);
  ribbon(hmd, 'Overhead VIVE strap', top.getPoints(32).map(point => point.toArray()), .025,
    () => new T.Vector3(1, 0, 0), webbing);
  const sides = new T.CatmullRomCurve3([
    vector([-.113, .026, .089]), vector([-.091, .043, .034]), vector([-.088, .057, -.032]),
    vector([-.055, .065, -.091]), vector([0, .065, -.108]),
    vector([.055, .065, -.091]), vector([.088, .057, -.032]), vector([.091, .043, .034]),
    vector([.113, .026, .089]),
  ]);
  ribbon(hmd, 'VIVE wraparound head strap', sides.getPoints(48).map(point => point.toArray()),
    .023, () => up.clone(), webbing);
  box(hmd, 'Rear VIVE strap buckle', [0, .065, -.110], [.040, .028, .009], .004, shell);
  tube(hmd, 'Headset tether over top strap', [
    [-.011, .073, .108], [-.010, .126, .068], [-.010, .158, .002], [-.010, .143, -.057],
    [-.011, .109, -.090], [-.015, .065, -.113], [-.031, .031, -.139],
  ], .0031, cable, 24);
}

function makeFace(person, label, colors, fit, helmet) {
  loft(person, 'Neck', [
    [0, .972, -.015, .064, .052],
    [0, 1.040, -.011, .055, .049],
    [0, 1.103, -.007, .046, .044],
    [0, 1.169, -.008, .041, .043],
  ], colors.skin);
  const head = group(person, label + '_Head', [0, 1.193, .007]);
  head.scale.set(fit, fit, fit);
  head.rotation.x = .055;

  loft(head, 'Contoured human head', [
    [0,-.080,.023,.005,.006],[0,-.075,.026,.030,.026],
    [0,-.056,.020,.050,.045],[0,-.034,.009,.067,.065],
    [0,-.006,-.001,.078,.079],[0,.025,-.006,.083,.086],
    [0,.054,-.008,.083,.085],[0,.079,-.012,.076,.077],
    [0,.107,-.013,.064,.067],[0,.126,-.012,.039,.045],
    [0,.137,-.012,.002,.003],
  ], colors.skin, 38);
  for (const side of [-1, 1]) {
    const ear = group(head, 'Ear', [side * .078, .000, -.005]);
    ear.rotation.y = side * -.28;
    oval(ear, 'Outer ear', [side * .005, 0, .004], [.012, .024, .016], colors.skin);
    oval(ear, 'Concha', [side * .014, .003, .009], [.004, .013, .010], colors.detail);
    oval(ear, 'Tragus', [side * .013, -.004, .016], [.004, .007, .005], colors.skin);
    oval(ear, 'Ear lobe', [side * .006, -.018, .004], [.009, .011, .011], colors.skin);
    const eye = group(head, 'Eye', [side * .031, .013, .073]);
    eye.rotation.y = side * .36;
    oval(eye, 'Visible sclera', [0, 0, 0], [.011, .0037, .0029], soles);
    oval(eye, 'Iris', [0, .0002, .0026], [.0031, .0031, .0008], shell);
    tube(eye, 'Upper eyelid', [[-.010, 0, .0007], [-.004, .0032, .0027],
      [.004, .0032, .0027], [.010, 0, .0007]], .0012, colors.detail, 8);
    tube(head, 'Eyebrow', [[side * .021, .025, .078], [side * .032, .027, .075],
      [side * .047, .026, .067]], .0017, colors.detail, 10);
  }
  loft(head, 'Nose', [
    [0,-.028,.076,.008,.004],[0,-.022,.082,.014,.010],[0,-.017,.087,.013,.012],
    [0,-.011,.088,.010,.011],[0,.008,.081,.008,.011],[0,.024,.077,.006,.006],
  ], colors.skin, 20);
  tube(head, 'Closed lips', [[-.019,-.044,.070],[-.010,-.043,.078],[0,-.044,.081],
    [.010,-.043,.078],[.019,-.044,.070]], .0017, colors.detail, 16);

  if (!helmet) {
    const hair = material('Short brown hair', '#46382f', .96);
    loft(head, 'Short hair volume', [
      [0,.027,-.046,.070,.050], [0,.060,-.027,.085,.075],
      [.006,.094,-.020,.080,.076], [.008,.125,-.016,.057,.056],
      [.012,.143,-.016,.024,.028], [.014,.148,-.016,.002,.003],
    ], hair, 32);
    head.rotation.x = .18;
    return;
  }
  makeCap(head, label);
  makeHeadset(head, label);
  head.updateMatrix();
  const tetherStart = vector([-.031, .031, -.139]).applyMatrix4(head.matrix).toArray();
  tube(person, 'VIVE tether behind chair', [
    tetherStart, [-.060, 1.116, -.173], [-.114, .912, -.259], [-.133, .609, -.270],
    [-.136, .257, -.282], [-.174, .020, -.350], [-.265, .014, -.510],
  ], .0032, cable, 28).name = label + '_VIVE_Tether';
}

function seatedAvatar(parent, name, label, position, yaw, fit, palette, helmet = true) {
  const avatar = group(parent, name, position);
  avatar.rotation.y = yaw;
  avatar.userData = helmet
    ? { participant: label, representational: true, setup: 'Chair and participant face the other seat' }
    : { role: 'Seated researcher at the control desk', representational: true };

  const colors = {
    skin: material(label + ' · skin', palette.skin, .69),
    detail: material(label + ' · facial detail', palette.detail),
    shirt: material(label + ' · cotton shirt', palette.shirt, .94),
    trim: material(label + ' · knit trim', palette.trim, .91),
    trousers: material(label + ' · trousers', palette.trousers, .91),
    seam: material(label + ' · trouser seam', palette.seam),
    shoe: material(label + ' · trainers', palette.shoe),
    sleeves: palette.sleeves,
  };
  makeChair(avatar);
  const root = group(avatar, label + '_BodyRoot');
  legs(root, colors, fit, label, helmet);
  const torso = group(root, label + '_Torso', [0, .525, -.018]);
  const body = group(torso, 'Seated avatar ' + label, [0, -.525, .018]);

  loft(body, 'Contoured cotton shirt', [
    [0,.529,-.025,.137 * fit,.103], [0,.575,-.020,.167 * fit,.124],
    [0,.677,-.022,.162 * fit,.111], [0,.777,-.023,.151 * fit,.106],
    [0,.884,-.027,.165 * fit,.105], [0,.981,-.035,.199 * fit,.099],
    [0,1.008,-.029,.184 * fit,.092], [0,1.033,-.027,.142 * fit,.086],
    [0,1.051,-.017,.087 * fit,.067], [0,1.064,-.014,.055,.048],
  ], colors.shirt);
  tube(body, 'Crew-neck collar', [[-.051,1.058,-.003],[-.047,1.049,.030],[-.027,1.040,.049],
    [0,1.037,.053],[.027,1.040,.049],[.047,1.049,.030],[.051,1.058,-.003],
    [.028,1.065,-.047],[0,1.065,-.056],[-.028,1.065,-.047],[-.051,1.058,-.003]],
    .0042, colors.trim, 40);
  makeFace(body, label, colors, fit, helmet);

  const right = makeArm(body, label + '_Right', -1, fit, colors);
  const left = makeArm(body, label + '_Left', 1, fit, colors);
  setArm(left, restPose(left));
  return { avatar, right, left };
}

function divider(parent) {
  const feature = group(parent, 'Curtain_Divider');
  feature.userData = { configuration: 'Suspended roller curtain', movable: true };
  const fabric = group(feature, 'Curtain_Fabric');
  const clothPaint = material('Opaque black curtain fabric', '#292830', .99);
  clothPaint.side = T.DoubleSide;
  const hem = material('Curtain hem', '#25252c', .96);
  const steel = material('Curtain suspension steel', '#94928d', .49, .24);
  const rollerY = 1.99;
  const front = -.852;
  const width = 1.56;
  const back = front + width;
  const roll = cylinder(feature, 'Curtain_Roll', [0, rollerY, front], [0, rollerY, back], .029, hem);
  roll.userData.raisedRadius = .049;
  const link = new T.TorusGeometry(.016, .0036, 4, 10);
  for (const [end, z] of [[-1, front], [1, back]]) {
    const bracketZ = z + end * .041;
    cylinder(feature, 'Curtain axle end', [0, rollerY, z], [0, rollerY, bracketZ], .018, steel);
    box(feature, 'Curtain suspension bracket', [0, rollerY + .016, bracketZ], [.057,.064,.033], .008, metal);
    for (let i = 0; i < 73; i++) {
      const hanger = mesh(feature, 'Curtain chain link', link, steel, [0, rollerY + .063 + i * .052, bracketZ]);
      hanger.scale.y = 1.7;
      hanger.rotation.y = Math.PI / 6 + (i % 2) * Math.PI / 2;
    }
  }
  const clothPosition = (u, v) => {
    const wave = 2 * Math.PI * u * 6;
    const x = .019 + .014 * Math.sin(wave + .6 * v) * Math.sin(Math.PI * v);
    const y = rollerY - .02 - 1.926 * v;
    return [x, y, front + width * u];
  };
  const geometry = new T.PlaneGeometry(1, 1, 96, 18);
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, ...clothPosition(pos.getX(i) + .5, .5 - pos.getY(i)));
  }
  geometry.computeVertexNormals();
  mesh(fabric, 'Deployed curtain fabric', geometry, clothPaint);
  cylinder(fabric, 'Weighted curtain hem', clothPosition(0, 1), clothPosition(1, 1), .010, hem);
  for (const u of [0, 1]) {
    tube(fabric, 'Sewn curtain edge', Array.from({length: 17}, (_, i) => clothPosition(u, i / 16)),
      .0031, hem, 20);
  }
}

function restPose(arm) {
  const side = arm.side;
  return poseArm(arm, [side * .21, -.973, .11], [side * -.19, -.46, .87], side * .30);
}

export function makeStudy() {
  const world = new T.Scene();
  world.name = 'Body-swap hyperscanning · representative setup';
  world.userData = {
    units: 'meters',
    reference: 'Seat orientation, divider, and floor marks referenced to three study-room camera recordings; dimensions approximate',
    cap: 'mBrainTrain SMARTING RBE-24-STD, 24 channels plus CMS and DRL',
  };
  const a = seatedAvatar(world, 'Participant_A', 'A', [-.98, 0, 0], Math.PI / 2, 1.002, {
    skin: '#bd8b71', detail: '#84504b', shirt: '#326e52', trim: '#2a5b44',
    trousers: '#4b5662', seam: '#616975', shoe: '#5d6465', sleeves: 'forearm',
  });
  const b = seatedAvatar(world, 'Participant_B', 'B', [.98, 0, 0], -Math.PI / 2, .944, {
    skin: '#a76b50', detail: '#733f39', shirt: '#a33c42', trim: '#843037',
    trousers: '#55534b', seam: '#6c695c', shoe: '#4f5049', sleeves: 'wrist',
  });
  floorMarks(world);
  divider(world);
  makeLab(world);
  setArm(a.right, restPose(a.right));
  setArm(b.right, restPose(b.right));
  return { world };
}

function floorMarks(parent) {
  const floor = mesh(parent, 'Lab_Floor', new T.PlaneGeometry(4.56, 4.60),
    material('Dark laboratory floor', '#8f8c90', .97), [0, -.0009, -.48]);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  const marks = group(parent, 'Red_Tape_Floor_Marks');
  marks.userData = { reference: 'Red centerline with transverse tape; smaller parallel station marks near the participants’ feet' };
  const tape = material('Red-orange lab floor gaffer tape', '#b84439', .92);
  const centerFloor = box(marks, 'Tape_Centerline', [0, .0016, .204], [.041, .003, 1.10], .001, tape);
  centerFloor.castShadow = false;
  const cross = box(marks, 'Tape_Crossbar', [0, .0029, -.002], [.192, .002, .034], .001, tape);
  cross.castShadow = false;
  for (const [label, x] of [['A', -.585], ['B', .585]]) {
    const station = box(marks, 'Tape_Seat_' + label, [x, .0013, .033],
      [.037, .0025, .286], .001, tape);
    station.castShadow = false;
  }
}

function laptop(parent, name, x, z, functionColor, cameraReceiver = false) {
  const unit = group(parent, name, [x, .758, z]);
  const keys = material('Laptop keys', '#292e33', .72);
  const screen = material('Laptop display glass', '#14232a', .39);
  box(unit, 'Laptop base', [0, .013, 0], [.345, .026, .235], .005, shell);
  box(unit, 'Keyboard', [0, .028, -.028], [.294, .006, .113], .003, keys);
  for (let row = 0; row < 5; row++) {
    for (let column = 0; column < 13; column++) {
      const key = mesh(unit, 'Keyboard key', keyGeometry, rubber,
        [(-6 + column) * .0214, .033, -.074 + .022 * row]);
      key.castShadow = false;
    }
  }
  box(unit, 'Trackpad', [0, .027, .067], [.102, .004, .064], .003, faceplate);
  const display = group(unit, 'Open display lid', [0, .023, -.106]);
  display.rotation.x = -.20;
  box(display, 'Laptop lid', [0,.112,0], [.344,.224,.013], .006, shell);
  box(display, 'Display panel', [0,.115,.008], [.315,.193,.003], .0015, screen);
  const screenInk = new T.MeshBasicMaterial({ color: functionColor });
  mesh(display, 'Screen status header', new T.BoxGeometry(.275,.019,.0016), screenInk, [0,.185,.010]).castShadow = false;
  for (let i = 0; i < 3; i++) {
    mesh(display, 'Screen activity row', new T.BoxGeometry(.165 + i * .022,.010,.0014),
      screenInk, [-.045 + i * .013,.145 - .039 * i,.010]).castShadow = false;
  }
  if (cameraReceiver) {
    addReceiverOutline(unit, [[-.177,.034,-.121],[.177,.034,-.121],[.177,.034,.121],[-.177,.034,.121]]);
    addReceiverOutline(display, [[-.175,-.003,.009],[.175,-.003,.009],[.175,.227,.009],[-.175,.227,.009]]);
  }
  return unit;
}

function addReceiverOutline(parent, corners) {
  const shape = new T.CurvePath();
  corners.forEach((corner, i) => {
    shape.add(new T.LineCurve3(vector(corner), vector(corners[(i + 1) % corners.length])));
  });
  const outline = group(parent, 'Camera_Feed_Outline');
  const glow = new T.MeshBasicMaterial({ transparent: true, opacity: .25, depthWrite: false });
  const core = new T.MeshBasicMaterial();
  mesh(outline, 'Receiver outline halo', new T.TubeGeometry(shape, 60, .013, 8, true), glow).castShadow = false;
  mesh(outline, 'Receiver outline core', new T.TubeGeometry(shape, 60, .005, 8, true), core).castShadow = false;
}

function tripod(parent, name, x, z) {
  const tower = group(parent, name, [x, 0, z]);
  const mast = material('Dark anodized tracking stand', '#373b40', .49, .28);
  cylinder(tower, 'Tracking stand mast', [0, .06, 0], [0, 2.12, 0], .013, mast);
  cylinder(tower, 'Height adjustment collar', [0, .95, 0], [0, 1.065, 0], .018, mast);
  for (let i = 0; i < 3; i++) {
    const angle = i * 2 * Math.PI / 3 + .24;
    const foot = [.234 * Math.cos(angle), .014, .234 * Math.sin(angle)];
    cylinder(tower, 'Tripod leg', [0, .115, 0], foot, .010, mast);
    oval(tower, 'Tripod foot', foot, [.023,.013,.024], rubber);
  }
  const station = group(tower, 'Tracking unit', [0, 2.154, 0]);
  station.rotation.y = Math.atan2(-x, -z);
  station.rotation.x = .27;
  box(station, 'Tracking unit housing', [0, 0, 0], [.102,.095,.073], .012, shell);
  box(station, 'Optical front', [0, 0, .039], [.084,.080,.009], .004, sensorLens);
  oval(station, 'Tracking status light', [.028,-.028,.044], [.0035,.0035,.002], led);
}

const videoPatch = [
  { id: 'A', start: [-.912,.782,-1.067], cross: [.247,.791,-1.404], open: [.192,.822,-1.512], moved: [-.247,.791,-1.404], color: '#30ad65' },
  { id: 'B', start: [.912,.782,-1.067], cross: [-.247,.793,-1.404], open: [-.192,.801,-1.516], moved: [.247,.793,-1.404], color: '#ed535e' },
];
const cameraInsulation = Object.fromEntries(videoPatch.map(({ id, color }) =>
  [id, new T.MeshBasicMaterial({ name: 'Camera ' + id + ' cable', color, toneMapped: false })]));

function reachArm(arm, target) {
  const origin = arm.shoulder.position;
  const targetOffset = vector(target).sub(origin);
  const axis = targetOffset.clone().normalize();
  const length = Math.min(targetOffset.length(), arm.upperLength + arm.foreLength - .001);
  const elbowOffset = (arm.upperLength ** 2 + length ** 2 - arm.foreLength ** 2) / (2 * length);
  const drop = Math.sqrt(Math.max(0, arm.upperLength ** 2 - elbowOffset ** 2));
  const elbowDirection = down.clone().addScaledVector(axis, -down.dot(axis)).normalize();
  const upper = axis.clone().multiplyScalar(elbowOffset).addScaledVector(elbowDirection, drop);
  const forearm = axis.multiplyScalar(length).sub(upper);
  return poseArm(arm, upper.toArray(), forearm.toArray(), arm.side * .18);
}

function makeResearcher(lab) {
  const { avatar, right, left } = seatedAvatar(lab, 'Researcher_Control_Station', 'Researcher',
    [0, 0, -1.942], 0, .978, {
      skin: '#c7977b', detail: '#925d50', shirt: '#68627d', trim: '#565168',
      trousers: '#3e4651', seam: '#565e6d', shoe: '#5e5a56', sleeves: 'wrist',
    }, false);
  const patchPosition = {
    cross: [[-.159,.811,.382],[.201,.817,.401]],
    open: [[-.133,.813,.318],[.148,.845,.354]],
    moved: [[-.193,.817,.406],[.161,.812,.383]],
  };
  const poses = {};
  for (const [state, [rightTarget, leftTarget]] of Object.entries(patchPosition)) {
    poses[state] = [
      ...reachArm(right, rightTarget).map(rotation => rotation.toArray()),
      ...reachArm(left, leftTarget).map(rotation => rotation.toArray()),
    ];
  }
  const joints = [right.shoulder, right.elbow, right.wrist, left.shoulder, left.elbow, left.wrist];
  joints.forEach((joint, i) => joint.quaternion.fromArray(poses.cross[i]));
  avatar.userData = {
    ...avatar.userData, workstation: 'Opposite side of the table, manually patches the headset camera feeds',
    joints: joints.map(joint => joint.name), poses,
  };
}

function makeLab(parent) {
  const lab = group(parent, 'Lab_Apparatus');
  lab.userData = { layout: 'Equipment counts and purposes from study description. Bench and tower positions are schematic.' };
  const counter = material('Laminated laboratory workbench', '#85817a', .88);
  box(lab, 'Equipment table worktop', [0,.731,-1.373], [2.77,.054,.707], .016, counter);
  for (const x of [-1.265,1.265]) {
    for (const z of [-1.66,-1.09]) {
      cylinder(lab, 'Table frame leg', [x,.021,z], [x,.711,z], .020, metal);
    }
    cylinder(lab, 'Table cross member', [x,.20,-1.66], [x,.20,-1.09], .018, metal);
  }
  for (const [id, side, color] of [['A',-1,'#70ad98'],['B',1,'#dc9b7c']]) {
    const eeg = laptop(lab, 'EEG_Laptop_' + id, side * 1.049, -1.347, '#8aadb9');
    eeg.userData = { station: id, records: 'mBrainTrain SMARTING EEG' };
    const vive = laptop(lab, 'VIVE_Laptop_' + id, side * .42, -1.331, color, true);
    vive.userData = { station: id, purpose: 'HTC Vive and external camera feed' };
    const floorExit = [side * 1.49, .014, -side * .265];
    tube(lab, id + '_VIVE_Link_To_Own_Laptop', [
      floorExit, [side * 1.474,.008,-.46], [side * 1.435,.008,-.89],
      [side * 1.332,.014,-1.62], [side * 1.271,.327,-1.65],
      [side * 1.246,.761,-1.653], [side * .79,.762,-1.646],
      [side * .615,.778,-1.427], [side * .59,.778,-1.357],
    ], .0039, cable, 48);
    box(lab, 'Camera connection at VIVE laptop ' + id, [side * .248,.785,-1.404],
      [.014,.017,.029], .002, rubber);
  }

  const pc = group(lab, 'Computer_Behind_Paravan', [0,0,-1.358]);
  pc.userData = { position: 'Behind the partition', purpose: 'Separate computer' };
  box(pc, 'Desktop tower below bench', [.702,.238,-.043], [.218,.458,.437], .016, shell);
  box(pc, 'Front tower panel', [.702,.237,.181], [.186,.416,.013], .005, faceplate);
  oval(pc, 'Power light', [.758,.404,.190], [.005,.004,.002], led);
  box(pc, 'Monitor stand foot', [0,.778,0], [.213,.032,.126], .008, rubber);
  box(pc, 'Monitor stand', [0,.882,-.016], [.043,.185,.038], .006, shell);
  box(pc, 'Monitor bezel', [0,1.013,-.012], [.396,.240,.033], .008, shell);
  box(pc, 'Monitor facing seated researcher', [0,1.015,-.031], [.369,.214,.004], .002, faceplate);
  box(pc, 'External keyboard', [0,.767,-.181], [.299,.018,.099], .004, shell);
  oval(pc, 'Mouse at researcher station', [.113,.774,-.282], [.029,.017,.041], rubber);
  makeResearcher(lab);

  for (const [index, [x,z]] of [[-1.69,-.94],[1.69,-.94],[-1.69,.99],[1.69,.99]].entries()) {
    tripod(lab, 'Tracking_Tower_' + (index + 1), x, z);
  }

  for (const spec of videoPatch) {
    const side = spec.id === 'A' ? -1 : 1;
    const route = group(lab, 'Camera_' + spec.id + '_Video_Connection');
    const socket = parent.getObjectByName(spec.id + '_Camera_Cable_Exit');
    const headEnd = route.worldToLocal(socket.getWorldPosition(new T.Vector3())).toArray();
    const leadSegments = 64;
    route.userData = { ...spec, headEnd, leadSegments };
    const insulation = cameraInsulation[spec.id];
    tube(route, spec.id + '_Camera_Floor_Lead', [
      headEnd, [side * 1.273, 1.041, -.148],
      [side * 1.303,.527,-.241], [side * 1.291,.02,-.333],
      [side * 1.240,.009,-.634], [side * 1.079,.012,-.991],
      [side * .929,.026,-1.055], [side * .907,.485,-.970],
      [side * .912,.740,-.994], [side * .912,.782,-1.023], spec.start,
    ], .011, insulation, leadSegments).castShadow = false;
    const patch = mesh(route, spec.id + '_Patch_Cable', patchGeometry(spec.start, spec.cross, side > 0), insulation);
    patch.castShadow = false;
    const plug = group(route, spec.id + '_Camera_Plug', spec.cross);
    plug.rotation.y = plugAngle(spec.cross);
    box(plug, 'Camera plug insulating grip', [0,0,.014], [.028,.019,.028], .003, insulation);
    box(plug, 'Metal plug tongue', [0,0,-.004], [.017,.010,.014], .0014, brushed);
  }
}
