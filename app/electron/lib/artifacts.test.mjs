import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parsePlanTsv, parseOffsets, parseSubsAbs, collectArtifacts } from './artifacts.cjs';
import { createPipelineService } from './pipeline-service.cjs';

// ---------------------------------------------------------------------------
// 夹具:与 Python 侧写出口径同构(plan.tsv ← auto_planner.write_plan_tsv,
// offsets.json ← 01_timeline.py,subs_abs.tsv ← 03_merge_ocr.py,spec_draft.json ← build_plan)
// ---------------------------------------------------------------------------

const PLAN_HEADER = 'no\tstart\tend\ttail\ttitle\topen\tendq';
const PLAN_TSV = [
  PLAN_HEADER,
  '1\t0.00\t45.20\tt1\t逆袭开场\t他攥紧拳头\t她转身离开',
  '2\t45.20\t98.75\tt2\t当街受辱\t你算什么东西\t咱们走着瞧',
].join('\n');

const SUBS_HEADER = 'n\ta\tb\ta_abs\tb_abs\ttext';
const SUBS_TSV = [
  SUBS_HEADER,
  '1\t0.00\t3.20\t0.00\t3.20\t他攥紧拳头',
  '2\t0.10\t4.00\t60.35\t64.25\t咱们走着瞧',
].join('\n');

const SPEC_DRAFT = {
  draft_name: '测试草稿',
  source_dir: 'E:/material',
  ending_dir: 'E:/endings',
  drafts_root: 'E:/drafts',
  canvas: { width: 720, height: 1280 },
  fps: 30,
  source_pattern: '{n}.mp4',
  ending_pattern: '{n}.mp4',
  rows: [
    { idx: 1, start: { file: 1, at_s: 0.04 }, end: { file: 1, at_s: 45.2 }, ending: 't1', expected_s: 48.5 },
  ],
};

// ---------------------------------------------------------------------------
// parsePlanTsv
// ---------------------------------------------------------------------------

describe('parsePlanTsv(plan.tsv,绝对秒切点)', () => {
  test('正常两行 → no 整数、start/end 数值、其余字符串,字段一一对上', () => {
    const parsed = parsePlanTsv(PLAN_TSV);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.error, undefined);
    assert.equal(parsed.skipped, 0);
    assert.deepEqual(parsed.rows, [
      { no: 1, start: 0, end: 45.2, tail: 't1', title: '逆袭开场', open: '他攥紧拳头', endq: '她转身离开' },
      { no: 2, start: 45.2, end: 98.75, tail: 't2', title: '当街受辱', open: '你算什么东西', endq: '咱们走着瞧' },
    ]);
  });

  test('BOM + CRLF + 尾随空行都容错', () => {
    const text = `\uFEFF${PLAN_HEADER}\r\n1\t0.00\t45.20\tt1\t标题\t开头句\t结尾句\r\n\r\n`;
    const parsed = parsePlanTsv(text);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].title, '标题');
    assert.equal(parsed.skipped, 0);
  });

  test('5 列行(无字幕素材的 plan.tsv)→ open/endq 补空串,不再整行丢弃', () => {
    const text = [
      'no\tstart\tend\ttail\ttitle',
      '1\t0.00\t45.20\tt1\t逆袭开场',
      '2\t45.20\t98.75\tt2\t当街受辱',
    ].join('\n');
    const parsed = parsePlanTsv(text);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.skipped, 0);
    assert.deepEqual(parsed.rows, [
      { no: 1, start: 0, end: 45.2, tail: 't1', title: '逆袭开场', open: '', endq: '' },
      { no: 2, start: 45.2, end: 98.75, tail: 't2', title: '当街受辱', open: '', endq: '' },
    ]);
  });

  test('6 列行 → endq 补空串;4 列行仍按缺列跳过', () => {
    const text = [
      PLAN_HEADER,
      '1\t0.00\t45.20\tt1\t标题\t只有开头',
      '2\t45.20\t98.75\tt2',
    ].join('\n');
    const parsed = parsePlanTsv(text);
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.rows, [
      { no: 1, start: 0, end: 45.2, tail: 't1', title: '标题', open: '只有开头', endq: '' },
    ]);
    assert.equal(parsed.skipped, 1);
  });

  test('尾随制表符 → 末列空串,不算缺列', () => {
    const parsed = parsePlanTsv(`${PLAN_HEADER}\n1\t0.00\t45.20\tt1\t标题\t开头句\t`);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].endq, '');
    assert.equal(parsed.skipped, 0);
  });

  test('空行与全空列行静默跳过(不进 skipped)', () => {
    const text = [
      PLAN_HEADER,
      '',
      '\t\t\t\t\t\t',
      '   ',
      '1\t0.00\t45.20\tt1\t标题\t开头句\t结尾句',
    ].join('\n');
    const parsed = parsePlanTsv(text);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.skipped, 0);
  });

  test('列数不足 / 数字列坏值 → 该行跳过并计入 skipped', () => {
    const text = [
      PLAN_HEADER,
      '1\t0.00\t45.20\tt1\t好行\t开头句\t结尾句',
      '2\t0.00\t45.20\tt1',
      'x\t0.00\t45.20\tt1\tno坏\t开头句\t结尾句',
      '3\tabc\t45.20\tt1\tstart坏\t开头句\t结尾句',
      '4\t0.00\t45.20',
    ].join('\n');
    const parsed = parsePlanTsv(text);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].no, 1);
    assert.equal(parsed.skipped, 4);
  });

  test('只有表头 / 空文本 → 0 行合法(ok true rows [])', () => {
    assert.deepEqual(parsePlanTsv(PLAN_HEADER), { ok: true, rows: [], skipped: 0 });
    assert.deepEqual(parsePlanTsv(''), { ok: true, rows: [], skipped: 0 });
  });

  test('非字符串输入 → ok false + error,不抛', () => {
    for (const bad of [null, undefined, 42, { no: 1 }]) {
      const parsed = parsePlanTsv(bad);
      assert.equal(parsed.ok, false, `input=${String(bad)}`);
      assert.match(parsed.error, /plan\.tsv/);
      assert.deepEqual(parsed.rows, []);
    }
  });
});

// ---------------------------------------------------------------------------
// parseOffsets
// ---------------------------------------------------------------------------

describe('parseOffsets(offsets.json,累计起点与分辨率)', () => {
  test('完整对象 → files 归一成七字段(n/dur/start/name/w/h/fps),total 透传', () => {
    const parsed = parseOffsets({
      total: 120.5,
      files: [
        { n: 1, dur: 60.25, start: 0, name: '1.mp4', w: 720, h: 1280, fps: 30, audio: 'aac', audio_n: 1 },
        { n: 2, dur: 60.25, start: 60.25, name: '2.mp4', w: 720, h: 1280, fps: 30 },
      ],
    });
    assert.equal(parsed.ok, true);
    assert.equal(parsed.total, 120.5);
    assert.deepEqual(parsed.files, [
      { n: 1, dur: 60.25, start: 0, name: '1.mp4', w: 720, h: 1280, fps: 30 },
      { n: 2, dur: 60.25, start: 60.25, name: '2.mp4', w: 720, h: 1280, fps: 30 },
    ]);
  });

  test('字段缺失容错:w/h/fps 缺 → null;缺 files → [];缺 total → null;非对象条目跳过', () => {
    const parsed = parseOffsets({
      files: [{ n: 1, dur: 5, start: 0, name: '1.mp4' }, '垃圾', 42, null, { n: 'x' }],
    });
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.files, [
      { n: 1, dur: 5, start: 0, name: '1.mp4', w: null, h: null, fps: null },
      { n: null, dur: null, start: null, name: null, w: null, h: null, fps: null },
    ]);
    assert.equal(parsed.total, null);
  });

  test('非对象输入(数组/字符串/null)→ ok false + error', () => {
    for (const bad of [null, [1, 2], 'x', 42]) {
      const parsed = parseOffsets(bad);
      assert.equal(parsed.ok, false, `input=${String(bad)}`);
      assert.match(parsed.error, /offsets\.json/);
      assert.deepEqual(parsed.files, []);
    }
  });
});

// ---------------------------------------------------------------------------
// parseSubsAbs
// ---------------------------------------------------------------------------

describe('parseSubsAbs(subs_abs.tsv,绝对秒台词)', () => {
  test('正常行 → n/a/b/aAbs/bAbs 数值 + text;文本里带制表符时多余列拼回 text', () => {
    const text = [
      SUBS_HEADER,
      '1\t0.00\t3.20\t0.00\t3.20\t他攥紧拳头',
      '2\t0.10\t4.00\t60.35\t64.25\t咱们\t走着瞧',
    ].join('\n');
    const parsed = parseSubsAbs(text);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.skipped, 0);
    assert.deepEqual(parsed.rows, [
      { n: 1, a: 0, b: 3.2, aAbs: 0, bAbs: 3.2, text: '他攥紧拳头' },
      { n: 2, a: 0.1, b: 4, aAbs: 60.35, bAbs: 64.25, text: '咱们\t走着瞧' },
    ]);
  });

  test('BOM / 空行 / 缺列 / 坏数字 → 容错 + skipped 计数', () => {
    const text = [
      `\uFEFF${SUBS_HEADER}`,
      '1\t0.00\t3.20\t0.00\t3.20\t好行',
      '',
      '2\t0.10\t4.00\t60.35',
      'x\t0.10\t4.00\t60.35\t64.25\tn坏',
      '3\t0.10\t4.00\t60.35\t64.25\t尾行',
    ].join('\n');
    const parsed = parseSubsAbs(text);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.rows[0].text, '好行');
    assert.equal(parsed.rows[1].text, '尾行');
    assert.equal(parsed.skipped, 2);
  });

  test('只有表头 → 0 行合法;非字符串 → ok false + error', () => {
    assert.deepEqual(parseSubsAbs(`${SUBS_HEADER}\n`), { ok: true, rows: [], skipped: 0 });
    const bad = parseSubsAbs(123);
    assert.equal(bad.ok, false);
    assert.match(bad.error, /subs_abs\.tsv/);
  });
});

// ---------------------------------------------------------------------------
// collectArtifacts
// ---------------------------------------------------------------------------

describe('collectArtifacts(workDir 产物汇总,缺什么记什么不抛)', () => {
  let tmpRoot;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-artifacts-collect-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  /** 在 tmp 下建一个 workDir 并写入给定的产物文件 */
  const writeWork = (files) => {
    const workDir = path.join(tmpRoot, 'work');
    fs.mkdirSync(workDir, { recursive: true });
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(workDir, name), content, 'utf-8');
    }
    return workDir;
  };

  test('五产物齐全 → plan/offsets/subs/specDraft/result 全解析,missing []', () => {
    const workDir = writeWork({
      'plan.tsv': PLAN_TSV,
      'offsets.json': JSON.stringify({
        total: 120.5,
        files: [{ n: 1, dur: 60.25, start: 0, name: '1.mp4', w: 720, h: 1280, fps: 30 }],
      }),
      'subs_abs.tsv': SUBS_TSV,
      'spec_draft.json': JSON.stringify(SPEC_DRAFT),
      'result.json': JSON.stringify({ ok: true, draftPath: 'E:/d.draft', planTsv: 'P', timelines: 2 }),
    });
    const collected = collectArtifacts(workDir);
    assert.equal(collected.ok, true);
    assert.equal(collected.workDir, workDir);
    assert.deepEqual(collected.missing, []);
    assert.equal(collected.plan.rows.length, 2);
    assert.equal(collected.plan.rows[0].no, 1);
    assert.equal(collected.plan.rows[1].end, 98.75);
    assert.equal(collected.offsets.total, 120.5);
    assert.equal(collected.offsets.files[0].w, 720);
    assert.equal(collected.subs.rows[0].text, '他攥紧拳头');
    assert.equal(collected.specDraft.draft_name, '测试草稿');
    assert.deepEqual(collected.specDraft.rows[0].start, { file: 1, at_s: 0.04 });
    assert.equal(collected.specDraft.fps, 30);
    assert.equal(collected.result.ok, true);
    assert.equal(collected.result.timelines, 2);
  });

  test('只落了部分产物 → 缺的字段 null 且 missing 记文件名', () => {
    const workDir = writeWork({ 'plan.tsv': PLAN_TSV, 'result.json': '{"ok":true}' });
    const collected = collectArtifacts(workDir);
    assert.equal(collected.ok, true);
    assert.ok(collected.plan);
    assert.ok(collected.result);
    assert.equal(collected.offsets, null);
    assert.equal(collected.subs, null);
    assert.equal(collected.specDraft, null);
    assert.deepEqual([...collected.missing].sort(), ['offsets.json', 'spec_draft.json', 'subs_abs.tsv']);
  });

  test('坏 JSON / 空文件 → null + 「xx 解析失败」文案;带 BOM 的 JSON 照常解析', () => {
    const workDir = writeWork({
      'plan.tsv': PLAN_TSV,
      'offsets.json': '{broken',
      'spec_draft.json': `\uFEFF${JSON.stringify(SPEC_DRAFT)}`,
      'result.json': '',
    });
    const collected = collectArtifacts(workDir);
    assert.equal(collected.ok, true);
    assert.equal(collected.offsets, null);
    assert.ok(collected.missing.some((item) => /^offsets\.json 解析失败/.test(item)));
    assert.equal(collected.specDraft.draft_name, '测试草稿');
    assert.equal(collected.result, null);
    assert.ok(collected.missing.some((item) => /^result\.json 解析失败/.test(item)));
  });

  test('目录不存在 → 全字段 null + missing 列全五项,不抛', () => {
    const collected = collectArtifacts(path.join(tmpRoot, 'no-such-dir'));
    assert.equal(collected.ok, true);
    for (const field of ['plan', 'offsets', 'subs', 'specDraft', 'result']) {
      assert.equal(collected[field], null, `字段 ${field} 应为 null`);
    }
    assert.deepEqual([...collected.missing].sort(), [
      'offsets.json',
      'plan.tsv',
      'result.json',
      'spec_draft.json',
      'subs_abs.tsv',
    ]);
  });

  test('workDir 缺失 / 非字符串 → ok false + error,不抛', () => {
    for (const bad of ['', '   ', null, undefined, 42]) {
      const collected = collectArtifacts(bad);
      assert.equal(collected.ok, false, `workDir=${String(bad)}`);
      assert.match(collected.error, /workDir/);
      assert.deepEqual(collected.missing, []);
    }
  });
});

// ---------------------------------------------------------------------------
// pipeline-service persistState(经注入点收到 lastWorkDir / lastResult)
// ---------------------------------------------------------------------------

describe('pipeline-service persistState(注入点收到产线结算,服务不碰 config)', () => {
  test('fake 产线脚本成功 → persistState 收到 lastWorkDir + ok:true 的 lastResult + ISO finishedAt', { timeout: 15000 }, async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-artifacts-persist-'));
    try {
      const fakeScript = path.join(tmpRoot, 'fake-pipeline.cjs');
      fs.writeFileSync(
        fakeScript,
        [
          'const fs = require("node:fs");',
          'const path = require("node:path");',
          'const i = process.argv.indexOf("--work");',
          'const work = process.argv[i + 1];',
          'fs.writeFileSync(path.join(work, "result.json"), JSON.stringify({ ok: true, draftPath: "X", planTsv: "P", timelines: 2 }), "utf-8");',
        ].join('\n'),
        'utf-8',
      );
      const states = [];
      const service = createPipelineService({
        pythonPath: process.execPath,
        runPipelineScript: fakeScript,
        getFfmpegPaths: () => ({ ffmpegPath: 'E:/fake/ffmpeg.exe', ffprobePath: 'E:/fake/ffprobe.exe' }),
        getDefaultDirs: () => ({ draftOutput: path.join(tmpRoot, 'drafts'), endingRoot: path.join(tmpRoot, 'endings') }),
        workRoot: path.join(tmpRoot, 'runs'),
        persistState: (state) => states.push(state),
      });
      const result = await service.run({ jobId: 'art-1', draftName: '测试草稿', materialDir: 'E:/material' });
      assert.equal(result.ok, true);
      assert.equal(states.length, 1);
      assert.equal(states[0].lastWorkDir, result.workDir);
      assert.equal(states[0].lastResult.ok, true);
      assert.equal(states[0].lastResult.draftPath, 'X');
      assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(states[0].finishedAt), `finishedAt 应是 ISO:${states[0].finishedAt}`);
      assert.ok(!Number.isNaN(Date.parse(states[0].finishedAt)));
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
