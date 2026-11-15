/**
 * W6.2 性能加固:长列表虚拟滚动窗口计算(测试先行)。
 * 运行:npx tsx --test src/utils/virtual-list.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VIRTUAL_OVERSCAN,
  VIRTUAL_ROW_HEIGHT,
  VIRTUAL_THRESHOLD,
  visibleWindow,
} from './virtual-list';

test('visibleWindow: 首屏从 0 开始,窗口盖满视口且不越界', () => {
  const w = visibleWindow({ total: 200, scrollTop: 0, viewportHeight: 520, rowHeight: 53, overscan: 6 });
  assert.equal(w.start, 0);
  assert.ok(w.end <= 200);
  // 视口 520px / 53px ≈ 10 行 + 1 + overscan 6 → 至少 17 行
  assert.ok(w.end >= 17, `end=${w.end} 应盖满视口+overscan`);
});

test('visibleWindow: 滚动到中段窗口随之前移', () => {
  const b = visibleWindow({ total: 200, scrollTop: 53 * 50, viewportHeight: 520, rowHeight: 53, overscan: 6 });
  assert.equal(b.start, 50 - 6);
  assert.equal(b.end, Math.min(200, 50 + Math.ceil(520 / 53) + 1 + 6));
});

test('visibleWindow: 滚动到底 end 收在 total,不越界', () => {
  const w = visibleWindow({ total: 200, scrollTop: 200 * 53, viewportHeight: 520, rowHeight: 53, overscan: 6 });
  assert.equal(w.end, 200);
  assert.ok(w.start >= 0);
  assert.ok(w.start < 200);
});

test('visibleWindow: 行数骤减后 scrollTop 滞后越界 → 收在最后一个窗口不空窗', () => {
  const w = visibleWindow({ total: 100, scrollTop: 200 * 53, viewportHeight: 520, rowHeight: 53, overscan: 6 });
  assert.equal(w.end, 100);
  assert.ok(w.start < w.end);
  assert.ok(w.start >= 100 - 6 - Math.ceil(520 / 53) - 1);
});

test('visibleWindow: 行数少于视口时全量返回', () => {
  const w = visibleWindow({ total: 8, scrollTop: 0, viewportHeight: 520, rowHeight: 53, overscan: 6 });
  assert.deepEqual(w, { start: 0, end: 8 });
});

test('visibleWindow: 非法入参收敛(负 scrollTop / 0 rowHeight / 0 viewport)', () => {
  const w = visibleWindow({ total: 100, scrollTop: -50, viewportHeight: 0, rowHeight: 0, overscan: 6 });
  assert.equal(w.start, 0);
  assert.ok(w.end > w.start);
  assert.ok(w.end <= 100);
});

test('visibleWindow: 空表返回 {0,0}', () => {
  assert.deepEqual(visibleWindow({ total: 0, scrollTop: 0, viewportHeight: 520, rowHeight: 53 }), { start: 0, end: 0 });
});

test('常量口径:阈值 60 / 行高为正 / overscan ≥2', () => {
  assert.equal(VIRTUAL_THRESHOLD, 60);
  assert.ok(VIRTUAL_ROW_HEIGHT > 0);
  assert.ok(VIRTUAL_OVERSCAN >= 2);
});

test('visibleWindow: 省略 rowHeight 时回退到 VIRTUAL_ROW_HEIGHT(调用方不传行高也按真实行高开窗)', () => {
  // compose-grid 未传 rowHeight 的回归:若按 1px 计算会退化为全量渲染(240 行全在 DOM)
  const w = visibleWindow({ total: 240, scrollTop: 300, viewportHeight: 418 });
  assert.ok(w.end - w.start <= VIRTUAL_OVERSCAN * 2 + Math.ceil(418 / VIRTUAL_ROW_HEIGHT) + 1, `窗口应只含视口行,实际 [${w.start},${w.end})`);
  assert.ok(w.start <= Math.floor(300 / VIRTUAL_ROW_HEIGHT), `start=${w.start} 应在滚动位置附近`);
  // 顶部小滚动位置:start 收在 0(overscan 不越界)
  const top = visibleWindow({ total: 240, scrollTop: 0, viewportHeight: 418 });
  assert.equal(top.start, 0);
  assert.ok(top.end <= Math.ceil(418 / VIRTUAL_ROW_HEIGHT) + 1 + VIRTUAL_OVERSCAN * 2);
  // 显式 rowHeight 与省略时结果一致(默认值即 VIRTUAL_ROW_HEIGHT)
  const explicit = visibleWindow({ total: 240, scrollTop: 300, viewportHeight: 418, rowHeight: VIRTUAL_ROW_HEIGHT });
  assert.deepEqual(w, explicit);
});
