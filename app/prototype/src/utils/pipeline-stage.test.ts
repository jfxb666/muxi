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

test('空工程:五节点全部 blocked,无 active', () => {
  const result = derivePipelineStages(base);
  assert.deepEqual(
    result.map((n) => n.state),
    ['blocked', 'blocked', 'blocked', 'blocked', 'blocked'],
  );
  assert.equal(result.filter((n) => n.active).length, 0);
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

test('打点:points>0 才 done,否则 blocked(已有导入时)', () => {
  const empty = derivePipelineStages({ ...base, materialDir: 'D:/drama', tags: { episodes: [] } as never });
  assert.equal(empty[2].state, 'blocked');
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
  }, 2);
  assert.deepEqual(result.map((n) => n.label), ['素材', '分析', '打点', '成片', '导出']);
  assert.equal(result[0].state, 'done');
  assert.equal(result[1].state, 'done');
  assert.equal(result[2].active, true);
  assert.equal(result[2].state, 'active');
});
