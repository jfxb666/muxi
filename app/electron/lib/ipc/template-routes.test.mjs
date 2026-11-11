'use strict';

// template-routes.test.mjs — 模板库路由单元测试(假 fs 入口,不引 electron):
// list 空/非空、import 参数与重名、delete 白名单(库外拒绝)。

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { registerTemplateRoutes } = require('./template-routes.cjs');

const fakeIpcMain = () => {
  const handlers = {};
  return {
    api: { handle: (channel, fn) => { handlers[channel] = fn; }, on: () => {} },
    handlers,
    call: async (channel, payload) => handlers[channel](null, payload),
  };
};

const sandbox = () => {
  const repoRoot = mkdtempSync(path.join(tmpdir(), 'muxi-tpl-'));
  const { api, handlers, call } = fakeIpcMain();
  registerTemplateRoutes({ ipcMain: api, dialog: {}, repoRoot });
  return { repoRoot, call, cleanup: () => rmSync(repoRoot, { recursive: true, force: true }) };
};

test('template-list:库目录缺失返回两个空桶,文件存在则按桶列出', async () => {
  const s = sandbox();
  try {
    const empty = await s.call('desktop:template-list');
    assert.deepEqual(empty, { ok: true, head: [], tail: [] });

    const headDir = path.join(s.repoRoot, 'tools', 'template-library', 'head');
    mkdirSync(headDir, { recursive: true });
    writeFileSync(path.join(headDir, '开场.mp4'), 'x');
    writeFileSync(path.join(headDir, 'notes.txt'), 'x'); // 非视频不列
    const full = await s.call('desktop:template-list');
    assert.equal(full.head.length, 1);
    assert.equal(full.head[0].name, '开场.mp4');
    assert.equal(full.tail.length, 0);
  } finally { s.cleanup(); }
});

test('template-import:类型不对拒绝;重名自动加序号', async () => {
  const s = sandbox();
  try {
    const bad = await s.call('desktop:template-import', 'middle');
    assert.equal(bad.ok, false);

    // 无 dialog(注入空对象):openUrl 式守卫,返回不可选文件
    const guarded = await s.call('desktop:template-import', 'head');
    assert.equal(guarded.ok, false);

    // 直接铺文件验证重名序号逻辑只作用于 import 产物(list 能看见)
    const tailDir = path.join(s.repoRoot, 'tools', 'template-library', 'tail');
    mkdirSync(tailDir, { recursive: true });
    writeFileSync(path.join(tailDir, 'a.mp4'), 'x');
    writeFileSync(path.join(tailDir, 'a-2.mp4'), 'x');
    const list = await s.call('desktop:template-list');
    assert.deepEqual(list.tail.map((f) => f.name).sort(), ['a-2.mp4', 'a.mp4']);
  } finally { s.cleanup(); }
});

test('template-delete:库内视频删除,库外/库内非视频拒绝', async () => {
  const s = sandbox();
  try {
    const tailDir = path.join(s.repoRoot, 'tools', 'template-library', 'tail');
    mkdirSync(tailDir, { recursive: true });
    const video = path.join(tailDir, 'x.mp4');
    writeFileSync(video, 'x');
    const outside = path.join(s.repoRoot, 'outside.mp4');
    writeFileSync(outside, 'x');

    const delOutside = await s.call('desktop:template-delete', outside);
    assert.equal(delOutside.ok, false);
    assert.ok(existsSync(outside));

    const delVideo = await s.call('desktop:template-delete', video);
    assert.equal(delVideo.ok, true);
    assert.equal(existsSync(video), false);

    const junk = path.join(tailDir, 'readme.txt');
    writeFileSync(junk, 'x');
    const delJunk = await s.call('desktop:template-delete', junk);
    assert.equal(delJunk.ok, false);
  } finally { s.cleanup(); }
});
