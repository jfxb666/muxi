import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AiPoint, ComboItem } from '../desktop/bridge';
import {
  hookTypeForCombo,
  packResultSummary,
  toPackCombos,
  type PackComboInput,
} from './platform-pack-view';

const point = (patch: Partial<AiPoint>): AiPoint => ({
  point_id: 'p1',
  episode: 1,
  sub_index: 1,
  start_ms: 1000,
  end_ms: 2000,
  type: 'hook',
  score: 0.9,
  description: '钩子',
  tag: '悬念',
  ...patch,
});

const combo = (patch: Partial<ComboItem> = {}): ComboItem => ({
  no: 1,
  startMs: 0,
  endMs: 50_000,
  startEpisode: 1,
  endEpisode: 1,
  openType: 'highlight',
  endType: 'hook',
  ...patch,
});

test('hookTypeForCombo:结束集上的钩子点命中(时间窗覆盖尾点)', () => {
  const points = [point({ type: 'hook', episode: 1, start_ms: 40_000, end_ms: 50_500, hook_type: 'reversal' })];
  assert.equal(hookTypeForCombo(combo({ endEpisode: 1, endMs: 50_000 }), points), 'reversal');
});

test('hookTypeForCombo:只认钩子点,高光点不算', () => {
  const points = [point({ type: 'highlight', episode: 1, start_ms: 40_000, end_ms: 50_500, hook_type: 'reversal' })];
  assert.equal(hookTypeForCombo(combo({ endEpisode: 1, endMs: 50_000 }), points), undefined);
});

test('hookTypeForCombo:集号不匹配不命中(跨集取尾集)', () => {
  const points = [point({ episode: 2, start_ms: 40_000, end_ms: 50_500, hook_type: 'reversal' })];
  assert.equal(hookTypeForCombo(combo({ endEpisode: 1, endMs: 50_000 }), points), undefined);
});

test('hookTypeForCombo:尾点之后的点不命中,取之前最靠后的', () => {
  const points = [
    point({ point_id: 'p1', episode: 1, start_ms: 10_000, end_ms: 20_000, hook_type: 'suspense' }),
    point({ point_id: 'p2', episode: 1, start_ms: 60_000, end_ms: 70_000, hook_type: 'conflict' }),
  ];
  assert.equal(hookTypeForCombo(combo({ endEpisode: 1, endMs: 50_000 }), points), 'suspense');
});

test('hookTypeForCombo:空白/未知类型回落 undefined', () => {
  const points = [point({ episode: 1, start_ms: 40_000, end_ms: 50_000, hook_type: '  ' })];
  assert.equal(hookTypeForCombo(combo({ endEpisode: 1, endMs: 50_000 }), points), undefined);
});

test('toPackCombos:只带勾选集并映射 hookType/旁白', () => {
  const points = [point({ episode: 1, start_ms: 40_000, end_ms: 50_000, hook_type: 'emotion' })];
  const combos = [
    combo({ no: 1, narration: '雨夜追凶' }),
    combo({ no: 2, narration: '天台对峙' }),
  ];
  const result: PackComboInput[] = toPackCombos(combos, [2], points);
  assert.equal(result.length, 1);
  assert.equal(result[0].no, 2);
  assert.equal(result[0].narration, '天台对峙');
  assert.equal(result[0].hookType, 'emotion');
});

test('toPackCombos:无匹配钩子点时不带 hookType 字段', () => {
  const result = toPackCombos([combo({ no: 1 })], [1], []);
  assert.equal(result.length, 1);
  assert.equal('hookType' in result[0], false);
});

test('packResultSummary:四态计数', () => {
  const result = {
    ok: true,
    items: [
      { comboNo: 1, dir: 'a', title: 't', topics: [], valid: true, suggestions: [], written: true },
      { comboNo: 2, dir: 'b', title: 't', topics: [], valid: false, suggestions: ['x'], written: true },
      { comboNo: 3, dir: 'c', title: 't', topics: [], valid: false, suggestions: ['y'], written: false, error: 'e' },
    ],
  };
  const summary = packResultSummary(result);
  assert.deepEqual(summary, { total: 3, valid: 1, invalid: 2, written: 2 });
});

test('packResultSummary:null 结果全零', () => {
  assert.deepEqual(packResultSummary(null), { total: 0, valid: 0, invalid: 0, written: 0 });
});
