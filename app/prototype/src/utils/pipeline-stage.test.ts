/**
 * 产线状态带 selector（W1.2 / W7 驾驶舱加导出节点）：store 切片 → 五节点 done/active/blocked。
 * 运行:npx tsx --test src/utils/pipeline-stage.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derivePipelineStages } from './pipeline-stage.ts';

const base = {
  materialDir: '',
  tags: null,
  analyzing: false,
  points: [],
  selection: [],
  runPhase: 'idle' as const,
  tasks: [] as { kind: string; status: string; label?: string }[],
};

test('空工程:五节点全部 blocked,无 active;仅素材节点可达', () => {
  const result = derivePipelineStages(base);
  assert.deepEqual(
    result.map((n) => n.state),
    ['blocked', 'blocked', 'blocked', 'blocked', 'blocked'],
  );
  assert.equal(result.filter((n) => n.active).length, 0);
  assert.deepEqual(
    result.map((n) => n.reachable),
    [true, false, false, false, false],
  );
});

test('导入:materialDir 非空即 done;tags 非空也是 done', () => {
  const byDir = derivePipelineStages({ ...base, materialDir: 'D:/drama' });
  assert.equal(byDir[0].state, 'done');
  const byTags = derivePipelineStages({ ...base, tags: { episodes: [] } as never });
  assert.equal(byTags[0].state, 'done');
});

test('分析:analyzing=true 时 active;完成(tags 到达)后 done', () => {
  const running = derivePipelineStages({ ...base, materialDir: 'D:/drama', analyzing: true });
  assert.equal(running[1].state, 'active');
  assert.equal(running[1].active, true);
  const done = derivePipelineStages({
    ...base,
    materialDir: 'D:/drama',
    tags: { episodes: [{ episode: 1 }] } as never,
  });
  assert.equal(done[1].state, 'done');
});

test('打点:points>0 才 done,否则 blocked(已有导入时);已导入即可进打点(W7.1)', () => {
  const empty = derivePipelineStages({ ...base, materialDir: 'D:/drama', tags: { episodes: [] } as never });
  assert.equal(empty[2].state, 'blocked');
  assert.equal(empty[2].reachable, true);
  const marked = derivePipelineStages({
    ...base,
    materialDir: 'D:/drama',
    tags: { episodes: [] } as never,
    points: [{ point_id: 'p1' }] as never,
  });
  assert.equal(marked[2].state, 'done');
});

test('成片:runPhase=done 才 done;有 selection 也算可产出(active)', () => {
  const selected = derivePipelineStages({
    ...base,
    materialDir: 'D:/drama',
    tags: { episodes: [] } as never,
    points: [{ point_id: 'p1' }] as never,
    selection: [1],
  });
  assert.equal(selected[3].state, 'active');
  const exported = derivePipelineStages({
    ...base,
    materialDir: 'D:/drama',
    tags: { episodes: [] } as never,
    points: [{ point_id: 'p1' }] as never,
    selection: [1],
    runPhase: 'done',
  });
  assert.equal(exported[3].state, 'done');
});

test('导出节点:runPhase 直接映射;勾选未跑 = active;无勾选 = blocked', () => {
  const idle = derivePipelineStages({ ...base, materialDir: 'D:/drama' });
  assert.equal(idle[4].key, 'export');
  assert.equal(idle[4].state, 'blocked');
  const picked = derivePipelineStages({ ...base, materialDir: 'D:/drama', selection: [1, 2] });
  assert.equal(picked[4].state, 'active');
  const running = derivePipelineStages({ ...base, materialDir: 'D:/drama', selection: [1], runPhase: 'running' });
  assert.equal(running[4].state, 'active');
  const done = derivePipelineStages({ ...base, materialDir: 'D:/drama', runPhase: 'done' });
  assert.equal(done[4].state, 'done');
});

test('任务失败:对应节点 blocked 且带失败标记;产线失败同时标记成片与导出', () => {
  const failed = derivePipelineStages({
    ...base,
    materialDir: 'D:/drama',
    tasks: [{ kind: 'analysis', status: 'failed' }],
  });
  const analysis = failed[1];
  assert.equal(analysis.state, 'blocked');
  assert.equal(analysis.failed, true);
  const pipelineFailed = derivePipelineStages({
    ...base,
    materialDir: 'D:/drama',
    tasks: [{ kind: 'pipeline', status: 'failed' }],
  });
  assert.equal(pipelineFailed[3].failed, true);
  assert.equal(pipelineFailed[4].failed, true);
});

test('标签与目标阶段:节点带 label;targetStage 之前的节点 done,当前 active', () => {
  const result = derivePipelineStages({
    ...base,
    materialDir: 'D:/drama',
    tags: { episodes: [{ episode: 1 }] } as never,
  }, 3);
  assert.deepEqual(result.map((n) => n.label), ['素材', 'AI 识别', '高光', '组合', '导出']);
  assert.equal(result[0].state, 'done');
  assert.equal(result[1].state, 'done');
  assert.equal(result[2].active, true);
  assert.equal(result[2].state, 'active');
});

test('W7.1 当前步标识:识别完成仍停在步骤 2 时,识别节点保持 aria-current(active)不丢失', () => {
  const result = derivePipelineStages({
    ...base,
    materialDir: 'D:/drama',
    tags: { episodes: [{ episode: 1, pointCount: 3 }] } as never,
  }, 2);
  assert.equal(result[1].state, 'done');
  assert.equal(result[1].active, true, '当前阶段节点即使 done 也保持 active 行进标识');
});

test('W7.1 可达性:已导入后 打点/成片/导出 全部可点击(不以产出为门禁)', () => {
  const result = derivePipelineStages({ ...base, materialDir: 'D:/drama' });
  assert.deepEqual(
    result.map((n) => n.reachable),
    [true, true, true, true, true],
  );
  assert.equal(result[2].state, 'blocked', '没点时打点仍标 blocked,但可点击进入');
  const failedAnalysis = derivePipelineStages({
    ...base,
    materialDir: 'D:/drama',
    tasks: [{ kind: 'analysis', status: 'failed' }],
  });
  assert.equal(failedAnalysis[2].reachable, false, '分析失败时下游不可进');
});

test('F-D 步骤轨门禁:素材未导入时只有素材步可达,其余不可达(置灰+原因)', () => {
  const result = derivePipelineStages({ ...base });
  assert.deepEqual(
    result.map((n) => n.reachable),
    [true, false, false, false, false],
  );
  // 导入后立即放开(§4.1 跳步自由),与 W7.1 口径一致
  const imported = derivePipelineStages({ ...base, materialDir: 'D:/drama' });
  assert.deepEqual(
    imported.map((n) => n.reachable),
    [true, true, true, true, true],
  );
});
