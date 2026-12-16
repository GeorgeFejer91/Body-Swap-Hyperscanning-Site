async function download(url, digest, signal, cache) {
  const response = await fetch(url, { signal, cache });
  if (!response.ok || !response.body) throw new Error('Preview unavailable: ' + response.status);
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== digest) {
    throw new Error('Preview checksum mismatch.');
  }
  return new Uint8Array(bytes);
}

export async function readPreview(folder, digest, signal, format = 'bin') {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error('Invalid preview identifier.');
  const url = new URL(`./${folder}/${digest}.${format}.gz`, import.meta.url);
  try {
    return await download(url, digest, signal, 'default');
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortError') throw error;
    // A transfer can end early, including partway through the gzip stream.
    return download(url, digest, signal, 'reload');
  }
}
