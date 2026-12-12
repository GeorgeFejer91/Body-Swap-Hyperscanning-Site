import { BufferAttribute } from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

// Work in metres so a small component gets the same tolerance as the desk.
const surfaceToleranceM = .0013;
const normalWeights = [.06, .06, .06];

export async function compactReplayMeshes(world) {
  await MeshoptSimplifier.ready;
  world.updateMatrixWorld(true);
  const geometries = new Map();
  const preserve = new Set();
  const handSurfaces = new Set();
  world.traverse(node => {
    if (!node.isMesh) return;
    const geometry = node.geometry;
    if (node.name === 'Hand' || node.name === 'Fingernails') handSurfaces.add(geometry);
    const scale = node.matrixWorld.getMaxScaleOnAxis();
    geometries.set(geometry, Math.max(geometries.get(geometry) ?? 1, scale));
    // Keep the vertex order used by the cable deformation and the skin weights.
    if (node.isSkinnedMesh || Array.isArray(node.material) ||
        /_(Camera_Floor_Lead|Patch_Cable)$/.test(node.name) ||
        Object.keys(geometry.morphAttributes).length) preserve.add(geometry);
  });

  for (const [geometry, scale] of geometries) {
    if (preserve.has(geometry)) continue;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    if (position?.itemSize !== 3 || normal?.itemSize !== 3 ||
        !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array) ||
        Object.values(geometry.attributes).some(attribute => attribute.isInterleavedBufferAttribute)) continue;

    const count = geometry.index?.count ?? position.count;
    if (count < 72 || count % 3 !== 0) continue;
    const indices = geometry.index?.array ?? Uint32Array.from({ length: count }, (_, vertex) => vertex);
    const targetCount = Math.max(12, Math.floor(count / 30) * 3);
    // The thin nails sit less than a millimetre above the fingertip surface.
    const tolerance = handSurfaces.has(geometry) ? .00045 : surfaceToleranceM;
    const [reduced] = MeshoptSimplifier.simplifyWithAttributes(indices, position.array, 3,
      normal.array, 3, normalWeights, null, targetCount, tolerance / scale, ['ErrorAbsolute', 'Permissive']);
    if (!reduced.length || reduced.length >= count) continue;

    const [remap, vertexCount] = MeshoptSimplifier.compactMesh(reduced);
    geometry.setIndex(new BufferAttribute(vertexCount <= 65536 ? Uint16Array.from(reduced) : Uint32Array.from(reduced), 1));
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const { itemSize, normalized, array } = attribute;
      const compact = new array.constructor(vertexCount * itemSize);
      for (let original = 0; original < remap.length; original++) {
        const offset = remap[original] * itemSize;
        if (offset >= compact.length) continue;
        compact.set(array.subarray(original * itemSize, (original + 1) * itemSize), offset);
      }
      geometry.setAttribute(name, new BufferAttribute(compact, itemSize, normalized));
    }
    geometry.clearGroups();
    geometry.boundingBox = null;
    geometry.boundingSphere = null;
  }
}
