/**
 * PRD v4.3 §9.1:事件契约归一测试(前端侧)。
 * 覆盖 phase 归一(老 run→running、probing→running)、stage 归一(legacy→snapshot、ai→llm-batch)、
 * 以及「task 是链路名,不能当阶段」这条最重要的规则。
 * 运行:npx tsx --test src/utils/job-event.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindOfTask, normalizePhase, normalizeStage, stageFromEvent } from './job-event';

test('normalizePhase:老脚本的 run/probing 都归 running,非法值兜底 running', () => {
  assert.equal(normalizePhase('run'), 'running');
  assert.equal(normalizePhase('probing'), 'running');
  assert.equal(normalizePhase('start'), 'start');
  assert.equal(normalizePhase('done'), 'done');
  assert.equal(normalizePhase('error'), 'error');
  assert.equal(normalizePhase('wat'), 'running');
  assert.equal(normalizePhase(undefined), 'running');
});

test('normalizeStage:契约阶段原样,旧名映射,未知丢弃', () => {
  assert.equal(normalizeStage('ocr'), 'ocr');
  assert.equal(normalizeStage('legacy'), 'snapshot');
  assert.equal(normalizeStage('ai'), 'llm-batch');
  assert.equal(normalizeStage('text'), '');
  assert.equal(normalizeStage(undefined), '');
});

test('stageFromEvent:stage 优先,task 永不当阶段', () => {
  assert.equal(stageFromEvent({ task: 'pipeline', phase: 'run', percent: 10, stage: 'plan' }), 'plan');
  assert.equal(stageFromEvent({ task: 'pipeline', phase: 'run', percent: 10, pipelineTask: 'draft' }), 'draft');
  // 老事件只把阶段塞在 phase 里
  assert.equal(stageFromEvent({ task: 'pipeline', phase: 'run', percent: 10 }), '');
  assert.equal(stageFromEvent({ task: 'ocr', phase: 'run', percent: 10 }), '');
  assert.equal(stageFromEvent({ task: 'pipeline', phase: 'run', percent: 10, stage: 'weird', pipelineTask: 'render' }), 'render');
});

test('kindOfTask:ai-analyze 独立,其余归 analysis', () => {
  assert.equal(kindOfTask('pipeline'), 'pipeline');
  assert.equal(kindOfTask('ai-analyze'), 'ai-analyze');
  assert.equal(kindOfTask('analysis'), 'analysis');
  assert.equal(kindOfTask(undefined), 'analysis');
});