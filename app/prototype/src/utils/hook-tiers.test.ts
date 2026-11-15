/**
 * W2.4 三梯队纯逻辑测试:强度分→梯队归档 / 组合梯队破平 / 排序 / 分布计数。
 * 运行:npx tsx --test src/utils/hook-tiers.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TIER_META,
  TIER_ORDER,
  TIER_STEADY_MIN,
  TIER_SURGE_MIN,
  comboTier,
  perfLiftedScore,
  perfWeightedTierScore,
  sortByTier,
  tierCounts,
  tierCountsFromPoints,
  tierMeta,
  tierOfScore,
} from './hook-tiers.ts';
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

test('阈值常量:75 冲量线 / 55 稳健线', () => {
  assert.equal(TIER_SURGE_MIN, 75);
  assert.equal(TIER_STEADY_MIN, 55);
});

test('tierOfScore:score≥75→冲量;55-74→稳健;<55→测试', () => {
  assert.equal(tierOfScore(75), 'surge');
  assert.equal(tierOfScore(92), 'surge');
  assert.equal(tierOfScore(74), 'steady');
  assert.equal(tierOfScore(55), 'steady');
  assert.equal(tierOfScore(54), 'probe');
  assert.equal(tierOfScore(0), 'probe');
});

test('tierOfScore:越界收敛与缺省防御', () => {
  assert.equal(tierOfScore(120), 'surge');
  assert.equal(tierOfScore(-5), 'probe');
  assert.equal(tierOfScore(null), 'probe');
  assert.equal(tierOfScore(undefined), 'probe');
  assert.equal(tierOfScore(Number.NaN), 'probe');
});

test('comboTier:结尾分定档;结尾测试档时开头钩子分可抬到稳健', () => {
  // 结尾冲量 → 冲量,不受开头影响
  assert.equal(comboTier({ endHookScore: 80, startHookScore: 0 }), 'surge');
  // 结尾稳健 → 稳健
  assert.equal(comboTier({ endHookScore: 60, startHookScore: 0 }), 'steady');
  // 结尾测试 + 开头冲量 → 稳健(开头钩子分优先破平)
  assert.equal(comboTier({ endHookScore: 40, startHookScore: 90 }), 'steady');
  // 结尾测试 + 开头稳健 → 稳健
  assert.equal(comboTier({ endHookScore: 40, startHookScore: 60 }), 'steady');
  // 结尾测试 + 开头测试 → 测试
  assert.equal(comboTier({ endHookScore: 40, startHookScore: 30 }), 'probe');
  // 缺省字段按 0
  assert.equal(comboTier({}), 'probe');
});

test('tierMeta:三梯队中文标签与语义类名', () => {
  assert.equal(tierMeta('surge').label, '冲量');
  assert.equal(tierMeta('steady').label, '稳健');
  assert.equal(tierMeta('probe').label, '测试');
  assert.match(TIER_META.surge.className, /brand-primary/);
  assert.match(TIER_META.steady.className, /type-hook/);
  assert.match(TIER_META.probe.className, /status-warning/);
});

test('sortByTier:冲量→稳健→测试,同梯队保持原序(稳定排序)', () => {
  const list = [
    { no: 1, tier: 'probe' as const },
    { no: 2, tier: 'surge' as const },
    { no: 3, tier: 'probe' as const },
    { no: 4, tier: 'steady' as const },
    { no: 5, tier: 'surge' as const },
  ];
  assert.deepEqual(
    sortByTier(list).map((x) => x.no),
    [2, 5, 4, 1, 3],
  );
  // 不改入参
  assert.equal(list[0].no, 1);
});

test('TIER_ORDER:冲量 < 稳健 < 测试', () => {
  assert.ok(TIER_ORDER.surge < TIER_ORDER.steady);
  assert.ok(TIER_ORDER.steady < TIER_ORDER.probe);
});

test('tierCounts:三档补零计数', () => {
  const list = [
    { tier: 'surge' as const },
    { tier: 'surge' as const },
    { tier: 'probe' as const },
  ];
  assert.deepEqual(tierCounts(list), { surge: 2, steady: 0, probe: 1 });
  assert.deepEqual(tierCounts([]), { surge: 0, steady: 0, probe: 0 });
});

test('tierCountsFromPoints:只统计钩子点,按 hook_score 归档', () => {
  const points = [
    point({ point_id: 'h1', type: 'hook', hook_score: 90 }),
    point({ point_id: 'h2', type: 'hook', hook_score: 60 }),
    point({ point_id: 'h3', type: 'hook' }), // 缺省 0 → 测试
    point({ point_id: 'hl', type: 'highlight', hook_score: 95 }), // 高光不计
  ];
  assert.deepEqual(tierCountsFromPoints(points), { surge: 1, steady: 1, probe: 1 });
});

// ── W4.4 回流评分接入排序 ────────────────────────────────────────────────

test('perfLiftedScore:CTR 越高加得越多;ctr≤0/非法 → 不加成', () => {
  // 3% CTR(基准 1.5% 的 2 倍)→ +20×(2-1)=+20,70→90
  assert.equal(perfLiftedScore(70, 3), 90);
  // 低 CTR(0.75% = 基准一半)→ +20×(0.5-1)=-10,70→60
  assert.equal(perfLiftedScore(70, 0.75), 60);
  // 基准 CTR → 原分
  assert.equal(perfLiftedScore(70, 1.5), 70);
  // 非法/零 CTR → 原分
  assert.equal(perfLiftedScore(70, 0), 70);
  assert.equal(perfLiftedScore(70, Number.NaN), 70);
});

test('perfLiftedScore:结果钳位 0-100', () => {
  assert.equal(perfLiftedScore(95, 6), 100); // 95+20×(6/1.5-1)=95+60 → 100
  assert.equal(perfLiftedScore(5, 0.1), 0); // 5+20×(0.067-1)≈-13.7 → 0
});

test('perfWeightedTierScore:消耗越大越信回流;无消耗退回规则分', () => {
  const base = 60;
  const perf = { name: 'E01', spend: 1000, ctr: 3, conversions: 10 };
  // 大消耗:回流主导(置信 0.8:0.8×lifted + 0.2×rule)
  const big = perfWeightedTierScore(base, perf, 1000);
  const lifted = perfLiftedScore(base, 3); // 60+20=80
  assert.equal(big, Math.round(0.8 * lifted + 0.2 * base));
  // 小消耗(5 元):置信 ~0.02,基本信规则分(±1 分内)
  assert.ok(Math.abs(perfWeightedTierScore(base, { ...perf, spend: 5 }, 5) - base) <= 1);
  // 无回流 → 规则分
  assert.equal(perfWeightedTierScore(base, null, 1000), base);
  // 总消耗 0 → 置信 0 → 规则分
  assert.equal(perfWeightedTierScore(base, perf, 0), base);
});

test('perfWeightedTierScore:高 CTR 拉动梯队上浮、低 CTR 下压(真实表现浮动)', () => {
  // 规则分 60(稳健),高 CTR + 大消耗 → 上探冲量
  const up = perfWeightedTierScore(60, { name: 'A', spend: 5000, ctr: 4.5, conversions: 30 }, 5000);
  assert.ok(up >= 75, `期望上探冲量档,实际 ${up}`);
  assert.equal(tierOfScore(up), 'surge');
  // 规则分 70(稳健),低 CTR + 大消耗 → 下压测试档
  const down = perfWeightedTierScore(70, { name: 'B', spend: 5000, ctr: 0.3, conversions: 0 }, 5000);
  assert.equal(tierOfScore(down), 'probe');
  // 无回流数据 → 保持规则分档(验收:无数据保持规则分)
  assert.equal(tierOfScore(perfWeightedTierScore(70, null, 5000)), 'steady');
});
