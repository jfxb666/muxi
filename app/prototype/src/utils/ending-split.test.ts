import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitEndings } from './ending-split';

type Probe = { path: string; durationSec: number };

const probes = (specs: Array<[string, number]>): Probe[] =>
  specs.map(([path, durationSec]) => ({ path, durationSec }));

/** 按均分公式(余数从第 1 段起依次多分)把平铺结果切回各段,供断言分组 */
const sliceSegments = <T,>(flat: T[], segmentCount: number): T[][] => {
  const m = flat.length;
  const base = Math.floor(m / segmentCount);
  const extra = m % segmentCount;
  const groups: T[][] = [];
  let cursor = 0;
  for (let j = 0; j < segmentCount; j += 1) {
    const count = base + (j < extra ? 1 : 0);
    groups.push(flat.slice(cursor, cursor + count));
    cursor += count;
  }
  return groups;
};

// ---- 均分与余数 ----

test('splitEndings: 整除时每段数量相等', () => {
  const result = splitEndings(probes([['a.mp4', 5], ['b.mp4', 5], ['c.mp4', 5], ['d.mp4', 5]]), 2);
  assert.deepEqual(sliceSegments(result, 2).map((g) => g.length), [2, 2]);
});

test('splitEndings: 余数从第 1 段起依次多分', () => {
  const five = splitEndings(probes([['a.mp4', 5], ['b.mp4', 5], ['c.mp4', 5], ['d.mp4', 5], ['e.mp4', 5]]), 2);
  assert.deepEqual(sliceSegments(five, 2).map((g) => g.length), [3, 2]);
  const seven = splitEndings(
    probes([['a.mp4', 5], ['b.mp4', 5], ['c.mp4', 5], ['d.mp4', 5], ['e.mp4', 5], ['f.mp4', 5], ['g.mp4', 5]]),
    3,
  );
  assert.deepEqual(sliceSegments(seven, 3).map((g) => g.length), [3, 2, 2]);
});

test('splitEndings: 平铺结果不丢项且只做注解', () => {
  const input = probes([['a.mp4', 5], ['b.mp4', 5]]);
  const result = splitEndings(input, 2);
  assert.equal(result.length, 2);
  assert.deepEqual(
    result.map((item) => ({ path: item.path, durationSec: item.durationSec })),
    input,
  );
});

test('splitEndings: 空清单返回空数组', () => {
  assert.deepEqual(splitEndings([], 3), []);
});

test('splitEndings: 段数多于条数时允许空段在尾部', () => {
  const result = splitEndings(probes([['a.mp4', 5], ['b.mp4', 5]]), 3);
  assert.deepEqual(sliceSegments(result, 3).map((g) => g.length), [1, 1, 0]);
});

// ---- 相邻约束 ----

test('splitEndings: 同一片尾相邻分配不落同段', () => {
  const result = splitEndings(probes([['e1.mp4', 5], ['e1.mp4', 5], ['e2.mp4', 5], ['e2.mp4', 5]]), 2);
  const segments = sliceSegments(result, 2);
  for (const group of segments) {
    for (let i = 1; i < group.length; i += 1) {
      assert.notEqual(group[i].path, group[i - 1].path);
    }
  }
});

test('splitEndings: 同一片尾三条时三条各落一段', () => {
  const result = splitEndings(probes([['e1.mp4', 5], ['e1.mp4', 5], ['e1.mp4', 5]]), 3);
  const segments = sliceSegments(result, 3);
  assert.deepEqual(segments.map((g) => g.filter((item) => item.path === 'e1.mp4').length), [1, 1, 1]);
});

// ---- 越界标黄 ----

test('splitEndings: 时长越界(<1s 或 >15s)标 warn 不阻断', () => {
  const result = splitEndings(probes([['short.mp4', 0.5], ['ok.mp4', 8], ['long.mp4', 15.5]]), 1);
  assert.deepEqual(
    result.map((item) => item.warn),
    [true, false, true],
  );
  assert.equal(result.length, 3);
});

test('splitEndings: 时长恰在边界(1s 与 15s)不标警', () => {
  const result = splitEndings(probes([['a.mp4', 1], ['b.mp4', 15]]), 1);
  assert.deepEqual(
    result.map((item) => item.warn),
    [false, false],
  );
});
