'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildPreviewSegments } = require('./preview-segments.cjs');

const files = [
  { n: 2, name: '02.mp4', start: 12, dur: 10 },
  { n: 1, name: '01.mp4', start: 0, dur: 12 },
];
const resolvePath = (file) => `C:/media/${file.name}`;
const exists = () => true;

test('跨集组合按集拆成连续片段，起点换算成集内秒', () => {
  const result = buildPreviewSegments({ files, startMs: 10_000, endMs: 16_000, resolvePath, exists });
  assert.equal(result.ok, true);
  assert.equal(result.segments.length, 2);
  assert.deepEqual(result.segments[0], {
    episode: 1,
    path: 'C:/media/01.mp4',
    atSec: 10,
    durationSec: 2,
  });
  assert.deepEqual(result.segments[1], {
    episode: 2,
    path: 'C:/media/02.mp4',
    atSec: 0,
    durationSec: 4,
  });
  assert.equal(result.tailSec, 4);
});

test('单集组合只返回一段，且起点正确', () => {
  const result = buildPreviewSegments({ files, startMs: 13_000, endMs: 15_500, resolvePath, exists });
  assert.equal(result.ok, true);
  assert.equal(result.segments.length, 1);
  assert.equal(result.segments[0].episode, 2);
  assert.equal(result.segments[0].atSec, 1);
  assert.equal(result.segments[0].durationSec, 2.5);
  assert.equal(result.tailSec, 0);
});

test('区间与素材完全不相交时返回可读失败原因，而不是空片段', () => {
  const result = buildPreviewSegments({ files, startMs: 30_000, endMs: 32_000, resolvePath, exists });
  assert.equal(result.ok, false);
  assert.match(result.reason, /没有可播放/);
  assert.deepEqual(result.segments, []);
});

test('终点不晚于起点直接拒绝', () => {
  const result = buildPreviewSegments({ files, startMs: 5_000, endMs: 5_000, resolvePath, exists });
  assert.equal(result.ok, false);
  assert.match(result.reason, /终点早于起点/);
});

test('文件不存在时跳过该集，不伪造片段', () => {
  const result = buildPreviewSegments({
    files,
    startMs: 10_000,
    endMs: 16_000,
    resolvePath,
    exists: (candidate) => candidate.includes('02'),
  });
  assert.equal(result.ok, true);
  assert.equal(result.segments.length, 1);
  assert.equal(result.segments[0].episode, 2);
  assert.equal(result.segments[0].atSec, 0);
});
