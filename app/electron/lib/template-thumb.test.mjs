'use strict';

// template-thumb.test.mjs — 模板缩略图单元测试(纯函数 + 假 runFfmpeg,不引 electron):
// 命令构造(冻结签名)、thumb 路径推导、坏文件/异常一律 null(失败不阻断导入,E-1304 口径)、
// -ss 1 失败回退 -ss 0 重试。

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { buildThumbCmd, thumbPathFor, generateThumb } = require('./template-thumb.cjs');

test('buildThumbCmd: 冻结命令 -ss 1 -i src -frames:v 1 -vf scale=160:-2 out', () => {
  assert.deepEqual(buildThumbCmd('D:/lib/head/开场.mp4', 'D:/lib/head/thumb/开场.png'), [
    '-ss', '1', '-i', 'D:/lib/head/开场.mp4', '-frames:v', '1', '-vf', 'scale=160:-2', 'D:/lib/head/thumb/开场.png',
  ]);
});

test('thumbPathFor: 同目录 thumb/<去扩展名>.png(win/posix 写法都认)', () => {
  assert.equal(thumbPathFor('D:\\lib\\head\\开场.mp4'), path.join('D:\\lib\\head', 'thumb', '开场.png'));
  assert.equal(thumbPathFor('/lib/tail/a.mp4'), path.join(path.dirname('/lib/tail/a.mp4'), 'thumb', 'a.png'));
});

test('generateThumb: 模板不存在/runFfmpeg 抛异常/两次都失败 → 一律 null 绝不抛(不阻断导入)', async () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'muxi-thumb-'));
  try {
    const missing = await generateThumb({
      ffmpeg: 'ffmpeg',
      templatePath: path.join(repo, '没有.mp4'),
      runFfmpeg: async () => { throw new Error('boom'); },
    });
    assert.equal(missing, null);

    const src = path.join(repo, 'ok.mp4');
    writeFileSync(src, 'x');
    const throwing = await generateThumb({
      ffmpeg: 'ffmpeg',
      templatePath: src,
      runFfmpeg: async () => { throw new Error('boom'); },
    });
    assert.equal(throwing, null);

    let calls = 0;
    const bothFail = await generateThumb({
      ffmpeg: 'ffmpeg',
      templatePath: src,
      runFfmpeg: async () => { calls += 1; return { ok: false, error: 'bad input' }; },
    });
    assert.equal(bothFail, null);
    assert.equal(calls, 2, '1s 失败后要用 0s 再试一次,两次都失败才放弃');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('generateThumb: -ss 1 失败回退 -ss 0 重试;产物落盘才返回 thumb 路径', async () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'muxi-thumb-'));
  try {
    const src = path.join(repo, 'a.mp4');
    writeFileSync(src, 'x');
    const dest = thumbPathFor(src);
    const calls = [];
    const result = await generateThumb({
      ffmpeg: 'E:/fake/ffmpeg.exe',
      templatePath: src,
      runFfmpeg: async (job) => {
        calls.push(job);
        if (calls.length === 1) return { ok: false, error: '1s 处抽不到帧' };
        writeFileSync(job.dest, 'x');
        return { ok: true };
      },
    });
    assert.equal(result, dest);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].args, buildThumbCmd(src, dest, '1'));
    assert.deepEqual(calls[1].args, buildThumbCmd(src, dest, '0'));
    assert.equal(calls[0].ffmpeg, 'E:/fake/ffmpeg.exe');
    assert.equal(calls[0].src, src);
    assert.equal(calls[0].dest, dest);
    assert.ok(existsSync(dest));
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('generateThumb: 首次 -ss 1 成功不重试;谎报 ok 但没写文件 → 重试后仍 null', async () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'muxi-thumb-'));
  try {
    const src = path.join(repo, 'b.mp4');
    writeFileSync(src, 'x');

    let first = 0;
    const ok = await generateThumb({
      ffmpeg: 'ffmpeg',
      templatePath: src,
      runFfmpeg: async (job) => { first += 1; writeFileSync(job.dest, 'x'); return { ok: true }; },
    });
    assert.equal(ok, thumbPathFor(src));
    assert.equal(first, 1);

    rmSync(thumbPathFor(src));
    let second = 0;
    const noFile = await generateThumb({
      ffmpeg: 'ffmpeg',
      templatePath: src,
      runFfmpeg: async () => { second += 1; return { ok: true }; },
    });
    assert.equal(noFile, null);
    assert.equal(second, 2);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
