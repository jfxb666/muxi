/**
 * 显式空集的语义:候选一个都没采纳时,预估必须按"空集"发出去,
 * 让组合器返回 0 条并给过滤提示;绝不能退化成 undefined(未传 = 全部点),
 * 否则界面会显示一批用户没采纳过的组合。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAcceptedIds } from './selection-compose';
import { runEstimate } from './selection-estimate';
import type { AiPoint } from '../desktop/bridge';

const point = (id: string): AiPoint => ({
  point_id: id,
  sub_index: 0,
  episode: 1,
  start_ms: 0,
  end_ms: 1000,
  content: '',
  description: '',
  tag: '',
  type: 'highlight',
  score: 80,
});

test('没有任何采纳点时,pointIds 是空数组而不是 undefined', () => {
  const ids = resolveAcceptedIds([point('a'), point('b')], { a: 'rejected', b: 'pending' });
  assert.deepEqual(ids, []);
});

test('空数组会原样透传给桥,不被当成未传', async () => {
  const calls: Array<string[] | undefined> = [];
  const port = {
    comboEstimate: async (_overrides: Record<string, unknown>, pointIds?: string[]) => {
      calls.push(pointIds);
      return { total: 0, available: 0, headQuota: 0, tailQuota: 0, warnings: ['已按采纳候选过滤'], combos: [] };
    },
  };
  const result = await runEstimate(port, {}, resolveAcceptedIds([point('a')], {}));
  assert.deepEqual(calls, [[]], '必须真的传 []');
  assert.equal(result?.available, 0);
});
