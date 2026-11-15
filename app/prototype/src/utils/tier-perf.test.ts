/**
 * W4.4 回流评分接入排序——消费侧纯逻辑测试:
 * 钩子点 + 平台回流行 → 回流加权分重排梯队(可开关,默认开);
 * 无回流数据的点保持规则分;带回流列的卡片按真实消耗/CTR 浮动。
 * 运行:npx tsx --test src/utils/tier-perf.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankPointsWithPerf, tierOfScoreWithPerf } from './tier-perf.ts';
import type { AiPoint } from '../desktop/bridge';
import type { PerfRowLike } from './perf-reflux.ts';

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

const row = (patch: Partial<PerfRowLike>): PerfRowLike => ({
  name: 'E01_雨夜追凶',
  spend: 100,
  ctr: 3,
  conversions: 5,
  ...patch,
});

test('tierOfScoreWithPerf:有回流 → 按回流加权分归档;无回流 → 规则分', () => {
  const rows = [row({ name: 'E01_雨夜追凶', spend: 5000, ctr: 4.5, conversions: 30 })];
  const hit = point({ point_id: 'hit', description: 'E01_雨夜追凶 钩子', hook_score: 60 });
  const miss = point({ point_id: 'miss', description: '没有匹配', hook_score: 60 });
  // 命中:高 CTR 拉到冲量
  assert.equal(tierOfScoreWithPerf(hit, rows), 'surge');
  // 未命中:保持规则分(稳健)
  assert.equal(tierOfScoreWithPerf(miss, rows), 'steady');
  // 无回流数据:保持规则分
  assert.equal(tierOfScoreWithPerf(hit, []), 'steady');
  assert.equal(tierOfScoreWithPerf(hit, null), 'steady');
});

test('tierOfScoreWithPerf:开关关闭 → 一律规则分(回流不参与)', () => {
  const rows = [row({ name: 'E01_雨夜追凶', spend: 5000, ctr: 4.5, conversions: 30 })];
  const hit = point({ description: 'E01_雨夜追凶 钩子', hook_score: 60 });
  assert.equal(tierOfScoreWithPerf(hit, rows, { enabled: false }), 'steady');
  // 默认开
  assert.equal(tierOfScoreWithPerf(hit, rows), 'surge');
});

test('rankPointsWithPerf:同档内按回流加权分降序;无回流按规则分', () => {
  const rows = [
    row({ name: 'E01_雨夜追凶', spend: 5000, ctr: 4.5, conversions: 30 }),
    row({ name: 'E02_天台对峙', spend: 5000, ctr: 0.3, conversions: 1 }),
  ];
  const points: AiPoint[] = [
    point({ point_id: 'a', description: 'E01_雨夜追凶', hook_score: 60 }), // 加权→冲量
    point({ point_id: 'b', description: 'E02_天台对峙', hook_score: 70 }), // 加权→下压
    point({ point_id: 'c', description: '无匹配', hook_score: 65 }), // 规则分→稳健
  ];
  const ranked = rankPointsWithPerf(points, rows);
  // a 上探冲量档,b 下压测试档,c 稳健
  const byId = new Map(ranked.map((entry) => [entry.point.point_id, entry]));
  assert.equal(byId.get('a')?.tier, 'surge');
  assert.equal(byId.get('b')?.tier, 'probe');
  assert.equal(byId.get('c')?.tier, 'steady');
  assert.ok(byId.get('a')?.perf);
  assert.equal(byId.get('b')?.perf?.ctr, 0.3);
  assert.equal(byId.get('c')?.perf, null);
});

test('rankPointsWithPerf:不改入参点对象(纯函数)', () => {
  const rows = [row({})];
  const p = point({ description: 'E01_雨夜追凶', hook_score: 60 });
  const snapshot = { ...p };
  rankPointsWithPerf([p], rows);
  assert.deepEqual(p, snapshot);
});

test('rankPointsWithPerf:开关关闭 → 全按规则分档,perf 列仍挂上(展示不丢)', () => {
  const rows = [row({ name: 'E01_雨夜追凶', spend: 5000, ctr: 4.5, conversions: 30 })];
  const hit = point({ description: 'E01_雨夜追凶', hook_score: 60 });
  const ranked = rankPointsWithPerf([hit], rows, { enabled: false });
  assert.equal(ranked[0].tier, 'steady');
  assert.ok(ranked[0].perf);
  assert.equal(ranked[0].perf.spend, 5000);
});

test('rankPointsWithPerf:高光点不参与梯队排序', () => {
  const rows = [row({})];
  const hl = point({ point_id: 'hl', type: 'highlight', description: 'E01_雨夜追凶' });
  const ranked = rankPointsWithPerf([hl], rows);
  assert.equal(ranked.length, 0);
});
