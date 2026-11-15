/**
 * W5.3 批量工厂编排(纯函数)测试：多剧 → 批量分析→批量出片 的跨工程任务 DAG。
 * 规则：先分析后出片(出片依赖同剧分析完成)；已到出片阶段的剧跳过分析；
 * 分析/出片共享同一并发池(与主进程 task-queue 语义一致)。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBatchPlan,
  simulateBatchQueue,
  type BatchProjectInput,
} from './batch-factory';

const project = (id: string, title: string, stage = 1): BatchProjectInput => ({
  projectId: id,
  title,
  sourceDir: `E:/materials/${id}`,
  stage,
});

test('buildBatchPlan: 待分析剧生成 分析→出片 两步, 出片依赖同剧分析', () => {
  const plan = buildBatchPlan([project('p1', '剧一')]);
  assert.equal(plan.steps.length, 2);
  const [analysis, pipeline] = plan.steps;
  assert.equal(analysis.kind, 'analysis');
  assert.equal(pipeline.kind, 'pipeline');
  assert.deepEqual(pipeline.dependsOn, [analysis.id]);
  assert.equal(analysis.projectId, 'p1');
  assert.equal(pipeline.projectId, 'p1');
  assert.equal(analysis.title, '剧一');
});

test('buildBatchPlan: 已到出片阶段的剧跳过分析, 只排出片', () => {
  const plan = buildBatchPlan([project('p2', '剧二', 2)]);
  assert.equal(plan.steps.length, 1);
  assert.equal(plan.steps[0].kind, 'pipeline');
  assert.deepEqual(plan.steps[0].dependsOn, []);
});

test('buildBatchPlan: 混合批次保持剧顺序, 步骤按剧分组', () => {
  const plan = buildBatchPlan([
    project('a', '甲'),
    project('b', '乙', 3),
    project('c', '丙'),
  ]);
  assert.deepEqual(
    plan.projects.map((p) => p.projectId),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    plan.steps.map((s) => `${s.projectId}:${s.kind}`),
    ['a:analysis', 'a:pipeline', 'b:pipeline', 'c:analysis', 'c:pipeline'],
  );
  // 步骤 id 全局唯一
  const ids = new Set(plan.steps.map((s) => s.id));
  assert.equal(ids.size, plan.steps.length);
});

test('simulateBatchQueue: 5 部剧并发 2 —— 自动排满分析→出片队列', () => {
  const plan = buildBatchPlan([
    project('p1', '一'),
    project('p2', '二'),
    project('p3', '三'),
    project('p4', '四'),
    project('p5', '五'),
  ]);
  const events = simulateBatchQueue(plan, 2, { analysis: 4, pipeline: 6 });
  const starts = events.filter((e) => e.event === 'start');
  const finishes = events.filter((e) => e.event === 'finish');

  // 10 个步骤全部启动并完成
  assert.equal(starts.length, 10);
  assert.equal(finishes.length, 10);

  // t=0 时并发 2 的池被分析任务排满(前两剧先分析)
  const t0 = starts.filter((e) => e.time === 0);
  assert.equal(t0.length, 2);
  assert.ok(t0.every((e) => e.kind === 'analysis'));

  // DAG 依赖: 每部剧的出片必须在其分析完成之后启动
  for (const p of plan.projects) {
    const analysisFinish = events.find(
      (e) => e.stepId === p.steps[0].id && e.event === 'finish',
    );
    const pipelineStart = events.find(
      (e) => e.stepId === p.steps[1].id && e.event === 'start',
    );
    assert.ok(analysisFinish, `${p.projectId} 分析应完成`);
    assert.ok(pipelineStart, `${p.projectId} 出片应启动`);
    assert.ok(
      pipelineStart!.time >= analysisFinish!.time,
      `${p.projectId} 出片不得先于分析完成`,
    );
  }
});

test('simulateBatchQueue: 任意时刻运行数不超过并发上限', () => {
  const plan = buildBatchPlan([
    project('a', '甲'),
    project('b', '乙'),
    project('c', '丙'),
    project('d', '丁', 2),
  ]);
  const events = simulateBatchQueue(plan, 2, { analysis: 3, pipeline: 5 });
  const times = [...new Set(events.map((e) => e.time))].sort((x, y) => x - y);
  for (const t of times) {
    const running = events.filter(
      (e) => e.event === 'start' && e.time <= t,
    ).length - events.filter(
      (e) => e.event === 'finish' && e.time <= t,
    ).length;
    assert.ok(running <= 2, `t=${t} 运行数 ${running} 超过并发 2`);
  }
});

test('simulateBatchQueue: 并发 1 退化为严格串行(先分析后出片)', () => {
  const plan = buildBatchPlan([project('p1', '独苗'), project('p2', '后备')]);
  const events = simulateBatchQueue(plan, 1, { analysis: 2, pipeline: 2 });
  const starts = events.filter((e) => e.event === 'start');
  assert.deepEqual(
    starts.map((e) => e.stepId),
    ['batch-001-analysis', 'batch-001-pipeline', 'batch-002-analysis', 'batch-002-pipeline'],
  );
});
