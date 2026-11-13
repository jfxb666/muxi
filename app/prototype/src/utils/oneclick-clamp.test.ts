/**
 * oneclick 交互钳制测试(评审 round2):作品名 token 写入收口(M5)+ 手动打点最小 span(M6)。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampExportName, clampManualPoint, EXPORT_NAME_MAX } from './oneclick-clamp';

const MIN = 200;

test('clampExportName:短名原样保留', () => {
  assert.equal(clampExportName('我的作品'), '我的作品');
});

test('clampExportName:token 按钮追加后超限收口到 140(M5)', () => {
  const base = 'x'.repeat(138);
  const next = clampExportName(`${base}{序号}`);
  assert.equal(next.length, EXPORT_NAME_MAX);
  assert.equal(next, `${'x'.repeat(138)}{序`);
});

test('clampExportName:恰好 140 不变,超出截断', () => {
  const exact = 'a'.repeat(140);
  assert.equal(clampExportName(exact), exact);
  assert.equal(clampExportName('a'.repeat(141)), 'a'.repeat(140));
});

test('clampManualPoint:常规位置按默认 span 落点', () => {
  assert.deepEqual(clampManualPoint(1000, 60_000, 4_000, MIN), { startMs: 1000, endMs: 5_000 });
  assert.deepEqual(clampManualPoint(0, 60_000, 3_000, MIN), { startMs: 0, endMs: 3_000 });
});

test('clampManualPoint:最右缘点击贴边收口,不产生零长点(M6)', () => {
  assert.deepEqual(clampManualPoint(60_000, 60_000, 4_000, MIN), { startMs: 59_800, endMs: 60_000 });
  assert.deepEqual(clampManualPoint(59_900, 60_000, 4_000, MIN), { startMs: 59_800, endMs: 60_000 });
});

test('clampManualPoint:接近右缘时 span 不足默认值但保底最小 span', () => {
  assert.deepEqual(clampManualPoint(59_000, 60_000, 4_000, MIN), { startMs: 59_000, endMs: 60_000 });
});

test('clampManualPoint:起点越界(负值)收敛到 0', () => {
  assert.deepEqual(clampManualPoint(-500, 60_000, 4_000, MIN), { startMs: 0, endMs: 4_000 });
});

test('clampManualPoint:时长不足最小 span 返回 null,不产生非法点', () => {
  assert.equal(clampManualPoint(0, 100, 4_000, MIN), null);
  assert.equal(clampManualPoint(0, 0, 4_000, MIN), null);
  assert.equal(clampManualPoint(0, -5, 4_000, MIN), null);
});

test('clampManualPoint:默认 span 小于最小 span 时仍保底最小 span', () => {
  assert.deepEqual(clampManualPoint(1000, 60_000, 100, MIN), { startMs: 1000, endMs: 1_200 });
});
