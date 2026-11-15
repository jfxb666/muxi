/**
 * 项目库行式状态 selector（W1.3 E1）。
 * 运行:npx tsx --test src/utils/project-row-status.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveProjectRowStatus } from './project-row-status.ts';

test('未分析工程:分析节点 blocked,按钮=分析(stage1)', () => {
  const s = deriveProjectRowStatus({ stage: 1, analysisRunning: false });
  assert.deepEqual(
    s.nodes.map((n) => n.state),
    ['done', 'blocked', 'blocked', 'blocked'],
  );
  assert.equal(s.action, 'analyze');
  assert.equal(s.actionLabel, '分析');
  assert.equal(s.targetStage, 1);
});

test('分析中工程:分析节点 active,按钮=查看队列', () => {
  const s = deriveProjectRowStatus({ stage: 1, analysisRunning: true });
  assert.equal(s.nodes[1].state, 'active');
  assert.equal(s.action, 'queue');
  assert.equal(s.actionLabel, '查看队列');
  assert.equal(s.targetStage, 1);
});

test('已分析工程(stage2):打点节点 done,按钮=继续(stage2)', () => {
  const s = deriveProjectRowStatus({ stage: 2, analysisRunning: false });
  assert.deepEqual(
    s.nodes.map((n) => n.state),
    ['done', 'done', 'done', 'blocked'],
  );
  assert.equal(s.action, 'continue');
  assert.equal(s.actionLabel, '继续');
  assert.equal(s.targetStage, 2);
});

test('可成片工程(stage3):四节点全 done,按钮=出片(stage3)', () => {
  const s = deriveProjectRowStatus({ stage: 3, analysisRunning: false });
  assert.deepEqual(
    s.nodes.map((n) => n.state),
    ['done', 'done', 'done', 'done'],
  );
  assert.equal(s.action, 'export');
  assert.equal(s.actionLabel, '出片');
  assert.equal(s.targetStage, 3);
});

test('stage 越界收敛:0 当 1,9 当 3,负数当 1', () => {
  assert.equal(deriveProjectRowStatus({ stage: 0, analysisRunning: false }).action, 'analyze');
  assert.equal(deriveProjectRowStatus({ stage: 9, analysisRunning: false }).action, 'export');
  assert.equal(deriveProjectRowStatus({ stage: -2, analysisRunning: false }).action, 'analyze');
});
