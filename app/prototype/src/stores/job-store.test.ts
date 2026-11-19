/**
 * PRD v4.3 §9.1:projectId 精确匹配测试。
 * 两个工程各自在跑同一类任务时,事件只能挂到自己那条 Job 上;
 * 没有 taskId 也不能把别的工程的进度写到当前工程上。
 * 运行:npx tsx --test src/stores/job-store.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeEventIntoJobs } from './job.store';
import type { JobViewPayload, TaskProgressEvent } from '../desktop/bridge';

const running = (id: string, projectId: string, percent = 0): JobViewPayload => ({
  id,
  kind: 'pipeline',
  projectId,
  label: `出片·${projectId}`,
  status: 'running',
  stage: 'plan',
  stages: ['plan', 'validate'],
  stagePercents: { plan: percent },
  percent,
  updatedAt: 1000,
  startedAt: 1000,
});

const event = (patch: Partial<TaskProgressEvent>): TaskProgressEvent => ({
  task: 'pipeline',
  phase: 'running',
  percent: 40,
  stage: 'plan',
  ...patch,
});

test('projectId:带 taskId 的事件只改自己那条', () => {
  const jobs = [running('pipeline-a', 'proj-A'), running('pipeline-b', 'proj-B')];
  const next = mergeEventIntoJobs(jobs, event({ taskId: 'pipeline-b', projectId: 'proj-B', percent: 60 }), 2000);
  const byId = Object.fromEntries(next.map((job) => [job.id, job.percent]));
  assert.equal(byId['pipeline-a'], 0);
  assert.equal(byId['pipeline-b'], 60);
});

test('projectId:没有 taskId 时不跨工程串台', () => {
  const jobs = [running('pipeline-a', 'proj-A'), running('pipeline-b', 'proj-B')];
  const next = mergeEventIntoJobs(jobs, event({ projectId: 'proj-B', percent: 70 }), 2000);
  const byId = Object.fromEntries(next.map((job) => [job.id, job.percent]));
  assert.equal(byId['pipeline-a'], 0, '别的工程的进度不能写到 proj-A 上');
  assert.equal(byId['pipeline-b'], 70);
});

test('projectId:事件指向第三个工程且没有同 kind 运行行 → 不造假行', () => {
  const jobs = [running('pipeline-a', 'proj-A')];
  const next = mergeEventIntoJobs(jobs, event({ projectId: 'proj-C', percent: 70 }), 2000);
  assert.equal(next.length, 1);
  assert.equal(next[0].percent, 0);
});

test('projectId:事件带的工程在列表里不存在就不动任何行', () => {
  const jobs = [running('pipeline-a', 'proj-A'), running('analysis-1', 'proj-A')];
  const next = mergeEventIntoJobs(jobs, { task: 'analysis', phase: 'running', percent: 30, stage: 'ocr', projectId: 'proj-Z' }, 2000);
  assert.deepEqual(next.map((job) => job.stagePercents?.ocr ?? null), [null, null]);
});

test('projectId:状态永不由事件改成 done(只有主进程快照能给)', () => {
  const jobs = [running('pipeline-a', 'proj-A')];
  const next = mergeEventIntoJobs(jobs, event({ taskId: 'pipeline-a', projectId: 'proj-A', phase: 'done', stage: 'plan', percent: 100 }), 2000);
  assert.equal(next[0].status, 'running');
  assert.equal(next[0].stagePercents?.plan, 100);
});
