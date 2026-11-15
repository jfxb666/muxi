/**
 * 变体工厂测试（W3.2，测试先行）：
 * 1 剧情点 × 3 开头 × 2 结尾 → 6 变体，命名 -V1..-V6；时序防查重；总上限 12。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AiPoint, ComboItem } from '../desktop/bridge';
import {
  VARIANT_LIMIT,
  VARIANT_MAX_ENDINGS,
  VARIANT_MAX_OPENINGS,
  generateVariants,
  pickEndings,
  pickOpenings,
  seedFromPoint,
  variantLabelOf,
  type VariantSeed,
} from './variant-factory';

const base: ComboItem = {
  no: 3,
  startMs: 60_000,
  endMs: 270_000,
  startEpisode: 1,
  endEpisode: 1,
  openType: 'highlight',
  endType: 'hook',
  narration: '他抬起头,天变了。',
  startHookScore: 70,
  endHookScore: 66,
  endingHook: 'suspense',
  goldenOpen: false,
};

const seed = (patch: Partial<VariantSeed>): VariantSeed => ({
  pointId: 'P1',
  episode: 1,
  startMs: 10_000,
  endMs: 14_000,
  hookScore: 80,
  hookType: 'conflict',
  ...patch,
});

const point = (patch: Partial<AiPoint>): AiPoint => ({
  point_id: 'P1',
  episode: 1,
  sub_index: 1,
  start_ms: 10_000,
  end_ms: 14_000,
  type: 'hook',
  score: 0.8,
  description: '测试钩子',
  tag: '悬念',
  hook_score: 80,
  ...patch,
});

test('常量：上限 12、开头取 3、结尾取 2', () => {
  assert.equal(VARIANT_LIMIT, 12);
  assert.equal(VARIANT_MAX_OPENINGS, 3);
  assert.equal(VARIANT_MAX_ENDINGS, 2);
});

test('1 剧情点 × 3 开头 × 2 结尾 → 6 变体', () => {
  const openings = [
    seed({ pointId: 'O1', startMs: 10_000, endMs: 20_000, hookScore: 80 }),
    seed({ pointId: 'O2', startMs: 20_000, endMs: 30_000, hookScore: 90 }),
    seed({ pointId: 'O3', startMs: 30_000, endMs: 40_000, hookScore: 70 }),
  ];
  const endings = [seed({ pointId: 'E1', endMs: 100_000, hookScore: 60 }), seed({ pointId: 'E2', endMs: 200_000, hookScore: 75 })];
  const variants = generateVariants({ base, openings, endings });
  assert.equal(variants.length, 6);
});

test('命名 -V1..-V6，按开头主序（开头分高在前）排列', () => {
  const openings = [seed({ pointId: 'O1', startMs: 10_000, hookScore: 80 }), seed({ pointId: 'O2', startMs: 20_000, hookScore: 90 }), seed({ pointId: 'O3', startMs: 30_000, hookScore: 70 })];
  const endings = [seed({ pointId: 'E1', endMs: 100_000, hookScore: 60 }), seed({ pointId: 'E2', endMs: 200_000, hookScore: 75 })];
  const variants = generateVariants({ base, openings, endings });
  assert.deepEqual(
    variants.map((v) => v.variantLabel),
    ['-V1', '-V2', '-V3', '-V4', '-V5', '-V6'],
  );
  // V1 = 最高分开头 × 最高分结尾
  assert.equal(variants[0].startMs, 20_000);
  assert.equal(variants[0].endMs, 200_000);
  // V2 = 同开头换结尾
  assert.equal(variants[1].startMs, 20_000);
  assert.equal(variants[1].endMs, 100_000);
});

test('变体继承剧情点旁白；endType=hook；goldenOpen=true；variantOf=base.no', () => {
  const variants = generateVariants({
    base,
    openings: [seed({ pointId: 'O1' })],
    endings: [seed({ pointId: 'E1' })],
  });
  assert.equal(variants.length, 1);
  assert.equal(variants[0].narration, base.narration);
  assert.equal(variants[0].endType, 'hook');
  assert.equal(variants[0].goldenOpen, true);
  assert.equal(variants[0].variantOf, base.no);
  assert.equal(variants[0].openType, base.openType);
});

test('强度分与结尾钩子类型来自候选点', () => {
  const variants = generateVariants({
    base,
    openings: [seed({ pointId: 'O1', hookScore: 88, hookType: 'suspense' })],
    endings: [seed({ pointId: 'E1', hookScore: 92, hookType: 'conflict' })],
  });
  assert.equal(variants[0].startHookScore, 88);
  assert.equal(variants[0].endHookScore, 92);
  assert.equal(variants[0].endingHook, 'conflict');
});

test('变体序号从 existing 最大 no+1 连续编号', () => {
  const existing: ComboItem[] = [base, { ...base, no: 7 }];
  const variants = generateVariants({
    base,
    openings: [seed({ pointId: 'O1', startMs: 10_000, endMs: 20_000 }), seed({ pointId: 'O2', startMs: 20_000, endMs: 30_000 })],
    endings: [seed({ pointId: 'E1', endMs: 100_000 }), seed({ pointId: 'E2', endMs: 200_000 })],
    existing,
  });
  assert.deepEqual(
    variants.map((v) => v.no),
    [8, 9, 10, 11],
  );
});

test('防查重：与 existing 时序相同的候选被跳过', () => {
  const existing: ComboItem[] = [{ ...base, no: 9, startMs: 20_000, endMs: 200_000, startEpisode: 1, endEpisode: 1 }];
  const variants = generateVariants({
    base,
    openings: [seed({ pointId: 'O1', startMs: 10_000 }), seed({ pointId: 'O2', startMs: 20_000 })],
    endings: [seed({ pointId: 'E1', endMs: 100_000 }), seed({ pointId: 'E2', endMs: 200_000 })],
    existing,
  });
  assert.equal(variants.length, 3);
  assert.deepEqual(
    variants.map((v) => v.variantLabel),
    ['-V1', '-V2', '-V3'],
  );
});

test('防查重：与 base 自身时序相同的变体不重复入队', () => {
  const variants = generateVariants({
    base,
    openings: [seed({ pointId: 'O1', startMs: base.startMs })],
    endings: [seed({ pointId: 'E1', endMs: base.endMs })],
    existing: [base],
  });
  assert.equal(variants.length, 0);
});

test('防查重：候选内部重复（同一开头出现两次）不重复生成', () => {
  const same = seed({ pointId: 'O1', startMs: 10_000, endMs: 20_000 });
  const variants = generateVariants({
    base,
    openings: [same, { ...same }],
    endings: [seed({ pointId: 'E1', endMs: 100_000 }), seed({ pointId: 'E2', endMs: 200_000 })],
  });
  assert.equal(variants.length, 2);
});

test('上限 12：4 开头 × 4 结尾 = 16 候选 → 只出 12 变体', () => {
  const openings = Array.from({ length: 4 }, (_, i) => seed({ pointId: `O${i + 1}`, startMs: (i + 1) * 10_000, endMs: (i + 1) * 10_000 + 5_000, hookScore: 90 - i }));
  const endings = Array.from({ length: 4 }, (_, i) => seed({ pointId: `E${i + 1}`, endMs: 100_000 + i * 10_000, hookScore: 80 - i }));
  const variants = generateVariants({ base, openings, endings });
  assert.equal(variants.length, 12);
  assert.deepEqual(
    variants.map((v) => v.variantLabel),
    Array.from({ length: 12 }, (_, i) => `-V${i + 1}`),
  );
});

test('开头/结尾候选按 hook_score 降序取前 3/前 2（pickOpenings/pickEndings）', () => {
  const openingPoints: AiPoint[] = [
    point({ point_id: 'O1', hook_score: 50 }),
    point({ point_id: 'O2', hook_score: 90 }),
    point({ point_id: 'O3', hook_score: 70 }),
    point({ point_id: 'O4', hook_score: 85 }),
    point({ point_id: 'O5', hook_score: 60 }),
  ];
  const endingPoints: AiPoint[] = [
    point({ point_id: 'E1', hook_score: 40 }),
    point({ point_id: 'E2', hook_score: 95 }),
    point({ point_id: 'E3', hook_score: 60 }),
  ];
  const openings = pickOpenings(openingPoints);
  const endings = pickEndings(endingPoints);
  assert.deepEqual(
    openings.map((p) => p.pointId),
    ['O2', 'O4', 'O3'],
  );
  assert.deepEqual(
    endings.map((p) => p.pointId),
    ['E2', 'E3'],
  );
});

test('无效窗口跳过：同集结尾不晚于开头起点的组合不生成', () => {
  const variants = generateVariants({
    base,
    openings: [seed({ pointId: 'O1', startMs: 10_000, endMs: 20_000 })],
    endings: [
      seed({ pointId: 'E1', endMs: 5_000, hookScore: 90 }),
      seed({ pointId: 'E2', endMs: 10_000, hookScore: 80 }),
      seed({ pointId: 'E3', endMs: 100_000, hookScore: 60 }),
      seed({ pointId: 'E4', endMs: 200_000, hookScore: 50 }),
    ],
  });
  // E1/E2 分高但窗口无效被跳过；E3/E4 有效 → 2 变体
  assert.equal(variants.length, 2);
  assert.deepEqual(
    variants.map((v) => v.endMs),
    [100_000, 200_000],
  );
});

test('跨集变体：结尾集号晚于开头集号时有效，各取各自集号', () => {
  const variants = generateVariants({
    base,
    openings: [seed({ pointId: 'O1', episode: 1, startMs: 10_000 })],
    endings: [seed({ pointId: 'E1', episode: 2, endMs: 5_000 })],
  });
  assert.equal(variants.length, 1);
  assert.equal(variants[0].startEpisode, 1);
  assert.equal(variants[0].endEpisode, 2);
});

test('开头或结尾为空 → 空数组', () => {
  assert.deepEqual(generateVariants({ base, openings: [], endings: [seed({})] }), []);
  assert.deepEqual(generateVariants({ base, openings: [seed({})], endings: [] }), []);
});

test('limit 收敛：limit=0 不产出；负数按 0 处理', () => {
  const input = { base, openings: [seed({})], endings: [seed({ pointId: 'E1', endMs: 100_000 })] };
  assert.equal(generateVariants({ ...input, limit: 0 }).length, 0);
  assert.equal(generateVariants({ ...input, limit: -3 }).length, 0);
});

test('纯函数：不改 base/openings/endings/existing', () => {
  const openings = [seed({ pointId: 'O1', hookScore: 50 }), seed({ pointId: 'O2', startMs: 20_000, hookScore: 90 })];
  const endings = [seed({ pointId: 'E1', endMs: 100_000, hookScore: 40 }), seed({ pointId: 'E2', endMs: 200_000, hookScore: 95 })];
  const existing: ComboItem[] = [base];
  const baseCopy = structuredClone(base);
  const openingsCopy = structuredClone(openings);
  const endingsCopy = structuredClone(endings);
  const existingCopy = structuredClone(existing);
  generateVariants({ base, openings, endings, existing });
  assert.deepEqual(base, baseCopy);
  assert.deepEqual(openings, openingsCopy);
  assert.deepEqual(endings, endingsCopy);
  assert.deepEqual(existing, existingCopy);
});

test('pickOpenings：优先 role_use=opening，再按强度分降序，默认取 3', () => {
  const points: AiPoint[] = [
    point({ point_id: 'A', hook_score: 95 }),
    point({ point_id: 'B', hook_score: 80, role_use: 'opening' }),
    point({ point_id: 'C', hook_score: 85 }),
    point({ point_id: 'D', hook_score: 70, role_use: 'opening' }),
    point({ point_id: 'H', type: 'highlight', hook_score: 99 }),
  ];
  const picked = pickOpenings(points);
  assert.deepEqual(
    picked.map((p) => p.pointId),
    ['B', 'D', 'A'],
  );
  assert.equal(picked.length, 3);
});

test('pickEndings：优先 role_use=ending，再按强度分降序，默认取 2', () => {
  const points: AiPoint[] = [
    point({ point_id: 'A', hook_score: 95 }),
    point({ point_id: 'B', hook_score: 60, role_use: 'ending' }),
    point({ point_id: 'C', hook_score: 85, role_use: 'ending' }),
    point({ point_id: 'D', hook_score: 70 }),
  ];
  const picked = pickEndings(points);
  assert.deepEqual(
    picked.map((p) => p.pointId),
    ['C', 'B'],
  );
});

test('pickOpenings/pickEndings 不修改入参顺序', () => {
  const points: AiPoint[] = [point({ point_id: 'A', hook_score: 95 }), point({ point_id: 'B', hook_score: 60 })];
  pickOpenings(points);
  pickEndings(points);
  assert.equal(points[0].point_id, 'A');
  assert.equal(points[1].point_id, 'B');
});

test('seedFromPoint：AiPoint → VariantSeed 字段映射', () => {
  const p = point({ point_id: 'P9', episode: 2, start_ms: 12_300, end_ms: 15_600, hook_score: 77, hook_type: 'suspense' });
  const s = seedFromPoint(p);
  assert.deepEqual(s, { pointId: 'P9', episode: 2, startMs: 12_300, endMs: 15_600, hookScore: 77, hookType: 'suspense' });
});

test('variantLabelOf：变体返回标签，普通组合返回 null', () => {
  const variants = generateVariants({ base, openings: [seed({ pointId: 'O1' })], endings: [seed({ pointId: 'E1', endMs: 100_000 })] });
  assert.equal(variantLabelOf(variants[0]), '-V1');
  assert.equal(variantLabelOf(base), null);
});
