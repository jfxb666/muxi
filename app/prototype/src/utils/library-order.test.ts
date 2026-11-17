import assert from 'node:assert/strict';
import test from 'node:test';
import { orderProjectsWithCurrentFirst } from './library-order';

const items = [
  { id: 'a', title: '剧一' },
  { id: 'b', title: '剧二' },
  { id: 'c', title: '剧三' },
];

test('currentId 命中项排到首位', () => {
  const result = orderProjectsWithCurrentFirst(items, 'b');
  assert.deepEqual(result.map((p) => p.id), ['b', 'a', 'c']);
});

test('其余项保持原相对顺序（稳定）', () => {
  const result = orderProjectsWithCurrentFirst(items, 'c');
  assert.deepEqual(result.map((p) => p.id), ['c', 'a', 'b']);
});

test('currentId 为 null 时原样返回', () => {
  const result = orderProjectsWithCurrentFirst(items, null);
  assert.deepEqual(result.map((p) => p.id), ['a', 'b', 'c']);
});

test('currentId 未命中时原样返回', () => {
  const result = orderProjectsWithCurrentFirst(items, 'missing');
  assert.deepEqual(result.map((p) => p.id), ['a', 'b', 'c']);
});

test('不修改入参数组', () => {
  const snapshot = items.map((p) => ({ ...p }));
  orderProjectsWithCurrentFirst(items, 'b');
  assert.deepEqual(items, snapshot);
});
