/**
 * W3.4 成片工位升级:组合表格视图纯逻辑测试(测试先行)。
 * 运行:npx tsx --test src/utils/combo-table.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ComboItem } from '../desktop/bridge';
import {
  batchDigest,
  composeTableRows,
  coverFramePlan,
  episodeLabel,
  formatDuration,
  frameKey,
  toTableRow,
} from './combo-table';

const combo = (patch: Partial<ComboItem>): ComboItem => ({
  no: 1,
  startMs: 0,
  endMs: 210_000,
  startEpisode: 1,
  endEpisode: 1,
  openType: 'highlight',
  endType: 'hook',
  ...patch,
});

test('formatDuration:ms → m:ss,负值收敛 0:00', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65_000), '1:05');
  assert.equal(formatDuration(210_000), '3:30');
  assert.equal(formatDuration(-5), '0:00');
});

test('episodeLabel:同集 E3;跨集 E3-E5', () => {
  assert.equal(episodeLabel({ startEpisode: 3, endEpisode: 3 }), 'E3');
  assert.equal(episodeLabel({ startEpisode: 3, endEpisode: 5 }), 'E3-E5');
});

test('toTableRow:预计算梯队/时长/变体/旁白字段', () => {
  const row = toTableRow(combo({
    no: 7,
    startEpisode: 2,
    endEpisode: 4,
    endMs: 90_000,
    endHookScore: 80,
    narration: '他抬起头,天变了。',
    variantLabel: '-V2',
    goldenOpen: true,
  }));
  assert.equal(row.no, 7);
  assert.equal(row.episodes, 'E2-E4');
  assert.equal(row.durationText, '1:30');
  assert.equal(row.tier, 'surge');
  assert.equal(row.tierLabel, '冲量');
  assert.equal(row.variantLabel, '-V2');
  assert.equal(row.narration, '他抬起头,天变了。');
  assert.equal(row.goldenOpen, true);
  assert.equal(row.endingHook, false);
});

test('rowMatchesKeyword:序号/分集/旁白/变体命中', () => {
  const row = toTableRow(combo({ no: 12, startEpisode: 3, endEpisode: 5, narration: '雨夜追凶', variantLabel: '-V3' }));
  assert.equal(rowMatchesKeywordCase(row, '#12'), true);
  assert.equal(rowMatchesKeywordCase(row, 'e3'), true);
  assert.equal(rowMatchesKeywordCase(row, '追凶'), true);
  assert.equal(rowMatchesKeywordCase(row, '-v3'), true);
  assert.equal(rowMatchesKeywordCase(row, '不存在'), false);
  // 空词全过
  assert.equal(rowMatchesKeywordCase(row, ''), true);
  assert.equal(rowMatchesKeywordCase(row, '   '), true);
});

function rowMatchesKeywordCase(row: ReturnType<typeof toTableRow>, kw: string): boolean {
  // 直接引内部实现同口径:通过 composeTableRows 单行验证
  const rows = composeTableRows([row.item], { search: kw, filter: 'all', sort: 'default', order: [] });
  return rows.length === 1;
}

test('composeTableRows:筛选 hook/original/variant', () => {
  const combos = [
    combo({ no: 1, endType: 'hook' }),
    combo({ no: 2, endType: 'original' }),
    combo({ no: 3, endType: 'hook', variantLabel: '-V1', variantOf: 1 }),
  ];
  const all = composeTableRows(combos, { search: '', filter: 'all', sort: 'default', order: [] });
  assert.equal(all.length, 3);
  const hooks = composeTableRows(combos, { search: '', filter: 'hook', sort: 'default', order: [] });
  assert.deepEqual(hooks.map((r) => r.no), [1, 3]);
  const originals = composeTableRows(combos, { search: '', filter: 'original', sort: 'default', order: [] });
  assert.deepEqual(originals.map((r) => r.no), [2]);
  const variants = composeTableRows(combos, { search: '', filter: 'variant', sort: 'default', order: [] });
  assert.deepEqual(variants.map((r) => r.no), [3]);
});

test('composeTableRows:排序 default/duration-desc/episode-asc/tier', () => {
  const combos = [
    combo({ no: 1, endMs: 60_000, startEpisode: 2, endHookScore: 40 }),
    combo({ no: 2, endMs: 300_000, startEpisode: 1, endHookScore: 90 }),
    combo({ no: 3, endMs: 180_000, startEpisode: 3, endHookScore: 60 }),
  ];
  const byDefault = composeTableRows(combos, { search: '', filter: 'all', sort: 'default', order: [] });
  assert.deepEqual(byDefault.map((r) => r.no), [1, 2, 3]);
  const byDuration = composeTableRows(combos, { search: '', filter: 'all', sort: 'duration-desc', order: [] });
  assert.deepEqual(byDuration.map((r) => r.no), [2, 3, 1]);
  const byEpisode = composeTableRows(combos, { search: '', filter: 'all', sort: 'episode-asc', order: [] });
  assert.deepEqual(byEpisode.map((r) => r.no), [2, 1, 3]);
  const byTier = composeTableRows(combos, { search: '', filter: 'all', sort: 'tier', order: [] });
  // 冲量(2,90分) → 稳健(3,60分) → 测试(1,40分)
  assert.deepEqual(byTier.map((r) => r.no), [2, 3, 1]);
  // 不改入参
  assert.equal(combos[0].no, 1);
});

test('composeTableRows:手动顺序把移动过的排前,其余保持排序', () => {
  const combos = [combo({ no: 1 }), combo({ no: 2 }), combo({ no: 3 }), combo({ no: 4 })];
  const rows = composeTableRows(combos, { search: '', filter: 'all', sort: 'default', order: [3, 1] });
  // 移动过的 3、1 按手动顺序排前;未移动的 2、4 按序号跟后
  assert.deepEqual(rows.map((r) => r.no), [3, 1, 2, 4]);
});

test('composeTableRows:搜索+筛选+排序联动', () => {
  const combos = [
    combo({ no: 1, endType: 'hook', narration: '雨夜' }),
    combo({ no: 2, endType: 'original', narration: '雨夜' }),
    combo({ no: 3, endType: 'hook', narration: '晴天' }),
  ];
  const rows = composeTableRows(combos, { search: '雨夜', filter: 'hook', sort: 'default', order: [] });
  assert.deepEqual(rows.map((r) => r.no), [1]);
});

test('batchDigest:条数/总时长/预计转码/梯队分布(只统计勾选)', () => {
  const combos = [
    combo({ no: 1, startMs: 0, endMs: 180_000, endHookScore: 90 }), // 3min surge
    combo({ no: 2, startMs: 0, endMs: 120_000, endHookScore: 60 }), // 2min steady
    combo({ no: 3, startMs: 0, endMs: 60_000, endHookScore: 20 }), // 1min probe
    combo({ no: 4, startMs: 0, endMs: 999_000, endHookScore: 90 }), // 未勾选不计
  ];
  const digest = batchDigest(combos, [1, 2, 3]);
  assert.equal(digest.count, 3);
  assert.equal(digest.totalMs, 360_000);
  assert.equal(Math.round(digest.totalMin), 6);
  assert.equal(digest.encodeMin, Math.round(6 * 0.6));
  assert.deepEqual(digest.counts, { surge: 1, steady: 1, probe: 1 });
});

test('batchDigest:空勾选全零', () => {
  const digest = batchDigest([combo({})], []);
  assert.deepEqual(digest, { count: 0, totalMs: 0, totalMin: 0, encodeMin: 1, counts: { surge: 0, steady: 0, probe: 0 } });
});

test('coverFramePlan:按勾选生成去重抽帧计划(同集 3s 内合并)', () => {
  const combos = [
    combo({ no: 1, startEpisode: 1, startMs: 0 }),
    combo({ no: 2, startEpisode: 1, startMs: 2_500 }), // 与 no1 同桶,合并
    combo({ no: 3, startEpisode: 2, startMs: 10_000 }),
    combo({ no: 4, startEpisode: 2, startMs: 30_000 }), // 不同桶,保留
  ];
  const plan = coverFramePlan(combos, [1, 2, 3, 4]);
  assert.deepEqual(plan, [
    { episode: 1, atSec: 0 },
    { episode: 2, atSec: 10 },
    { episode: 2, atSec: 30 },
  ]);
});

test('coverFramePlan:未勾选不进计划;空勾选空计划', () => {
  const combos = [combo({ no: 1, startEpisode: 1, startMs: 5_000 }), combo({ no: 2, startEpisode: 1, startMs: 50_000 })];
  assert.deepEqual(coverFramePlan(combos, [2]), [{ episode: 1, atSec: 50 }]);
  assert.deepEqual(coverFramePlan(combos, []), []);
});

test('frameKey:episode:整秒', () => {
  assert.equal(frameKey(2, 10.9), '2:10');
  assert.equal(frameKey(1, 0), '1:0');
  assert.equal(frameKey(1, -3), '1:0');
});
