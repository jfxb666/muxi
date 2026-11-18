import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePlaybackSegments } from './playback-segments';

/** 真实 offsets 形状的片段:每个 segment 已是集内秒与时长 */
const segment = (episode: number, atSec: number, durationSec: number) => ({
  episode,
  path: `E:/drama/${episode}.mp4`,
  atSec,
  durationSec,
});

test('单段 full 输出整段一个区间,整组偏移从 0 开始', () => {
  const out = resolvePlaybackSegments({ segments: [segment(1, 12, 90)], window: 'full' });
  assert.deepEqual(out, {
    ok: true,
    window: 'full',
    totalSec: 90,
    spans: [{ episode: 1, path: 'E:/drama/1.mp4', fromSec: 12, toSec: 102, spanStartSec: 0, spanEndSec: 90 }],
  });
});

test('跨两段 full 保留播放顺序与各自集内偏移', () => {
  const out = resolvePlaybackSegments({
    segments: [segment(1, 100, 40), segment(2, 5, 60)],
    window: 'full',
  });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.totalSec, 100);
  assert.deepEqual(out.spans.map((span) => [span.episode, span.fromSec, span.spanStartSec, span.spanEndSec]), [
    [1, 100, 0, 40],
    [2, 5, 40, 100],
  ]);
});

test('head5 从整组 0 秒起只取前 5 秒,不足 5 秒时播放全组', () => {
  const head = resolvePlaybackSegments({ segments: [segment(1, 10, 30)], window: 'head5' });
  assert.equal(head.ok, true);
  if (!head.ok) return;
  assert.equal(head.totalSec, 5);
  assert.deepEqual(head.spans.map((s) => [s.fromSec, s.toSec]), [[10, 15]]);

  const short = resolvePlaybackSegments({ segments: [segment(1, 10, 3.2)], window: 'head5' });
  assert.equal(short.ok, true);
  if (!short.ok) return;
  assert.equal(short.totalSec, 3.2);
});

test('head5 跨两段时在第二段从集内起点继续,不跳回 0', () => {
  const out = resolvePlaybackSegments({
    segments: [segment(1, 250, 3), segment(2, 40, 20)],
    window: 'head5',
  });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.totalSec, 5);
  assert.deepEqual(out.spans.map((s) => [s.episode, s.fromSec, s.toSec]), [
    [1, 250, 253],
    [2, 40, 42],
  ]);
});

test('tail5 从整组末尾向前 5 秒,可跨两段以上', () => {
  const out = resolvePlaybackSegments({
    segments: [segment(1, 0, 2), segment(2, 30, 2), segment(3, 60, 4)],
    window: 'tail5',
  });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.totalSec, 5);
  // 组总长 8 秒 → 从第 3 秒起:第 1 段整段(0..2)在窗口外,第 2 段 1..3、第 3 段 3..5
  assert.deepEqual(out.spans.map((s) => [s.episode, s.fromSec, s.toSec, s.spanStartSec]), [
    [2, 31, 32, 0],
    [3, 60, 64, 1],
  ]);
});

test('tail5 在整组不足 5 秒时从 0 秒播放全组', () => {
  const out = resolvePlaybackSegments({ segments: [segment(1, 0, 1.5), segment(2, 0, 2)], window: 'tail5' });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.totalSec, 3.5);
  assert.equal(out.spans.length, 2);
});

test('空片段、0/负/NaN 区间给真实原因而不是空画面', () => {
  assert.deepEqual(resolvePlaybackSegments({ segments: [], window: 'full' }), {
    ok: false,
    window: 'full',
    reason: '这条组合没有可播放的原片片段',
  });
  const bad = resolvePlaybackSegments({
    segments: [
      { episode: 1, path: 'a.mp4', atSec: Number.NaN, durationSec: 10 },
      { episode: 2, path: 'b.mp4', atSec: 0, durationSec: -5 },
      { episode: 3, path: '', atSec: 0, durationSec: 10 },
      { episode: 4, path: 'd.mp4', atSec: 0, durationSec: 0 },
    ],
    window: 'full',
  });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.equal(bad.reason, '这条组合没有可播放的原片片段');
});

test('单条目非法但其余合法时只丢非法条目并如实保留', () => {
  const out = resolvePlaybackSegments({
    segments: [
      { episode: 1, path: 'a.mp4', atSec: 0, durationSec: 4 },
      { episode: 2, path: 'b.mp4', atSec: Number.POSITIVE_INFINITY, durationSec: 4 },
    ],
    window: 'full',
  });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.spans.length, 1);
  assert.equal(out.totalSec, 4);
});

test('输入片段数组不被修改', () => {
  const segments = [segment(1, 10, 30), segment(2, 0, 5)];
  const snapshot = JSON.parse(JSON.stringify(segments));
  resolvePlaybackSegments({ segments, window: 'tail5' });
  assert.deepEqual(segments, snapshot);
});