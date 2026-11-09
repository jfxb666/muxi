/**
 * 导出快照里的 preflight 字段必须由真实预检报告派生,不得写死「4 警告已按兜底执行」。
 * 运行:pnpm --filter prototype exec tsx --test src/utils/snapshot-payload.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshotPreflightField } from './snapshot-payload.ts';

test('无预检报告 → 留「未接」,不写死任何已执行结论', () => {
  const field = buildSnapshotPreflightField(null);
  assert.match(field, /未接/);
  assert.doesNotMatch(field, /已按兜底执行|已自动处理|4 警告/);
});

test('空 items 同样留「未接」', () => {
  assert.match(buildSnapshotPreflightField({ items: [] }), /未接/);
});

test('有真实报告 → 按 items 实算计数,不造兜底动作', () => {
  const field = buildSnapshotPreflightField({
    runState: 'ready',
    items: [
      { id: 'res-mix', label: '分辨率', status: 'pass', detail: '一致' },
      { id: 'disk', label: '磁盘', status: 'warn', detail: '剩余 8GB' },
      { id: 'overlap', label: '重叠', status: 'pass', detail: '41.4%' },
      { id: 'fps-mix', label: '帧率', status: 'warn', detail: '混档', unrun: true },
    ],
  });
  assert.match(field, /2 通过/);
  assert.match(field, /2 警告/);
  assert.match(field, /1 未运行/);
  assert.doesNotMatch(field, /已按兜底执行|已自动处理/);
});

test('not-run 报告照样如实标注未运行', () => {
  const field = buildSnapshotPreflightField({
    runState: 'not-run',
    items: [{ id: 'res-mix', label: '分辨率', status: 'warn', detail: '未运行', unrun: true }],
  });
  assert.match(field, /尚未运行产线|未运行/);
});
