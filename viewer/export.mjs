import { writeFile } from 'node:fs/promises';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { validateBytes } from 'gltf-validator';
import { verifyAvatarMappings } from './avatar-mapping.mjs';
import { makeStudy } from './model.mjs';

globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};

const { world } = makeStudy();
verifyAvatarMappings(world);
if (process.argv[3] === '--compact') {
  const { compactReplayMeshes } = await import('./compact-meshes.mjs');
  await compactReplayMeshes(world);
}
const data = await new GLTFExporter().parseAsync(world, { binary: true });
const validation = await validateBytes(new Uint8Array(data), {
  uri: 'dyadic-setup.glb', maxIssues: 20,
});
console.log(JSON.stringify(validation.issues, null, 2));
if (validation.issues.numErrors || validation.issues.numWarnings) process.exit(1);
await writeFile(process.argv[2], Buffer.from(data));
