import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  jobPatchFromEvent,
  normalizePhase,
  normalizeStage,
  projectProgressEvent,
} from './job-events.cjs';
import { STAGE_WEIGHTS } from './job.cjs';

// -- §9.1 事件契约归一 -------------------------------------------------------

describe('projectProgressEvent(§9.1 契约)', () => {
  test('产线事件:stage 取原 task,phase run → running,带上 taskId/projectId', () => {
    const event = projectProgressEvent(
      { task: 'pipeline', pipelineTask: 'ocr', phase: 'run', percent: 41, current: 3, total: 12, file: '03.mp4' },
      { kind: 'pipeline', taskId: 'm1-x', projectId: 'p1' },
    );
    assert.deepEqual(event, {
      task: 'pipeline',
      taskId: 'm1-x',
      projectId: 'p1',
      stage: 'ocr',
      phase: 'running',
      percent: 41,
      current: 3,
      total: 12,
      file: '03.mp4',
    });
  });

  test('stage 缺省回落 phase:分析链 probe/ocr/merge 靠这条', () => {
    const event = projectProgressEvent({ task: 'analysis', phase: 'ocr', percent: 50 }, { kind: 'analysis' });
    assert.equal(event.stage, 'ocr');
    assert.equal(event.phase, 'running');
  });

  test('stagePercent 原样透传并夹在 0–100(percent 是整条线)', () => {
    const event = projectProgressEvent(
      { task: 'pipeline', pipelineTask: 'ocr', phase: 'run', percent: 41, stagePercent: 62.4 },
      { kind: 'pipeline' },
    );
    assert.equal(event.percent, 41);
    assert.equal(event.stagePercent, 62.4);
    const clamped = projectProgressEvent({ task: 'pipeline', stage: 'ocr', phase: 'run', percent: 1, stagePercent: 240 }, { kind: 'pipeline' });
    assert.equal(clamped.stagePercent, 100);
    const missing = projectProgressEvent({ task: 'pipeline', stage: 'ocr', phase: 'run', percent: 1 }, { kind: 'pipeline' });
    assert.equal(missing.stagePercent, undefined);
  });

  test('新字段 stage/unit 优先;ai → llm-batch 归一并带单位', () => {
    const event = projectProgressEvent(
      { task: 'ai-analyze', stage: 'ai', unit: 'batch', phase: 'running', percent: 30, current: 2, total: 8 },
      { kind: 'ai-analyze', taskId: 'j2' },
    );
    assert.equal(event.stage, 'llm-batch');
    assert.equal(event.unit, 'batch');
    assert.equal(event.task, 'ai-analyze');
  });

  test('未知 phase → running;合法 phase 原样保留;probing 老语义保留', () => {
    assert.equal(normalizePhase('weird'), 'running');
    assert.equal(normalizePhase('done'), 'done');
    assert.equal(normalizePhase('probing'), 'probing');
    assert.equal(projectProgressEvent({ task: 'analysis', phase: 'probing' }, { kind: 'analysis' }).phase, 'probing');
  });

  test('非法 unit 丢弃;百分比与计数夹到合理区间', () => {
    const event = projectProgressEvent(
      { task: 'pipeline', stage: 'render', phase: 'running', percent: 140, current: -2, total: 3, unit: 'frame' },
      { kind: 'pipeline', taskId: 't' },
    );
    assert.equal(event.percent, 100);
    assert.equal(event.current, 0);
    assert.equal(Object.hasOwn(event, 'unit'), false);
  });

  test('空/坏 payload 不抛错,产出一条保守事件', () => {
    for (const bad of [null, undefined, 'x', 3]) {
      const event = projectProgressEvent(bad, { kind: 'pipeline', taskId: 'k' });
      assert.equal(event.task, 'pipeline');
      assert.equal(event.phase, 'running');
      assert.equal(event.percent, 0);
    }
    assert.equal(normalizeStage(''), '');
  });
});

// -- 事件 → Job 补丁 ---------------------------------------------------------

describe('jobPatchFromEvent(事件推进 Job)', () => {
  test('start 进入阶段并置 running;running 推进本阶段百分比;done 打满', () => {
    assert.deepEqual(jobPatchFromEvent({ stage: 'plan', phase: 'start', percent: 0 }), {
      status: 'running', stage: 'plan', stagePercent: 0,
    });
    assert.deepEqual(jobPatchFromEvent({ stage: 'plan', phase: 'running', percent: 40, current: 2, total: 5, unit: 'clip' }), {
      status: 'running', stage: 'plan', stagePercent: 40, current: 2, total: 5, unit: 'clip',
    });
    const done = jobPatchFromEvent({ stage: 'plan', phase: 'done', percent: 100 }, { nextStage: 'validate' });
    assert.equal(done.stagePercent, 100);
    assert.equal(done.next, 'validate');
  });

  test('整条链路走一遍:每个阶段 done 后下一阶段 start,合成进度单调不降', () => {
    let stagePercents = {};
    const stages = ['plan', 'validate', 'draft', 'verify', 'template', 'snapshot', 'render'];
    const seen = [];
    const compose = () => {
      let sum = 0;
      for (const [stage, weight] of Object.entries(STAGE_WEIGHTS.pipeline)) sum += weight * (stagePercents[stage] ?? 0);
      return Math.round(sum / 100);
    };
    const apply = (event) => {
      const patch = jobPatchFromEvent(event);
      if (patch.stage) stagePercents = { ...stagePercents, [patch.stage]: patch.stagePercent ?? stagePercents[patch.stage] ?? 0 };
      seen.push(compose());
    };
    for (const stage of stages) {
      apply({ stage, phase: 'start', percent: 0 });
      apply({ stage, phase: 'running', percent: 50 });
      apply({ stage, phase: 'done', percent: 100 });
    }
    for (let i = 1; i < seen.length; i += 1) {
      assert.ok(seen[i] >= seen[i - 1], `进度不应回退:${seen[i - 1]} → ${seen[i]}`);
    }
    assert.equal(seen.at(-1), 100);
  });
});