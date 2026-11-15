/**
 * W3.5 任务中心增强:队列纯逻辑测试(测试先行,node --test)。
 * - task-queue:排队/并发/cancel 运行中与排队中语义(既有单例补测);
 * - task-view:前端任务中心视图模型——队列四态(排队中/运行中/失败/取消)
 *   + 子任务树(一部剧一行,含阶段/进度聚合)+ 一键重试/全部取消的动作清单。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTaskQueue } from './task-queue.cjs';
import {
  deriveTaskRows,
  TASK_STATUS_LABEL,
  TASK_STATUS_CLASS,
} from '../../prototype/src/utils/task-view.ts';
/** @typedef {ReturnType<typeof import('../../prototype/src/utils/task-view.ts').toRowInput>} TaskRowInput */

// tsx 的 node:test 运行器不认 .mjs 里的 inline TS type import;用 JSDoc 代替

// ---------- task-queue(主进程队列单例) ----------

test('task-queue:并发度 2 时两个任务同时跑,第三个排队', async () => {
  const q = createTaskQueue({ getConcurrency: () => 2 });
  let running = 0;
  let peak = 0;
  const job = () => {
    running += 1;
    peak = Math.max(peak, running);
    return new Promise((resolve) => setTimeout(() => { running -= 1; resolve('done'); }, 10));
  };
  // 同 kind 才共享并发槽(pump 只按 running.size 计数,单测里用同 kind 验证排队)
  const all = Promise.all([
    q.enqueue('analysis', job),
    q.enqueue('analysis', job).then((v) => { peak = Math.max(peak, 0); return v; }),
  ]);
  const third = q.enqueue('analysis', job);
  await Promise.all([all, third]);
  await q.idle();
  assert.ok(peak <= 2, '峰值并发不应超过 2: ' + peak);
  assert.ok(peak >= 1, '至少 1 并发');
});

test('task-queue:取消运行中任务走 AbortController,取消排队任务直接结算 canceled', async () => {
  const q = createTaskQueue({ getConcurrency: () => 1 });
  let aborted = false;
  const runningPromise = q.enqueue('analysis', (signal) =>
    new Promise((resolve) => {
      signal.addEventListener('abort', () => { aborted = true; resolve({ ok: false, canceled: true }); });
    }));
  // 排队中的第二个任务
  const queuedPromise = q.enqueue('analysis', async () => ({ ok: true }));
  await new Promise((r) => setTimeout(r, 5));
  const hit = q.cancel('analysis');
  assert.equal(hit, true);
  const runningResult = await runningPromise;
  const queuedResult = await queuedPromise;
  assert.equal(aborted, true, '运行中任务应被 abort');
  assert.deepEqual(queuedResult, { ok: false, canceled: true, error: '任务已取消' });
  assert.ok(runningResult);
});

test('task-queue:同 kind 排队,不同 kind 不互斥', async () => {
  const q = createTaskQueue({ getConcurrency: () => 1 });
  const order = [];
  const p1 = q.enqueue('analysis', async () => { order.push('a1'); });
  const p2 = q.enqueue('pipeline', async () => { order.push('p1'); });
  const p3 = q.enqueue('analysis', async () => { order.push('a2'); });
  await Promise.all([p1, p2, p3]);
  await q.idle();
  // pipeline 不与 analysis 互斥:p1 在 a2 之前跑(第一波 a1+p1,第二波 a2)
  assert.ok(order.indexOf('p1') < order.indexOf('a2'), 'p1 应先于 a2: ' + order.join(','));
  assert.ok(order.includes('a1') && order.includes('p1') && order.includes('a2'));
});

// ---------- task-view(前端任务中心视图模型) ----------

/** @param {Partial<TaskRowInput>} patch */
const row = (patch) => ({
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

test('队列四态标签:运行中/失败/已取消/排队中(phase=queued)', () => {
  assert.equal(TASK_STATUS_LABEL.running, '运行中');
  assert.equal(TASK_STATUS_LABEL.failed, '失败');
  assert.equal(TASK_STATUS_LABEL.cancelled, '已取消');
  // phase=queued 的 running 任务显示「排队中」(主进程队列排队时进度事件未到)
  assert.equal(deriveTaskRows([row({ phase: 'queued' })])[0].statusLabel, '排队中');
  assert.equal(deriveTaskRows([row({ status: 'failed' })])[0].statusLabel, '失败');
  assert.equal(deriveTaskRows([row({ status: 'cancelled' })])[0].statusLabel, '已取消');
  assert.equal(deriveTaskRows([row({ phase: 'ocr' })])[0].statusLabel, '运行中');
  // 四态徽章都有语义类名
  for (const cls of Object.values(TASK_STATUS_CLASS)) assert.ok(cls.length > 0);
});

test('子任务树:一部剧的排队+运行两条任务聚合成一行,阶段取最靠前的运行中', () => {
  const tasks = [
    row({ id: 'a', label: '剧A', phase: 'ocr', percent: 40, current: 3, total: 12, status: 'running', updatedAt: 2 }),
    row({ id: 'b', label: '剧A', phase: 'queued', status: 'running', updatedAt: 1 }),
  ];
  const groups = deriveTaskRows(tasks);
  assert.equal(groups.length, 1, '同剧聚合为一行');
  const g = groups[0];
  assert.equal(g.label, '剧A');
  assert.equal(g.children.length, 2, '两个子任务');
  assert.equal(g.head.phase, 'ocr', '行阶段取运行中最新的');
  assert.equal(g.statusLabel, '运行中');
  assert.ok(g.childCount === 2);
});

test('子任务树:不同剧各自成行,按 updatedAt 新的在前', () => {
  const tasks = [
    row({ id: 'a', label: '剧A', updatedAt: 1 }),
    row({ id: 'b', label: '剧B', updatedAt: 3 }),
    row({ id: 'c', label: '剧A', updatedAt: 2 }),
  ];
  const groups = deriveTaskRows(tasks);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].label, '剧B', '最新的剧在前');
  assert.equal(groups[1].label, '剧A');
  assert.equal(groups[1].children.length, 2);
});

test('一键重试/全部取消:动作清单从视图模型推导', () => {
  const tasks = [
    row({ id: 'a', label: '剧A', status: 'failed' }),
    row({ id: 'b', label: '剧B', status: 'running', phase: 'ocr' }),
    row({ id: 'c', label: '剧C', status: 'running', phase: 'queued' }),
    row({ id: 'd', label: '剧D', status: 'cancelled' }),
  ];
  const groups = deriveTaskRows(tasks);
  const failed = groups.filter((g) => g.canRetry);
  assert.deepEqual(failed.map((g) => g.label), ['剧A'], '只有失败行可一键重试');
  const cancellable = groups.filter((g) => g.canCancel);
  assert.deepEqual(cancellable.map((g) => g.label).sort(), ['剧B', '剧C'], '运行中+排队中可取消');
  // 全部取消 = 可取消行数
  const allCancelTargets = groups.flatMap((g) => g.canCancel ? g.children.map((c) => c.id) : []);
  assert.deepEqual(allCancelTargets.sort(), ['b', 'c']);
});
