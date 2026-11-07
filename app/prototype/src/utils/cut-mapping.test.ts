/**
 * absToFileAt / buildTimelineCuts 换算纯函数测试。
 * 运行:pnpm --filter prototype exec tsx --test src/utils/cut-mapping.test.ts
 * 语义基准:plan.tsv start/end 全剧绝对秒;offsets.files[].start 各文件累计起点;
 * 绝对秒 t → 最后一个 start<=t 的文件,at = t - start。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absToFileAt, buildTimelineCuts, fmtMMSS } from './cut-mapping.ts';
import type { OffsetsFile, PlanRow } from '../desktop/bridge';

const files: OffsetsFile[] = [
  { n: 1, dur: 100, start: 0, name: 'EP01.mp4', w: 1280, h: 720, fps: 30 },
  { n: 2, dur: 80, start: 100, name: 'EP02.mp4', w: 1280, h: 720, fps: 30 },
  { n: 3, dur: 90, start: 180, name: 'EP03.mp4', w: 1280, h: 720, fps: 30 },
];

test('absToFileAt: t=0 落在第一个文件起点 at=0', () => {
  assert.deepEqual(absToFileAt(0, files), { file: 1, at: 0 });
});

test('absToFileAt: 文件中段与跨文件换算', () => {
  assert.deepEqual(absToFileAt(50, files), { file: 1, at: 50 });
  assert.deepEqual(absToFileAt(150, files), { file: 2, at: 50 });
  assert.deepEqual(absToFileAt(220, files), { file: 3, at: 40 });
});

test('absToFileAt: 文件边界归属后一个文件(at=0)', () => {
  assert.deepEqual(absToFileAt(100, files), { file: 2, at: 0 });
  assert.deepEqual(absToFileAt(180, files), { file: 3, at: 0 });
});

test('absToFileAt: 文件末尾(t=末文件 start+dur)落在末文件、at=dur', () => {
  assert.deepEqual(absToFileAt(270, files), { file: 3, at: 90 });
});

test('absToFileAt: 负数 → null', () => {
  assert.equal(absToFileAt(-5, files), null);
});

test('absToFileAt: 空 files → null', () => {
  assert.equal(absToFileAt(10, []), null);
});

test('absToFileAt: 超出总时长 → 末文件、at 超出其时长(播放侧按文件尾截停)', () => {
  assert.deepEqual(absToFileAt(400, files), { file: 3, at: 220 });
});

test('absToFileAt: start 为 null 的文件跳过;n 缺失按位置兜底', () => {
  const partial: OffsetsFile[] = [
    { n: null, dur: null, start: null, name: 'a.mp4', w: null, h: null, fps: null },
    { n: null, dur: 60, start: 0, name: 'b.mp4', w: null, h: null, fps: null },
  ];
  assert.deepEqual(absToFileAt(10, partial), { file: 2, at: 10 });
});

test('buildTimelineCuts: 绝对秒换算 + seconds + 展示投影', () => {
  const rows: PlanRow[] = [
    { no: 2, start: 150, end: 170.4, tail: '1', title: '夺婿归来', open: '开头句', endq: '结尾句' },
  ];
  const cuts = buildTimelineCuts(rows, files);
  assert.equal(cuts.length, 1);
  const cut = cuts[0];
  assert.deepEqual(
    { no: cut.no, startFile: cut.startFile, startAt: cut.startAt, endFile: cut.endFile, endAt: cut.endAt },
    { no: 2, startFile: 2, startAt: 50, endFile: 2, endAt: 70.4 },
  );
  assert.ok(Math.abs(cut.seconds - 20.4) < 1e-9, `seconds=${cut.seconds}`);
  assert.equal(cut.id, 'T02');
  assert.equal(cut.index, '02');
  assert.equal(cut.epRange, 'F2');
  assert.equal(cut.duration, '00:20');
  assert.equal(cut.startLine, '开头句');
  assert.equal(cut.endLine, '结尾句');
  assert.equal(cut.endingName, '片尾段 1');
  assert.equal(cut.endingId, 'end-1');
  assert.equal(cut.tail, '1');
  assert.equal(cut.title, '夺婿归来');
  assert.equal(cut.locked, false);
  assert.deepEqual([cut.absStart, cut.absEnd], [150, 170.4]);
});

test('buildTimelineCuts: end 是排他边界(=下一文件起点)→ 回退上一文件末尾', () => {
  const rows: PlanRow[] = [{ no: 1, start: 50, end: 100, tail: '', title: 't', open: 'o', endq: 'e' }];
  const [cut] = buildTimelineCuts(rows, files);
  assert.deepEqual({ endFile: cut.endFile, endAt: cut.endAt }, { endFile: 1, endAt: 100 });
  assert.equal(cut.epRange, 'F1');
  assert.equal(cut.endingName, '');
});

test('buildTimelineCuts: 跨文件切点 epRange 与绝对值原样保留', () => {
  const rows: PlanRow[] = [{ no: 3, start: 90, end: 200, tail: '2', title: 't', open: 'o', endq: 'e' }];
  const [cut] = buildTimelineCuts(rows, files);
  assert.equal(cut.startFile, 1);
  assert.equal(cut.startAt, 90);
  assert.equal(cut.endFile, 3);
  assert.equal(cut.endAt, 20);
  assert.equal(cut.epRange, 'F1–F3');
});

test('buildTimelineCuts: offsets 缺失时换算降级(file=0, epRange=—),不造数据', () => {
  const rows: PlanRow[] = [{ no: 5, start: 10, end: 40, tail: '1', title: 't', open: 'o', endq: 'e' }];
  const [cut] = buildTimelineCuts(rows, []);
  assert.equal(cut.startFile, 0);
  assert.equal(cut.endFile, 0);
  assert.equal(cut.epRange, '—');
  assert.equal(cut.seconds, 30);
  assert.equal(cut.duration, '00:30');
});

test('fmtMMSS: mm:ss 与无效值 —', () => {
  assert.equal(fmtMMSS(0), '00:00');
  assert.equal(fmtMMSS(263), '04:23');
  assert.equal(fmtMMSS(null), '—');
  assert.equal(fmtMMSS(-1), '—');
  assert.equal(fmtMMSS(Number.NaN), '—');
});

test('endingSeg:tail 列派生数字段号,与 spec_draft.json rows[].ending 同型', () => {
  const row = (tail: string) => ({ no: 1, start: 0, end: 120, tail, title: 't', open: 'a', endq: 'b' });
  assert.equal(buildTimelineCuts([row('t1')], files)[0]?.endingSeg, 1);
  assert.equal(buildTimelineCuts([row('t6')], files)[0]?.endingSeg, 6);
  assert.equal(buildTimelineCuts([row('')], files)[0]?.endingSeg, null);
  assert.equal(buildTimelineCuts([row('x9')], files)[0]?.endingSeg, null);
});
