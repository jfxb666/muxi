/**
 * PRD v4.3 §7.3 M3:Job 视图模型测试。
 * 覆盖:阶段轨道三段/权重合成进度透传、当前单元(序号+文件名)、
 * 排队中不猜阶段、剩余时间估算边界、常驻条选条、面板排序。
 * 运行:npx tsx --test src/utils/job-view.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeJobCount,
  basenameOf,
  defaultStages,
  estimateRemaining,
  jobStageViews,
  jobSummary,
  jobUnitView,
  pickStripJob,
  sortJobRows,
  stageLabelOf,
  toJobRow,
  type JobView,
} from './job-view';

const job = (patch: Partial<JobView>): JobView => ({
  id: 'gen-1',
  kind: 'pipeline',
  label: '出片·当你抬头时',
  status: 'running',
  stage: 'validate',
  stages: ['plan', 'validate', 'draft', 'verify', 'template', 'snapshot', 'render'],
  stagePercents: { plan: 100, validate: 35 },
  percent: 60,
  current: 5,
  total: 13,
  unit: 'clip',
  updatedAt: 1000,
  startedAt: 1,   // 真实 Job 一定有开始时间;0 视为"没开始过"
  ...patch,
});

test('jobStageViews:当前阶段之前是 past,之后是 future,当前取自身百分比', () => {
  const stages = jobStageViews(job({}));
  assert.deepEqual(stages.map((s) => s.state), ['past', 'current', 'future', 'future', 'future', 'future', 'future']);
  assert.equal(stages[0].percent, 100);
  assert.equal(stages[1].percent, 35);
  assert.equal(stages[2].percent, 0);
  assert.equal(stages[1].label, '校验');
});

test('jobStageViews:没有 stage 时整条轨道都是 future(排队中不猜)', () => {
  const stages = jobStageViews(job({ stage: '', stagePercents: {}, status: 'queued', percent: 0 }));
  assert.equal(stages.length, 7);
  assert.ok(stages.every((s) => s.state === 'future' && s.percent === 0));
});

test('jobStageViews:完成态所有阶段都算已过', () => {
  const stages = jobStageViews(job({ status: 'done', stage: 'render', percent: 100, stagePercents: {} }));
  assert.ok(stages.every((s) => s.state === 'past'));
});

test('jobStageViews:未知 kind 无阶段表时不造阶段', () => {
  assert.deepEqual(defaultStages('mystery'), []);
  assert.deepEqual(jobStageViews(job({ kind: 'mystery', stages: [], stage: '' })), []);
});

test('jobUnitView:第 N/M 条 + 文件名 + 本阶段进度', () => {
  const unit = jobUnitView(job({ unit: 'clip', current: 5, total: 13, file: 'C:\\素材\\05.mp4' }));
  assert.equal(unit.counter, '第 5/13 条');
  assert.equal(unit.file, '05.mp4');
  assert.equal(unit.percent, 35);
  assert.equal(unit.text, '第 5/13 条 · 05.mp4');
});

test('jobUnitView:集单位与缺失计数', () => {
  assert.equal(jobUnitView(job({ kind: 'analysis', unit: 'episode', current: 2, total: 4, file: '02.mp4' })).counter, '第 2/4 集');
  const none = jobUnitView(job({ current: 0, total: 0, file: '', stage: 'ocr', stagePercents: { ocr: 40 } }));
  assert.equal(none.counter, '');
  assert.equal(none.text, '识别字幕');
  assert.equal(none.percent, 40);
});

test('basenameOf:兼容反斜杠路径与空值', () => {
  assert.equal(basenameOf('C:\\a\\b\\01.mp4'), '01.mp4');
  assert.equal(basenameOf('/tmp/x/01.mp4'), '01.mp4');
  assert.equal(basenameOf(''), '');
  assert.equal(basenameOf(undefined), '');
});

test('estimateRemaining:进度不足 8% 不给数,完成后为空', () => {
  const now = 10 * 60 * 1000;
  assert.equal(estimateRemaining(job({ startedAt: 0, percent: 5 }), now), '');
  assert.equal(estimateRemaining(job({ startedAt: 0, percent: 100, status: 'done' }), now), '');
  assert.equal(estimateRemaining(job({ startedAt: 0, percent: 0, status: 'queued' }), now), '');
});

test('estimateRemaining:按已用时间线性外推并取整', () => {
  const now = 120 * 1000;
  // 已用 120s 走 50% → 还差 120s → 约 2 分钟
  assert.equal(estimateRemaining(job({ startedAt: 1, percent: 50 }), now), '约 2 分钟');
  // 已用 20s 走 80% → 还差 5s
  assert.equal(estimateRemaining(job({ startedAt: now - 20 * 1000, percent: 80 }), now), '不到半分钟');
  // 已用 48s 走 50% → 还差 48s → 向上取整到 50 秒
  assert.equal(estimateRemaining(job({ startedAt: now - 48 * 1000, percent: 50 }), now), '约 50 秒');
  // 已用 90s 走 25% → 还差 270s → 5 分钟
  assert.equal(estimateRemaining(job({ startedAt: now - 90 * 1000, percent: 25 }), now), '约 5 分钟');
});

test('jobSummary:运行中给「阶段 · 单元 · 百分比 · 剩余」', () => {
  const now = 100 * 1000;
  const text = jobSummary(job({ startedAt: 1, percent: 50, current: 7, total: 14, file: '07.mp4', unit: 'episode', kind: 'analysis', stage: 'ocr', stagePercents: { ocr: 50 } }), now);
  assert.equal(text, '出片·当你抬头时 · 识别字幕 · 第 7/14 集 · 07.mp4 · 50% · 约 2 分钟');
});

test('jobSummary:排队中与终态文案', () => {
  assert.equal(jobSummary(job({ status: 'queued', stage: '', percent: 0 })), '出片·当你抬头时 · 排队中');
  assert.equal(jobSummary(job({ status: 'running', stage: '', percent: 0 })), '出片·当你抬头时 · 排队中');
  // 失败停在单元级:状态 + 失败阶段 + 原因,面板里还能继续往下看细节
  assert.equal(jobSummary(job({ status: 'failed', message: '步骤 validate 失败 (exit 1)' })), '出片·当你抬头时 · 失败 · 校验 · 步骤 validate 失败 (exit 1)');
  assert.equal(jobSummary(job({ status: 'interrupted', message: '' })), '出片·当你抬头时 · 上次退出时中断');
});

test('toJobRow:聚合徽章/取消位/最近两条日志', () => {
  const row = toJobRow(job({
    logs: [
      { text: 'a', at: 1 }, { text: 'b', at: 2 }, { text: 'c', at: 3 },
    ],
  }));
  assert.equal(row.statusLabel, '运行中');
  assert.match(row.statusClass, /brand-primary/);
  assert.equal(row.canCancel, true);
  assert.deepEqual(row.logs.map((line) => line.text), ['b', 'c']);
  assert.equal(row.stageLabel, '校验');
});

test('toJobRow:失败行不可取消但带原因', () => {
  const row = toJobRow(job({ status: 'failed', error: 'ocr exit 1', percent: 34 }));
  assert.equal(row.canCancel, false);
  assert.equal(row.message, 'ocr exit 1');
  assert.match(row.statusClass, /status-error/);
});

test('pickStripJob:运行中优先,否则最近终态落在窗口内', () => {
  const now = 10_000;
  const running = job({ id: 'r', status: 'running', updatedAt: 5_000 });
  const done = job({ id: 'd', status: 'done', updatedAt: 9_000 });
  assert.equal(pickStripJob([done, running], now)?.id, 'r');
  assert.equal(pickStripJob([done], now, 0), null);
  assert.equal(pickStripJob([done], now, 5_000)?.id, 'd');
  assert.equal(pickStripJob([], now), null);
});

test('sortJobRows:运行中→排队→失败→终态,组内新在前', () => {
  const rows = sortJobRows([
    job({ id: 'done', status: 'done', updatedAt: 9 }),
    job({ id: 'fail', status: 'failed', updatedAt: 8 }),
    job({ id: 'queued', status: 'queued', updatedAt: 1 }),
    job({ id: 'run-old', status: 'running', updatedAt: 2 }),
    job({ id: 'run-new', status: 'running', updatedAt: 7 }),
  ]);
  assert.deepEqual(rows.map((row) => row.id), ['run-new', 'run-old', 'queued', 'fail', 'done']);
  assert.equal(activeJobCount([job({}), job({ id: 'x', status: 'done' })]), 1);
});

test('stageLabelOf:未知阶段原文透传', () => {
  assert.equal(stageLabelOf('probe'), '探测素材');
  assert.equal(stageLabelOf('weird'), 'weird');
  assert.equal(stageLabelOf(''), '');
});
/* PRD §7.3:收起态只答三件事,同一件事不能说两遍;排队中没有阶段时不能拿 label 兜底。 */
test('常驻条:RUNNING 行把 label 与阶段名在文案中去重', () => {
  const summary = jobSummary(job({ label: '出片🚀' }), 1000);
  assert.equal(summary.split('出片🚀').length - 1, 1, summary);
});

test('常驻条:排队中没有阶段时不出现重复的 label', () => {
  const summary = jobSummary(job({ status: 'queued', stage: undefined, stages: [], stagePercents: {}, percent: 0 }), 1000);
  assert.equal(summary.split('出片·当你抬头时').length - 1, 1, summary);
  assert.ok(summary.includes('排队中'), summary);
});
