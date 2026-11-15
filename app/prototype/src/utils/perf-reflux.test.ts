/**
 * W4.3 投放回流视图层测试:平台报表行 → 钩子点/素材行的真实数据列匹配。
 * 运行:npx tsx --test src/utils/perf-reflux.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { perfForPoint, attachPerf, type PerfRowLike } from './perf-reflux.ts';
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

const row = (patch: Partial<PerfRowLike>): PerfRowLike => ({
  name: 'E01_雨夜追凶',
  spend: 100,
  ctr: 3,
  conversions: 5,
  ...patch,
});

test('perfForPoint:点描述/理由命中素材名 → 返回该行', () => {
  const rows = [row({ name: 'E01_雨夜追凶' }), row({ name: 'E02_天台对峙' })];
  const p = point({ description: 'E01_雨夜追凶 的开场悬念' });
  const hit = perfForPoint(p, rows);
  assert.ok(hit);
  assert.equal(hit.name, 'E01_雨夜追凶');
  assert.equal(hit.spend, 100);
});

test('perfForPoint:无匹配/无数据 → null(梯队卡如实不显示数据列)', () => {
  assert.equal(perfForPoint(point({ description: '没有匹配的描述' }), [row({})]), null);
  assert.equal(perfForPoint(point({}), []), null);
  assert.equal(perfForPoint(point({}), null as unknown as PerfRowLike[]), null);
});

test('attachPerf:逐点挂真实数据列;多素材命中取消耗最高的一行', () => {
  const rows = [
    row({ name: 'E01_雨夜追凶', spend: 100, ctr: 3, conversions: 5 }),
    row({ name: '雨夜追凶2', spend: 900, ctr: 5, conversions: 40 }),
  ];
  const p = point({ description: '雨夜追凶 系列钩子' });
  const attached = attachPerf([p], rows);
  assert.equal(attached.length, 1);
  assert.ok(attached[0].perf);
  assert.equal(attached[0].perf.spend, 900);
  assert.equal(attached[0].perf.ctr, 5);
});

test('attachPerf:部分命中——没匹配的点 perf 为 null,不污染其他行', () => {
  const rows = [row({ name: 'E02_天台对峙' })];
  const points = [point({ point_id: 'a', description: 'E02_天台对峙 反转' }), point({ point_id: 'b', description: '无匹配' })];
  const attached = attachPerf(points, rows);
  assert.ok(attached[0].perf);
  assert.equal(attached[1].perf, null);
});
