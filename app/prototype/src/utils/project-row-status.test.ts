/**
 * 项目库行式状态 selector（W1.3 E1 / v5 五步）。
 * 运行:npx tsx --test src/utils/project-row-status.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveProjectRowStatus } from './project-row-status.ts';

test('未识别工程:识别节点 blocked,按钮=识别(进②)', () => {
  const s = deriveProjectRowStatus({ stage: 1, analysisRunning: false });
  assert.deepEqual(
    s.nodes.map((n) => n.state),
    ['done', 'blocked', 'blocked', 'blocked', 'blocked'],
  );
  assert.equal(s.action, 'analyze');
  assert.equal(s.actionLabel, '识别');
  assert.equal(s.targetStage, 2);
});

test('识别中工程:识别节点 active,按钮=查看队列(进②看进度)', () => {
  const s = deriveProjectRowStatus({ stage: 2, analysisRunning: true });
  assert.equal(s.nodes[1].state, 'active');
  assert.equal(s.action, 'queue');
  assert.equal(s.actionLabel, '查看队列');
  assert.equal(s.targetStage, 2);
});

test('高光阶段工程(旧值 stage2→新 stage3):识别 done,按钮=继续(进③)', () => {
  // 注:registry.stage 当前只可能收到旧三段值(渲染层暂不回写 stage),
  // 输入 2 按语义映射为五步的 3(高光)
  const s = deriveProjectRowStatus({ stage: 2, analysisRunning: false });
  assert.deepEqual(
    s.nodes.map((n) => n.state),
    ['done', 'done', 'blocked', 'blocked', 'blocked'],
  );
  assert.equal(s.action, 'continue');
  assert.equal(s.actionLabel, '继续');
  assert.equal(s.targetStage, 3);
});

test('旧值 stage3(成片+导出)→ 新 stage4:高光 done,按钮=继续(进③回改点)', () => {
  const s = deriveProjectRowStatus({ stage: 3, analysisRunning: false });
  assert.deepEqual(
    s.nodes.map((n) => n.state),
    ['done', 'done', 'done', 'blocked', 'blocked'],
  );
  assert.equal(s.action, 'continue');
  assert.equal(s.targetStage, 3);
});

test('可出片工程(stage5):按钮=出片(进⑤)', () => {
  const s = deriveProjectRowStatus({ stage: 5, analysisRunning: false });
  assert.deepEqual(
    s.nodes.map((n) => n.state),
    ['done', 'done', 'done', 'done', 'blocked'],
  );
  assert.equal(s.action, 'export');
  assert.equal(s.actionLabel, '出片');
  assert.equal(s.targetStage, 5);
});

test('旧持久值兼容:三段 stage 2(识别+打点)→ 高光(stage3),3(成片+导出)→ 组合(stage4)', () => {
  assert.equal(deriveProjectRowStatus({ stage: 2, analysisRunning: false }).targetStage, 3);
  const legacy3 = deriveProjectRowStatus({ stage: 3, analysisRunning: false });
  assert.equal(legacy3.nodes[2].state, 'done');
});

test('stage 越界收敛:0 当 1,9 当 5,负数当 1', () => {
  assert.equal(deriveProjectRowStatus({ stage: 0, analysisRunning: false }).action, 'analyze');
  assert.equal(deriveProjectRowStatus({ stage: 9, analysisRunning: false }).action, 'export');
  assert.equal(deriveProjectRowStatus({ stage: -2, analysisRunning: false }).action, 'analyze');
});
