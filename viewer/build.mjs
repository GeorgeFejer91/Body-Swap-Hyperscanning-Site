import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const path = name => new URL(name, import.meta.url);
const assets = path('../docs/assets/study/');
await mkdir(assets, { recursive: true });

execFileSync(process.execPath, [
  fileURLToPath(path('export.mjs')),
  fileURLToPath(new URL('setup.glb', assets)),
  '--compact',
], { stdio: 'inherit' });

const licenses = await Promise.all(['three', '@chenglou/pretext'].map(async name => {
  const license = await readFile(path(`node_modules/${name}/LICENSE`), 'utf8');
  return `${name}\n${license.trim()}`;
}));

await build({
  entryPoints: [fileURLToPath(path('viewer.mjs'))],
  outfile: fileURLToPath(new URL('preview.js', assets)),
  bundle: true,
  minify: true,
  format: 'esm',
  banner: { js: `/*!\n${licenses.join('\n\n')}\n*/` },
});

await build({
  entryPoints: [fileURLToPath(path('catalog.mjs'))],
  outfile: fileURLToPath(path('../docs/catalog/catalog.js')),
  bundle: true,
  minify: true,
  format: 'esm',
  banner: { js: `/*!\n${licenses[1]}\n*/` },
});
