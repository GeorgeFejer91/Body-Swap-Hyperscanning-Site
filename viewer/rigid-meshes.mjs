import { Float32BufferAttribute, Material, Matrix4, Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function surfaceKey(mesh) {
  const { material } = mesh;
  if ((material.type !== 'MeshStandardMaterial' && material.type !== 'MeshBasicMaterial') ||
      material.onBeforeCompile !== Material.prototype.onBeforeCompile ||
      material.customProgramCacheKey !== Material.prototype.customProgramCacheKey ||
      material.clippingPlanes || material.vertexColors || mesh.geometry.hasAttribute('color') ||
      material.wireframe || Object.values(material).some(value => value?.isTexture)) return material.id;

  const { uuid, name, metadata, color, roughness, metalness, emissive, emissiveIntensity, ...state } =
    material.toJSON();
  return JSON.stringify([state, material.fog, material.defines, material.combine,
    material.envMapIntensity, material.envMapRotation?.toArray()]);
}

function addVertexAttribute(geometry, name, values) {
  const data = new Float32Array(geometry.getAttribute('position').count * values.length);
  for (let i = 0; i < data.length; i += values.length) data.set(values, i);
  geometry.setAttribute(name, new Float32BufferAttribute(data, values.length));
}

function addVertexMaterial(geometry, material) {
  addVertexAttribute(geometry, 'color', material.color.toArray());
  if (material.isMeshStandardMaterial) {
    addVertexAttribute(geometry, 'batchSurface', [material.roughness, material.metalness]);
    addVertexAttribute(geometry, 'batchEmissive',
      material.emissive.clone().multiplyScalar(material.emissiveIntensity).toArray());
  }
}

function useVertexMaterial(source) {
  const material = source.clone();
  material.color.set(0xffffff);
  material.vertexColors = true;
  if (material.isMeshStandardMaterial) {
    // Each triangle retains its original material values in the standard lighting shader.
    material.onBeforeCompile = shader => {
      const varyings = 'varying vec2 vBatchSurface; varying vec3 vBatchEmissive;\n';
      shader.vertexShader = 'attribute vec2 batchSurface; attribute vec3 batchEmissive;\n' +
        varyings + shader.vertexShader.replace('#include <color_vertex>',
          '#include <color_vertex>\n vBatchSurface = batchSurface; vBatchEmissive = batchEmissive;');
      shader.fragmentShader = varyings + shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vBatchSurface.x;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vBatchSurface.y;')
        .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vBatchEmissive;');
    };
  }
  return material;
}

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
    const key = JSON.stringify([surfaceKey(node), node.castShadow, node.receiveShadow,
      node.layers.mask, node.renderOrder, geometry.index !== null, attributes]);
    let groups = owners.get(owner);
    if (!groups) owners.set(owner, groups = new Map());
    let meshes = groups.get(key);
    if (!meshes) groups.set(key, meshes = []);
    meshes.push(node);
  }

  collect(model, model);
  const vertexMaterials = new Map();
  const local = new Matrix4();
  for (const [owner, groups] of owners) {
    const inverse = owner.matrixWorld.clone().invert();
    for (const meshes of groups.values()) {
      if (meshes.length < 2) continue;
      const source = meshes[0];
      const mixedMaterials = meshes.some(mesh => mesh.material !== source.material);
      const geometry = mergeGeometries(meshes.map(mesh => {
        const part = mesh.geometry.clone().applyMatrix4(local.multiplyMatrices(inverse, mesh.matrixWorld));
        if (mixedMaterials) addVertexMaterial(part, mesh.material);
        return part;
      }));
      if (!geometry) continue;

      let material = source.material;
      if (mixedMaterials) {
        const key = surfaceKey(source);
        if (!vertexMaterials.has(key)) vertexMaterials.set(key, useVertexMaterial(material));
        material = vertexMaterials.get(key);
      }
      const merged = new Mesh(geometry, material);
      merged.castShadow = source.castShadow;
      merged.receiveShadow = source.receiveShadow;
      merged.layers.mask = source.layers.mask;
      merged.renderOrder = source.renderOrder;
      for (const mesh of meshes) mesh.removeFromParent();
      owner.add(merged);
    }
  }
}
