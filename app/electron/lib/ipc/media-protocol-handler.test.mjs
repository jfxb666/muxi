import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerMediaProtocol } from './media-protocol-handler.cjs';

// 回归:25d251a 拆薄重构丢了 require('../media-protocol.cjs'),media:// 全挂(ERR_UNEXPECTED)。
// 这里真调 handler 回调——函数未定义会当场 ReferenceError,而不是只测白名单纯函数。
test('media:// handler 真回调:白名单内文件回源 200,带 Content-Type', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'media-proto-'));
  const file = join(dir, 'sample.mp4');
  writeFileSync(file, 'MPEG4');
  let captured;
  const protocol = { handle: (_scheme, fn) => { captured = fn; } };
  registerMediaProtocol({ protocol, net: { fetch: async () => new Response('MPEG4', { status: 200 }) }, getConfig: () => ({ paths: { materialRoot: dir } }), collectMediaRoots: (c) => [c.paths.materialRoot] });
  const url = 'media:///' + file.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (m) => m.toLowerCase());
  const res = await captured(new Request(url));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'video/mp4');
  rmSync(dir, { recursive: true, force: true });
});

test('media:// handler 真回调:白名单外 403,不回源', async () => {
  let captured;
  const protocol = { handle: (_scheme, fn) => { captured = fn; } };
  registerMediaProtocol({ protocol, net: { fetch: async () => { throw new Error('must not fetch'); } }, getConfig: () => ({ paths: {} }), collectMediaRoots: () => ['C:/nonexistent-root'] });
  const res = await captured(new Request('media:///c:/outside/path.mp4'));
  assert.equal(res.status, 403);
});
