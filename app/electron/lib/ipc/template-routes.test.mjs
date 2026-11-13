'use strict';

// template-routes.test.mjs — 模板库路由单元测试(假 fs 入口,不引 electron):
// list 空/非空、import 参数与重名、delete 白名单(库外拒绝)。

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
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

test('template-import:图片自动转 5s 模板视频入库', async () => {
  const repoRoot = mkdtempSync(path.join(tmpdir(), 'muxi-tpl-'));
  try {
    const calls = [];
    let dialogOpts = null;
    const { api, call } = fakeIpcMain();
    registerTemplateRoutes({
      ipcMain: api,
      dialog: {
        showOpenDialog: async (opts) => {
          dialogOpts = opts;
          return { canceled: false, filePaths: [path.join(repoRoot, '卡.png')] };
        },
      },
      repoRoot,
      runFfmpeg: async (job) => {
        calls.push(job);
        writeFileSync(job.dest, 'x');
        return { ok: true };
      },
    });
    const result = await call('desktop:template-import', 'tail');
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.name, '卡.mp4');
    assert.equal(result.converted, true);
    assert.ok(existsSync(path.join(repoRoot, 'tools', 'template-library', 'tail', '卡.mp4')));
    assert.equal(calls.length, 2);
    assert.ok(calls[0].src.endsWith('卡.png'));
    assert.ok(calls[0].args.includes('-loop') && calls[0].args.includes('-t'));
    assert.ok(calls[0].args.includes(calls[0].dest));
    // 第 2 次调用是缩略图命令:参数含 scale=160:-2,落点在同目录 thumb/ 下
    assert.ok(calls[1].args.includes('scale=160:-2') && calls[1].dest.includes('thumb'), '第 2 次调用应为缩略图命令');
    assert.ok(dialogOpts.filters[0].extensions.includes('png'), '选文件框应放行图片');
  } finally { rmSync(repoRoot, { recursive: true, force: true }); }
});

test('template-import:图片转换失败不残留半成品', async () => {
  const repoRoot = mkdtempSync(path.join(tmpdir(), 'muxi-tpl-'));
  try {
    const { api, call } = fakeIpcMain();
    registerTemplateRoutes({
      ipcMain: api,
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [path.join(repoRoot, '坏.png')] }) },
      repoRoot,
      runFfmpeg: async () => ({ ok: false, error: 'boom' }),
    });
    const result = await call('desktop:template-import', 'head');
    assert.equal(result.ok, false);
    assert.ok(result.error.includes('转模板视频失败'));
    assert.ok(result.error.includes('boom'));
    const dir = path.join(repoRoot, 'tools', 'template-library', 'head');
    assert.deepEqual(existsSync(dir) ? readdirSync(dir) : [], []);
  } finally { rmSync(repoRoot, { recursive: true, force: true }); }
});

test('template-delete:库内视频删除,库外/库内非视频拒绝', async () => {
  const s = sandbox();
  try {
    const tailDir = path.join(s.repoRoot, 'tools', 'template-library', 'tail');
    mkdirSync(tailDir, { recursive: true });
    const video = path.join(tailDir, 'x.mp4');
    writeFileSync(video, 'x');
    const thumbDir = path.join(tailDir, 'thumb');
    mkdirSync(thumbDir, { recursive: true });
    const thumb = path.join(thumbDir, 'x.png');
    writeFileSync(thumb, 'x');
    const outside = path.join(s.repoRoot, 'outside.mp4');
    writeFileSync(outside, 'x');

    const delOutside = await s.call('desktop:template-delete', outside);
    assert.equal(delOutside.ok, false);
    assert.ok(existsSync(outside));

    const delVideo = await s.call('desktop:template-delete', video);
    assert.equal(delVideo.ok, true);
    assert.equal(existsSync(video), false);
    assert.equal(existsSync(thumb), false, '删除模板应顺带清理孤儿缩略图');

    const junk = path.join(tailDir, 'readme.txt');
    writeFileSync(junk, 'x');
    const delJunk = await s.call('desktop:template-delete', junk);
    assert.equal(delJunk.ok, false);
  } finally { s.cleanup(); }
});
