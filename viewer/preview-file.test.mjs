import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readPreview } from './preview-file.mjs';

const bytes = Buffer.from([8, 24, 125]);
const sha = createHash('sha256').update(bytes).digest('hex');
test('a failed download is retried once and still requires the correct digest', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(gzipSync(bytes)));
  request.mock.mockImplementationOnce(async () => { throw new TypeError('Network interrupted'); });
  assert.deepEqual(await readPreview('motion', sha), new Uint8Array(bytes));
  assert.equal(request.mock.callCount(), 2);
  assert.equal(request.mock.calls[1].arguments[1].cache, 'reload');
  await assert.rejects(readPreview('motion', '0'.repeat(64)), /checksum/);
  assert.equal(request.mock.callCount(), 4);
});

test('switching conditions cancels a download without retrying it', async t => {
  const controller = new AbortController();
  const request = t.mock.method(globalThis, 'fetch', async () => {
    controller.abort();
    throw controller.signal.reason;
  });
  await assert.rejects(readPreview('motion', sha, controller.signal), { name: 'AbortError' });
  assert.equal(request.mock.callCount(), 1);
});
