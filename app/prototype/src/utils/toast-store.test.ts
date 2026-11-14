/**
 * toast.store 单测（W1.1 全局 Toast 统一）：
 * - push 入队并返回 id；tone 默认 info
 * - 3s 自动消失（fake timers）
 * - 上限 3 条，最旧的先出
 * - dismiss(id) 手动移除
 * - 相同消息连发去重（短时间内的重复 push 不堆叠）
 */
import assert from 'node:assert/strict';
import { test, mock } from 'node:test';

let useToastStore: typeof import('../stores/toast.store').useToastStore;

test('toast store', async (t) => {
  const clock = mock.timers;
  clock.enable({ apis: ['setTimeout'] });

  // 动态引入，确保 fake timers 先生效
  ({ useToastStore } = await import('../stores/toast.store'));

  const reset = () => {
    useToastStore.setState({ toasts: [] });
  };

  await t.test('push 入队并返回递增 id，tone 默认 info', () => {
    reset();
    const s = useToastStore.getState();
    const id1 = s.push('第一条');
    const id2 = s.push('第二条', 'success');
    assert.equal(id2, id1 + 1);
    const toasts = useToastStore.getState().toasts;
    assert.equal(toasts.length, 2);
    assert.deepEqual(
      toasts.map((x) => [x.message, x.tone]),
      [
        ['第一条', 'info'],
        ['第二条', 'success'],
      ],
    );
  });

  await t.test('3s 后自动消失', () => {
    reset();
    useToastStore.getState().push('会消失的');
    assert.equal(useToastStore.getState().toasts.length, 1);
    clock.tick(3000);
    assert.equal(useToastStore.getState().toasts.length, 0);
  });

  await t.test('上限 3 条，最旧的先出', () => {
    reset();
    const s = useToastStore.getState();
    s.push('a');
    s.push('b');
    s.push('c');
    s.push('d');
    const toasts = useToastStore.getState().toasts;
    assert.equal(toasts.length, 3);
    assert.deepEqual(
      toasts.map((x) => x.message),
      ['b', 'c', 'd'],
    );
  });

  await t.test('dismiss(id) 手动移除指定条目', () => {
    reset();
    const id = useToastStore.getState().push('点我消失');
    useToastStore.getState().dismiss(id);
    assert.equal(useToastStore.getState().toasts.length, 0);
  });

  await t.test('同消息短时间内连发去重', () => {
    reset();
    const s = useToastStore.getState();
    s.push('重复消息');
    s.push('重复消息');
    assert.equal(useToastStore.getState().toasts.length, 1);
  });

  clock.reset();
});
