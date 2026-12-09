import { Matrix4, Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Batches stay below the same moving or independently visible part of the rig.
export function mergeRigidMeshes(model, isBoundary) {
  model.updateWorldMatrix(true, true);
  const owners = new Map();

  function collect(node, parentOwner) {
    const owner = isBoundary(node) ? node : parentOwner;
    for (const child of node.children) collect(child, owner);

    if (node === owner || !node.isMesh || node.isSkinnedMesh || node.isInstancedMesh ||
        node.morphTargetInfluences || node.children.length || !node.visible ||
        Array.isArray(node.material) || node.material.transparent || node.matrixWorld.determinant() < 0) return;

    const { geometry } = node;
    const attributes = Object.keys(geometry.attributes).sort().map(name => {
      const attr = geometry.attributes[name];
      return [name, attr.array.constructor.name, attr.itemSize, attr.normalized, attr.gpuType];
    });
    const key = JSON.stringify([node.material.id, node.castShadow, node.receiveShadow,
      node.layers.mask, node.renderOrder, geometry.index !== null, attributes]);
    let groups = owners.get(owner);
    if (!groups) owners.set(owner, groups = new Map());
    let meshes = groups.get(key);
    if (!meshes) groups.set(key, meshes = []);
    meshes.push(node);
  }

  collect(model, model);
  const local = new Matrix4();
  for (const [owner, groups] of owners) {
    const inverse = owner.matrixWorld.clone().invert();
    for (const meshes of groups.values()) {
      if (meshes.length < 2) continue;
      const geometry = mergeGeometries(meshes.map(mesh =>
        mesh.geometry.clone().applyMatrix4(local.multiplyMatrices(inverse, mesh.matrixWorld))));
      if (!geometry) continue;

      const source = meshes[0];
      const merged = new Mesh(geometry, source.material);
      merged.castShadow = source.castShadow;
      merged.receiveShadow = source.receiveShadow;
      merged.layers.mask = source.layers.mask;
      merged.renderOrder = source.renderOrder;
      for (const mesh of meshes) mesh.removeFromParent();
      owner.add(merged);
    }
  }
}
