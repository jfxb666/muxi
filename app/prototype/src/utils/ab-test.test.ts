/**
 * W5.4 A/B 实验对比(纯函数)测试：同剧多变体按实验组聚合 → CTR 差异 + 简单 t 检验置信区间。
 * 口径：
 * - 变体按「实验组」聚合：variantLabel 后缀(-V1..-V12)或显式 group 字段;无分组不编造;
 * - 每组聚合：条数/总消耗/加权 CTR/总转化;
 * - 两组对比：CTR 差值 = 组A − 组B(基准);
 * - Welch t 检验：以每行 ctr 为样本(消耗为权重不做加权 t,保守用行样本),给 t 值/自由度/p 近似/95% CI;
 * - 样本不足(<2 行/方差 0)如实返回可判定=false,不编造显著性。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  groupOfRow,
  aggregateGroups,
  compareGroups,
  welchTTest,
  type AbRowLike,
} from './ab-test';

const row = (name: string, ctr: number, spend = 100, conversions = 0): AbRowLike => ({
  name,
  ctr,
  spend,
  conversions,
});

test('groupOfRow: variantLabel -V2 → V2;显式 group 优先;无名/无标 → other', () => {
  assert.equal(groupOfRow(row('剧一-V2 雨夜', 2)), 'V2');
  assert.equal(groupOfRow({ ...row('剧一 雨夜', 2), group: 'B 组' }), 'B 组');
  assert.equal(groupOfRow(row('素素材01', 2)), 'other');
  assert.equal(groupOfRow(row('', 2)), 'other');
  assert.equal(groupOfRow(null), 'other');
});

test('aggregateGroups: 按组聚合条数/消耗/加权CTR/转化', () => {
  const rows: AbRowLike[] = [
    { ...row('剧-V1 a', 2, 100, 10), group: 'V1' },
    { ...row('剧-V1 b', 4, 300, 20), group: 'V1' },
    { ...row('剧-V2 a', 1, 200, 5), group: 'V2' },
  ];
  const result = aggregateGroups(rows);
  assert.equal(result.groups.length, 2);
  const v1 = result.groups.find((g) => g.group === 'V1')!;
  assert.equal(v1.count, 2);
  assert.equal(v1.spend, 400);
  // 加权 CTR = (2*100 + 4*300) / 400 = 3.5
  assert.equal(v1.ctr, 3.5);
  assert.equal(v1.conversions, 30);
  const v2 = result.groups.find((g) => g.group === 'V2')!;
  assert.equal(v2.ctr, 1);
  // 未分组行不进组,但计入 ungrouped
  assert.equal(result.ungrouped, 0);
});

test('aggregateGroups: 无分组标记的行走 other 组,不混入有组数据', () => {
  const rows: AbRowLike[] = [
    { ...row('剧-V1 a', 2, 100), group: 'V1' },
    row('无组素材', 9, 100),
  ];
  const result = aggregateGroups(rows);
  const other = result.groups.find((g) => g.group === 'other')!;
  assert.equal(other.count, 1);
  assert.equal(other.ctr, 9);
  assert.equal(result.groups.length, 2);
});

test('welchTTest: 方向与区间合理(高 CTR 组显著优于低 CTR 组)', () => {
  // A 组 CTR 明显高
  const a = [3.0, 3.2, 2.8, 3.1, 2.9].map((ctr, i) => row(`A${i}`, ctr));
  const b = [1.0, 1.2, 0.8, 1.1, 0.9].map((ctr, i) => row(`B${i}`, ctr));
  const result = welchTTest(a, b);
  assert.ok(result, '样本充足应可判定');
  assert.ok(result!.t > 0, 'A−B 应为正');
  assert.ok(result!.p < 0.05, '差异明显,p 应 <0.05');
  assert.ok(result!.ciLow > 0, '95% CI 下界 >0(显著优于)');
  assert.ok(result!.ciHigh > result!.ciLow);
});

test('welchTTest: 样本不足/零方差 → 可判定=false 不编造', () => {
  assert.equal(welchTTest([row('a', 2)], [row('b', 1)]), null, '单行样本不足');
  const same = [row('a1', 2), row('a2', 2), row('a3', 2)];
  const result = welchTTest(same, [row('b1', 2), row('b2', 2)]);
  assert.equal(result, null, '零方差不可判定');
  assert.equal(welchTTest([], []), null, '空输入');
});

test('compareGroups: 输出组摘要+差异+t检验,单组/空组如实', () => {
  const rows: AbRowLike[] = [
    { ...row('剧-V1 a', 3.0, 100, 5), group: 'V1' },
    { ...row('剧-V1 b', 3.2, 100, 6), group: 'V1' },
    { ...row('剧-V2 a', 1.0, 100, 2), group: 'V2' },
    { ...row('剧-V2 b', 1.2, 100, 1), group: 'V2' },
  ];
  const result = compareGroups(rows);
  assert.equal(result.groups.length, 2);
  const v1 = result.groups.find((g) => g.group === 'V1')!;
  const v2 = result.groups.find((g) => g.group === 'V2')!;
  assert.ok(v1.ctr > v2.ctr);
  assert.ok(result.comparison, '两组都有 ≥2 行应给出对比');
  assert.equal(result.comparison!.a, 'V1');
  assert.equal(result.comparison!.b, 'V2');
  assert.ok(result.comparison!.diff > 0);
  assert.ok(result.comparison!.test.p < 0.05);
  assert.ok(result.comparison!.significant);

  // 单组 → 无对比,可判定 false
  const single = compareGroups([{ ...row('x', 2, 100), group: 'V1' }]);
  assert.equal(single.comparison, null);
  assert.equal(single.groups.length, 1);
});
