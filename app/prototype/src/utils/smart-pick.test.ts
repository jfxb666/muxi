/**
 * 智能挑片测试(Task 8 / v5 创新 2):按钩子强度演示评分,默认挑 10 条。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ComboItem } from '../desktop/bridge';
import { SMART_PICK_LIMIT, smartPick, smartPickScore } from './smart-pick';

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

test('SMART_PICK_LIMIT 默认 10', () => {
  assert.equal(SMART_PICK_LIMIT, 10);
});

test('钩子结尾得分显著高于原片结尾(钩子强度主导)', () => {
  const hook = smartPickScore(combo({ endType: 'hook' }));
  const original = smartPickScore(combo({ endType: 'original' }));
  assert.ok(hook > original + 0.3, 'hook=' + hook + ' original=' + original);
});

test('得分落在 0–1 区间', () => {
  for (const endType of ['hook', 'original'] as const) {
    for (const minutes of [0.5, 2, 3.5, 6, 9]) {
      const score = smartPickScore(combo({ endType, endMs: minutes * 60_000 }));
      assert.ok(score >= 0 && score <= 1, 'score=' + score);
    }
  }
});

test('时长接近 3.5 分钟的得分更高', () => {
  const fit = smartPickScore(combo({ startMs: 0, endMs: 210_000 }));
  const off = smartPickScore(combo({ startMs: 0, endMs: 60_000 }));
  assert.ok(fit > off, 'fit=' + fit + ' off=' + off);
});

test('带旁白文案的组合有小幅加分', () => {
  const withNarration = smartPickScore(combo({ narration: '他抬起头,天变了。' }));
  const without = smartPickScore(combo({}));
  assert.ok(withNarration > without);
});

test('smartPick 默认最多返回 10 条', () => {
  const many = Array.from({ length: 25 }, (_, i) =>
    combo({ no: i + 1, endType: i % 2 ? 'hook' : 'original' }),
  );
  assert.equal(smartPick(many).length, 10);
  assert.equal(smartPick(many, 3).length, 3);
});

test('不足 10 条时全量返回', () => {
  const few = [combo({ no: 1 }), combo({ no: 2 })];
  assert.equal(smartPick(few).length, 2);
});

test('钩子结尾排在原片结尾前面', () => {
  const list = [
    combo({ no: 1, endType: 'original' }),
    combo({ no: 2, endType: 'hook' }),
    combo({ no: 3, endType: 'original' }),
  ];
  const picked = smartPick(list);
  assert.equal(picked[0].no, 2);
});

test('同分按序号升序稳定排序', () => {
  const list = [
    combo({ no: 7, endType: 'hook', startMs: 0, endMs: 210_000 }),
    combo({ no: 3, endType: 'hook', startMs: 0, endMs: 210_000 }),
    combo({ no: 5, endType: 'hook', startMs: 0, endMs: 210_000 }),
  ];
  assert.deepEqual(
    smartPick(list).map((c) => c.no),
    [3, 5, 7],
  );
});

test('不修改入参顺序(纯函数)', () => {
  const list = [combo({ no: 1, endType: 'original' }), combo({ no: 2, endType: 'hook' })];
  smartPick(list);
  assert.equal(list[0].no, 1);
  assert.equal(list[1].no, 2);
});

test('空列表返回空数组', () => {
  assert.deepEqual(smartPick([]), []);
});
