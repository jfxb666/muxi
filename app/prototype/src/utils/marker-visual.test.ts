/**
 * W2.3 打点工位可视化纯逻辑测试:双轨热力分桶 + 钩子徽章/强度文案。
 * 运行:npx tsx --test src/utils/marker-visual.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HEAT_BUCKETS,
  hookBadge,
  hookScoreLabel,
  markerHeatBuckets,
} from './marker-visual.ts';
import type { AiPoint } from '../desktop/bridge.ts';

const pt = (overrides: Partial<AiPoint>): AiPoint => ({
  point_id: 'p1',
  episode: 1,
  sub_index: 0,
  start_ms: 0,
  end_ms: 1000,
  type: 'hook',
  score: 0.5,
  description: '',
  tag: '',
  ...overrides,
});

test('markerHeatBuckets: 10s 桶计数,高光/钩子分轨', () => {
  const buckets = markerHeatBuckets(
    [
      pt({ type: 'highlight', start_ms: 0, end_ms: 4_000 }),
      pt({ type: 'highlight', start_ms: 5_000, end_ms: 9_000 }),
      pt({ type: 'hook', start_ms: 12_000, end_ms: 15_000 }),
      pt({ type: 'hook', start_ms: 95_000, end_ms: 98_000 }),
    ],
    100_000,
  );
  assert.equal(buckets.bucketMs, 10_000);
  assert.equal(buckets.count, 10);
  assert.deepEqual(buckets.highlight, [2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(buckets.hook, [0, 1, 0, 0, 0, 0, 0, 0, 0, 1]);
});

test('markerHeatBuckets: 跨桶点按起点归桶;无点全零;时长封顶', () => {
  const crossing = markerHeatBuckets([pt({ type: 'hook', start_ms: 9_500, end_ms: 25_000 })], 100_000);
  assert.deepEqual(crossing.hook, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const empty = markerHeatBuckets([], 50_000);
  assert.deepEqual(empty.highlight, [0, 0, 0, 0, 0]);
  assert.deepEqual(empty.hook, [0, 0, 0, 0, 0]);
  // 负时长/零时长防御:至少 1 桶
  assert.equal(markerHeatBuckets([], 0).count, 1);
});

test('hookBadge: 已知枚举给中文标签与色 token', () => {
  for (const [value, label] of [
    ['conflict', '冲突'],
    ['reversal', '反转'],
    ['suspense', '悬念'],
    ['emotion', '情绪'],
    ['spectacle', '名场面'],
  ] as const) {
    const badge = hookBadge(value);
    assert.equal(badge.label, label);
    assert.match(badge.className, /hook-/);
  }
});

test('hookBadge: 未知/历史自由文本原样展示不报错', () => {
  const badge = hookBadge('悬念断点');
  assert.equal(badge.label, '悬念断点');
  assert.match(badge.className, /hook-other/);
  assert.equal(hookBadge('').label, '');
});

test('hookScoreLabel: 分档文案', () => {
  assert.equal(hookScoreLabel(92), '极强');
  assert.equal(hookScoreLabel(75), '强');
  assert.equal(hookScoreLabel(55), '中');
  assert.equal(hookScoreLabel(20), '弱');
  assert.equal(hookScoreLabel(null), '');
});

test('HEAT_BUCKETS 常量:10s 桶', () => {
  assert.equal(HEAT_BUCKETS, 10_000);
});
