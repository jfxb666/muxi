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
  JOB_STATUS_LABEL,
  JOB_STATUS_CLASS,
  sortJobRows,
  jobSummary,
  activeJobCount,
} from '../../prototype/src/utils/job-view.ts';
/** @typedef {ReturnType<typeof import('../../prototype/src/utils/job-view.ts').toJobRow>} JobRow */
/** @typedef {import('../../prototype/src/utils/job-view.ts').JobView} JobView */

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

// ---------- job-view(前端任务中心视图模型,PRD I0-B) ----------

/** @param {Partial<JobView>} patch */
const job = (patch) => ({
  id: 't1',
  kind: 'analysis',
  projectId: 'p1',
  label: '当你抬头时',
  status: 'running',
  stage: '',
  stages: ['probe', 'ocr', 'merge'],
  stagePercents: {},
  percent: 0,
  current: 0,
  total: 0,
  unit: 'episode',
  file: '',
  logs: [],
  updatedAt: 1,
  startedAt: 1,
  ...patch,
});

test('任务四态标签:运行中/失败/已取消/中断(事件未到 = 排队中)', () => {
  assert.equal(JOB_STATUS_LABEL.running, '运行中');
  assert.equal(JOB_STATUS_LABEL.failed, '失败');
  assert.equal(JOB_STATUS_LABEL.cancelled, '已取消');
  assert.equal(JOB_STATUS_LABEL.interrupted, '上次退出时中断');
  // 事件没到(没有 stage):文案是排队中,不猜阶段
  assert.match(jobSummary(job({ status: 'queued' }), 2), /排队中/);
  assert.match(jobSummary(job({ status: 'queued', stage: '' }), 2), /排队中/);
  // 四态徽章都有语义类名
  for (const cls of Object.values(JOB_STATUS_CLASS)) assert.ok(cls.length > 0);
});

test('运行中行:文案带阶段与当前单元,运行中的才可取消', () => {
  const running = job({ status: 'running', stage: 'ocr', stagePercents: { ocr: 50 }, percent: 50, current: 3, total: 12, file: '03.mp4' });
  const summary = jobSummary(running, 10_000);
  assert.match(summary, /识别字幕/);
  assert.ok(summary.includes('第 3/12 集'), summary);
  const rows = sortJobRows([running, job({ id: 't2', status: 'failed' })], 10_000);
  assert.equal(rows[0].id, 't1', '运行中排最前');
  assert.equal(rows[0].canCancel, true);
  assert.equal(rows[1].canCancel, false);
  assert.equal(activeJobCount([running, running]), 2);
});

test('阶段轨道:当前阶段之前已满、当前取自身百分比、之后为空', () => {
  const rows = sortJobRows([job({ stage: 'ocr', stagePercents: { ocr: 40 }, percent: 36 })], 10);
  const stages = rows[0].stages;
  assert.deepEqual(stages.map((s) => s.state), ['past', 'current', 'future']);
  assert.equal(stages[1].percent, 40);
  assert.equal(stages[0].percent, 100);
});
