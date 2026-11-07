import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineArtifacts } from "../src/desktop/bridge.ts";
import {
  SENTENCE_BARS_BUCKET_COUNT,
  episodesOf,
  formatClipped,
  locateAbsSecond,
  planEndpointCards,
  sentenceBars,
  subsOfEpisode,
} from "../src/utils/transcript-mapping.ts";

/** 合成产物:3 集(offsets 累计起点 0/100/200)+ 2 条切点 + 3 行台词 */
const makeArtifacts = (): PipelineArtifacts => ({
  ok: true,
  workDir: "W",
  plan: {
    ok: true,
    skipped: 0,
    rows: [
      { no: 1, start: 12.5, end: 120, tail: "05", title: "开场钩子", open: " opener ", endq: "endq1" },
      { no: 2, start: 100, end: 240, tail: "06", title: "反转收尾", open: "o2", endq: "e2" },
    ],
  },
  offsets: {
    ok: true,
    total: 300,
    files: [
      { n: 1, dur: 100, start: 0, name: "EP01.mp4", w: 1280, h: 720, fps: 30 },
      { n: 2, dur: 100, start: 100, name: "EP02.mp4", w: 1280, h: 720, fps: 30 },
      { n: 3, dur: 100, start: 200, name: "EP03.mp4", w: 1280, h: 720, fps: 30 },
    ],
  },
  subs: {
    ok: true,
    skipped: 0,
    rows: [
      { n: 2, a: 1, b: 2, aAbs: 101, bAbs: 102, text: "B 行" },
      { n: 2, a: 0, b: 1, aAbs: 100, bAbs: 101, text: "A 行" },
      { n: 1, a: 5, b: 6, aAbs: 5, bAbs: 6, text: "第一集台词" },
    ],
  },
  specDraft: null,
  result: null,
  missing: [],
});

test("locateAbsSecond: 文件内秒换算与边界归属(最后一个 start<=t)", () => {
  const files = makeArtifacts().offsets?.files ?? [];
  assert.deepEqual(locateAbsSecond(files, 12.5), { n: 1, name: "EP01.mp4", at: 12.5 });
  // 边界:t 恰好等于下一个文件的累计起点 → 归属后一个文件,at=0
  assert.deepEqual(locateAbsSecond(files, 100), { n: 2, name: "EP02.mp4", at: 0 });
  // 超出最后文件时长 → 收口到 dur
  assert.deepEqual(locateAbsSecond(files, 350), { n: 3, name: "EP03.mp4", at: 100 });
  // 早于第一个文件 / 非法值 → null
  assert.equal(locateAbsSecond(files, -1), null);
  assert.equal(locateAbsSecond(files, Number.NaN), null);
  assert.equal(locateAbsSecond([], 5), null);
});

test("formatClipped: 分:秒.s 时间码", () => {
  assert.equal(formatClipped(0), "0:00.0");
  assert.equal(formatClipped(12.5), "0:12.5");
  assert.equal(formatClipped(754.26), "12:34.2");
  assert.equal(formatClipped(-3), "—");
});

test("episodesOf: usedCount 按起点集/终点集实算(边界秒归后一集)", () => {
  const episodes = episodesOf(makeArtifacts());
  assert.equal(episodes.length, 3);
  // 行1:start 12.5 → 集1;end 120 → 集2。行2:start 100(边界) → 集2;end 240 → 集3
  assert.deepEqual(
    episodes.map((ep) => ep.usedCount),
    [1, 2, 1],
  );
  assert.deepEqual(
    episodes.map((ep) => ep.name),
    ["EP01.mp4", "EP02.mp4", "EP03.mp4"],
  );
  assert.equal(episodes[0].dur, 100);
  // 无产物 → 空列表
  assert.deepEqual(episodesOf(null), []);
});

test("subsOfEpisode: 按集过滤并按 aAbs 升序,保留文件内 a/b", () => {
  const subs = subsOfEpisode(makeArtifacts(), 2);
  assert.deepEqual(
    subs.map((row) => row.text),
    ["A 行", "B 行"],
  );
  assert.deepEqual(subs[0], { aAbs: 100, bAbs: 101, a: 0, b: 1, text: "A 行" });
  assert.deepEqual(subsOfEpisode(makeArtifacts(), 99), []);
});

test("sentenceBars: 48 桶落桶并按最大桶归一化", () => {
  const rows = subsOfEpisode(makeArtifacts(), 2).concat(subsOfEpisode(makeArtifacts(), 1));
  const bars = sentenceBars(rows, 300);
  assert.equal(bars.length, SENTENCE_BARS_BUCKET_COUNT);
  // aAbs 5 → 桶0;100/101 → 桶16;最大桶计数 2 → 归一化 1
  assert.equal(bars[0], 0.5);
  assert.equal(bars[16], 1);
  assert.equal(bars[47], 0);
  // aAbs 恰好等于 total → 收口到末桶
  const edge = sentenceBars([{ aAbs: 300 }], 300);
  assert.equal(edge[47], 1);
  // total 缺失 → 全 0
  assert.deepEqual(sentenceBars(rows, null), new Array(SENTENCE_BARS_BUCKET_COUNT).fill(0));
});

test("planEndpointCards: plan 行 → 候选卡(时间码换算)", () => {
  const cards = planEndpointCards(makeArtifacts());
  assert.equal(cards.length, 2);
  assert.deepEqual(cards[0], {
    no: 1,
    title: "开场钩子",
    open: " opener ",
    endq: "endq1",
    startPoint: "EP01.mp4 @ 0:12.5",
    endPoint: "EP02.mp4 @ 0:20.0",
  });
  assert.equal(cards[1].startPoint, "EP02.mp4 @ 0:00.0");
  assert.equal(cards[1].endPoint, "EP03.mp4 @ 0:40.0");
  assert.deepEqual(planEndpointCards(null), []);
});
