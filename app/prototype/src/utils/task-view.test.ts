/**
 * W3.5 任务中心增强:task-view 纯视图模型测试(测试先行,前端 tsx --test 侧)。
 * 与 electron/lib/task-queue.test.mjs 的 node:test 断言互补,这里覆盖:
 * - 排队中(percent=0)与运行中(percent>0)的进度条宽度语义;
 * - 失败行 message 透传(一键重试要展示失败原因);
 * - 混合状态聚合(同剧 运行中+失败)的行级动作;
 * - cancelTargets 不含 done/cancelled/failed 子任务。
 * 运行:npx tsx --test src/utils/task-view.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cancelTargets,
  deriveTaskRows,
  toRowInput,
  type TaskRowInput,
} from './task-view';

const row = (patch: Partial<TaskRowInput>): TaskRowInput => ({
  id: 't1',
  kind: 'analysis',
  label: '当你抬头时',
  phase: 'queued',
  percent: 0,
  current: 0,
  total: 0,
  status: 'running',
  updatedAt: 1,
  ...patch,
});

test('toRowInput:排队中(percent=0)与运行中(percent>0)都归 running 态,进度原样透传', () => {
  const queued = toRowInput(row({ phase: 'queued', percent: 0 }));
  assert.equal(queued.statusLabel, '排队中');
  assert.equal(queued.percent, 0);
  const running = toRowInput(row({ phase: 'ocr', percent: 40, current: 3, total: 12 }));
  assert.equal(running.statusLabel, '运行中');
  assert.equal(running.percent, 40);
  assert.equal(running.current, 3);
  assert.equal(running.total, 12);
});

test('toRowInput:失败行带 message,重试/取消动作正确', () => {
  const failed = toRowInput(row({ status: 'failed', message: '字幕识别失败(exit 1)' }));
  assert.equal(failed.statusLabel, '失败');
  assert.equal(failed.message, '字幕识别失败(exit 1)');
  assert.equal(failed.canRetry, true);
  assert.equal(failed.canCancel, false);
});

test('聚合行:同剧 运行中+失败 → 行可重试也可取消,阶段取运行中', () => {
  const rows = deriveTaskRows([
    row({ id: 'r', label: '剧A', status: 'running', phase: 'ocr', percent: 55, current: 5, total: 12, updatedAt: 2 }),
    row({ id: 'f', label: '剧A', status: 'failed', message: 'boom', updatedAt: 1 }),
  ]);
  assert.equal(rows.length, 1);
  const g = rows[0];
  assert.equal(g.canRetry, true, '任一子任务失败 → 行可重试');
  assert.equal(g.canCancel, true, '任一子任务运行中 → 行可取消');
  assert.equal(g.head.id, 'r', '行头取运行中子任务');
  assert.equal(g.head.percent, 55);
  assert.equal(g.statusLabel, '运行中');
  assert.equal(g.children[0].id, 'r', 'children 新→旧');
});

test('聚合行:全部失败 → 只可重试不可取消', () => {
  const rows = deriveTaskRows([
    row({ id: 'f1', label: '剧B', status: 'failed', updatedAt: 2 }),
    row({ id: 'f2', label: '剧B', status: 'failed', updatedAt: 1 }),
  ]);
  assert.equal(rows[0].canRetry, true);
  assert.equal(rows[0].canCancel, false);
  assert.equal(rows[0].statusLabel, '失败');
});

test('cancelTargets:只收运行中(含排队)子任务,done/cancelled/failed 不进目标', () => {
  const rows = deriveTaskRows([
    row({ id: 'run', label: '剧C', status: 'running', phase: 'ocr', updatedAt: 5 }),
    row({ id: 'que', label: '剧C', status: 'running', phase: 'queued', updatedAt: 4 }),
    row({ id: 'done', label: '剧C', status: 'done', updatedAt: 3 }),
    row({ id: 'fail', label: '剧C', status: 'failed', updatedAt: 2 }),
    row({ id: 'canc', label: '剧C', status: 'cancelled', updatedAt: 1 }),
  ]);
  assert.deepEqual(cancelTargets(rows), ['run', 'que']);
});

test('空列表与未知状态:不抛错,未知状态按原文显示并落中性徽章', () => {
  assert.deepEqual(deriveTaskRows([]), []);
  const weird = deriveTaskRows([row({ status: 'paused' })]);
  assert.equal(weird[0].statusLabel, 'paused');
  assert.ok(weird[0].statusClass.length > 0);
});
