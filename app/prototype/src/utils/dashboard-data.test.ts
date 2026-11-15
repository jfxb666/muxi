/**
 * W3.1 数据驾驶舱纯逻辑测试:评分数组→10 桶直方图归一化 + 梯队聚合统计。
 * 运行:npx tsx --test src/utils/dashboard-data.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HISTOGRAM_BUCKETS,
  histogramOfScores,
  tierAggregate,
} from './dashboard-data.ts';
import type { AiPoint } from '../desktop/bridge';

const point = (patch: Partial<AiPoint>): AiPoint => ({
  point_id: 'p1',
  episode: 1,
  sub_index: 0,
  start_ms: 0,
  end_ms: 1000,
  type: 'hook',
  score: 0.5,
  description: '',
  tag: '',
  ...patch,
});

test('常量:直方图固定 10 桶', () => {
  assert.equal(HISTOGRAM_BUCKETS, 10);
});

test('histogramOfScores:10 桶各 10 分宽,桶边界左闭右开', () => {
  // 0 落第 0 桶;10 落第 1 桶;99 落第 9 桶;100 收敛进第 9 桶
  const hist = histogramOfScores([0, 5, 10, 99, 100]);
  assert.equal(hist.length, 10);
  assert.equal(hist[0], 2); // 0,5
  assert.equal(hist[1], 1); // 10
  assert.equal(hist[9], 2); // 99,100
  for (let i = 2; i <= 8; i += 1) assert.equal(hist[i], 0);
});

test('histogramOfScores:越界收敛与非法值不计入', () => {
  const hist = histogramOfScores([-3, 250, Number.NaN, null as unknown as number]);
  assert.equal(hist[0], 1); // -3 → 收敛 0
  assert.equal(hist[9], 1); // 250 → 收敛 100
  assert.equal(hist.reduce((a, b) => a + b, 0), 2); // NaN/null 不计
});

test('histogramOfScores:空数组 → 全零 10 桶', () => {
  const hist = histogramOfScores([]);
  assert.equal(hist.length, 10);
  assert.equal(hist.reduce((a, b) => a + b, 0), 0);
});

test('tierAggregate:只统计钩子点,三档计数 + 总数 + 冲量占比', () => {
  const points: AiPoint[] = [
    point({ point_id: 'a', hook_score: 90 }), // surge
    point({ point_id: 'b', hook_score: 80 }), // surge
    point({ point_id: 'c', hook_score: 60 }), // steady
    point({ point_id: 'd', hook_score: 30 }), // probe
    point({ point_id: 'e', type: 'highlight', hook_score: 99 }), // 高光点不计
  ];
  const agg = tierAggregate(points);
  assert.equal(agg.total, 4);
  assert.equal(agg.counts.surge, 2);
  assert.equal(agg.counts.steady, 1);
  assert.equal(agg.counts.probe, 1);
  assert.equal(agg.surgePct, 50);
});

test('tierAggregate:缺 hook_score 的点按 0 计,不炸', () => {
  const agg = tierAggregate([point({ point_id: 'x' }), point({ point_id: 'y', hook_score: 80 })]);
  assert.equal(agg.total, 2);
  assert.equal(agg.counts.surge, 1);
  assert.equal(agg.counts.probe, 1);
  assert.equal(agg.surgePct, 50);
});

test('tierAggregate:空列表 → 全零与占比 0', () => {
  const agg = tierAggregate([]);
  assert.equal(agg.total, 0);
  assert.equal(agg.counts.surge, 0);
  assert.equal(agg.counts.steady, 0);
  assert.equal(agg.counts.probe, 0);
  assert.equal(agg.surgePct, 0);
});
