import assert from 'node:assert/strict';
import test from 'node:test';

/**
 * 写盘去抖的刷盘语义:整页跳转前必须能把挂起的写入立即落盘,
 * 否则最近工程/候选判断这类要跨页面读的状态会丢。
 * (只测纯调度逻辑,不依赖真实 Electron 桥)
 */
test('flushPendingWrite runs the pending save and resolves the original promise', async () => {
  const { createPersistQueue } = await import('./desktop-state.ts');
  const calls: Array<[string, unknown]> = [];
  const queue = createPersistQueue(async (key: string, value: unknown) => {
    calls.push([key, value]);
    return true;
  }, 250);

  const promise = queue.write('k1', { projectId: 'p1' });
  assert.deepEqual(calls, [], '去抖窗口内不立刻写');
  assert.equal(await queue.flushAll(), true);
  assert.deepEqual(calls, [['k1', { projectId: 'p1' }]], '刷盘立刻写一次');
  assert.equal(await promise, true, '原 promise 仍返回真实保存结果');
});

test('flushAll reports the last save result and is a no-op when nothing is pending', async () => {
  const { createPersistQueue } = await import('./desktop-state.ts');
  let fail = false;
  const queue = createPersistQueue(async () => !fail, 250);
  assert.equal(await queue.flushAll(), true, '没有挂起写入视为已同步');
  void queue.write('k2', 1);
  fail = true;
  assert.equal(await queue.flushAll(), false, '保存失败如实返回 false');
});
