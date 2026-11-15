/**
 * W5.2 评分模型数据化(前端镜像)测试:权重拟合 + 加权评分纯函数。
 * 与产线 test_weight_model.py 同口径对账;运行:npx tsx --test src/utils/weight-model.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  WEIGHT_CTR_BASELINE,
  WEIGHT_MAX,
  WEIGHT_MIN,
  fitWeightTable,
  weightOf,
  weightedHookScore,
  type StructurePrior,
} from './weight-model.ts';

/** 逆袭先验(structures.json end_hook_preference 线性权重):reversal 1.0 / conflict 0.8 / suspense 0.6 / spectacle 0.4 / emotion 0.2 */
const NIXI_PRIOR: StructurePrior = {
  逆袭: { reversal: 1.0, conflict: 0.8, suspense: 0.6, spectacle: 0.4, emotion: 0.2 },
};

const sample = (hookType: string, ctr: number, spend: number) => ({ hookType, ctr, spend });

test('fitWeightTable:无样本 → 权重 = 结构先验(默认权重)', () => {
  const table = fitWeightTable('逆袭', NIXI_PRIOR, []);
  assert.equal(table.genre, '逆袭');
  assert.equal(table.samples, 0);
  assert.equal(table.weights.reversal, 1.0);
  assert.equal(table.weights.emotion, 0.2);
  assert.equal(table.perHook.reversal.mult, 1);
  assert.equal(table.perHook.reversal.samples, 0);
});

test('fitWeightTable:高 CTR 类型权重上浮、低 CTR 下压(乘数方向正确)', () => {
  const samples = [
    ...Array.from({ length: 12 }, () => sample('reversal', 3.0, 200)),
    ...Array.from({ length: 12 }, () => sample('emotion', 0.3, 200)),
  ];
  const table = fitWeightTable('逆袭', NIXI_PRIOR, samples);
  assert.equal(table.samples, 24);
  assert.ok(table.weights.reversal > NIXI_PRIOR.逆袭!.reversal!);
  assert.ok(table.weights.emotion < NIXI_PRIOR.逆袭!.emotion!);
  assert.ok(table.weights.reversal > table.weights.emotion);
  assert.ok(table.perHook.reversal.mult > 1);
  assert.ok(table.perHook.emotion.mult < 1);
});

test('fitWeightTable:小消耗样本向先验收缩(不冒进)', () => {
  const table = fitWeightTable('逆袭', NIXI_PRIOR, [sample('suspense', 3.0, 10)]);
  const prior = NIXI_PRIOR.逆袭!.suspense!; // 0.6
  assert.ok(Math.abs(table.weights.suspense - prior) < 0.05);
});

test('fitWeightTable:未知题材 → 先验全 0,权重钳在 WEIGHT_MIN 以上不至于归零', () => {
  const table = fitWeightTable('科幻机甲', NIXI_PRIOR, [
    sample('reversal', 3.0, 5000),
  ]);
  assert.equal(table.genre, '科幻机甲');
  // prior=0 → 0×mult=0 → 钳到 WEIGHT_MIN
  assert.equal(table.weights.reversal, WEIGHT_MIN);
});

test('fitWeightTable:CTR 异常值被钳位,权重不超 WEIGHT_MAX', () => {
  const table = fitWeightTable('逆袭', NIXI_PRIOR, [sample('spectacle', 99, 100000)]);
  assert.ok(table.weights.spectacle <= WEIGHT_MAX);
  const low = fitWeightTable('逆袭', NIXI_PRIOR, [sample('spectacle', 0.01, 100000)]);
  assert.ok(low.weights.spectacle >= WEIGHT_MIN);
});

test('fitWeightTable:坏样本(CTR/消耗非法)不计入', () => {
  const table = fitWeightTable('逆袭', NIXI_PRIOR, [
    sample('reversal', 0, 500),      // CTR 非法
    sample('reversal', 3, 0),        // 消耗 0
    sample('reversal', Number.NaN, 500),
    sample('reversal', 3, 500),      // 唯一有效
  ]);
  assert.equal(table.samples, 1);
  assert.equal(table.perHook.reversal.samples, 1);
});

test('weightedHookScore:规则分 × 权重,钳位 0-100', () => {
  assert.equal(weightedHookScore(80, 1.0), 80);
  assert.equal(weightedHookScore(80, 0.5), 40);
  assert.equal(weightedHookScore(80, 1.5), 100); // 120 → 钳 100
  assert.equal(weightedHookScore(0, 2.0), 0);
});

test('weightedHookScore:非法输入防御(坏分按 0、坏权重按 1)', () => {
  assert.equal(weightedHookScore(null, 1.0), 0);
  assert.equal(weightedHookScore(Number.NaN, 1.0), 0);
  assert.equal(weightedHookScore(80, null), 80);
  assert.equal(weightedHookScore(80, -3), 80);
});

test('weightOf:取类型权重;缺表/未知类型 → null', () => {
  const table = fitWeightTable('逆袭', NIXI_PRIOR, []);
  assert.equal(weightOf(table, 'reversal'), 1.0);
  assert.equal(weightOf(null, 'reversal'), null);
  assert.equal(weightOf(table, 'unknown'), null);
});

test('对账:与 Python weight_model 同输入同权重(CTR 2.4/消耗 300 单样本)', () => {
  // Python: ctrRatio=1.6, shrink=300/550≈0.5455, mult≈1.3273, prior 1.0 → 1.3273
  const table = fitWeightTable('逆袭', NIXI_PRIOR, [sample('reversal', 2.4, 300)]);
  assert.ok(Math.abs(table.perHook.reversal.shrink - 300 / 550) < 1e-3);
  assert.ok(Math.abs(table.weights.reversal - 1.3273) < 0.001);
  // 基准常量与 Python/前端既有口径一致
  assert.equal(WEIGHT_CTR_BASELINE, 1.5);
});
