import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyDraftFile, summarizeDraft, inspectDraftsRoot, defaultDraftsRoot } from './draft-inspect.cjs';

// ---------------------------------------------------------------------------
// 夹具:与剪映 / 幕析产线写出的 draft_content.json 同构
// (duration 单位微秒 ← pyJianYingDraft Timerange;canvas 字段是 canvas_config ←
//  multitimeline_core.rewrite_json;Overlay 轨 name=="Overlay" ← inject_overlay.py)
// ---------------------------------------------------------------------------

/** 标准单时间线:1 条主视频轨 + 1 个片段(scale 1:1)+ 无音频/文本轨 */
const SINGLE_TIMELINE = {
  id: 'fd1',
  duration: 48_500_000, // 微秒 → durationMs 48500
  fps: 30,
  canvas_config: { width: 720, height: 1280, ratio: 'original' },
  tracks: [
    {
      type: 'video',
      name: '',
      segments: [{ id: 'seg1', clip: { scale: { x: 1, y: 1 } } }],
    },
  ],
};

/** 多轨:主轨 3 片段(1 违规)+ Overlay 2 片段(1 违规 1 容差内)+ 音频 1 轨 + 文本 1 轨 */
const MULTI_TRACK = {
  duration: 12_000_000,
  fps: 25,
  canvas_config: { width: 1080, height: 1920 },
  tracks: [
    {
      type: 'video',
      name: '',
      segments: [
        { id: 'a', clip: { scale: { x: 1, y: 1 } } },
        { id: 'b', clip: { scale: { x: 1.2, y: 1 } } }, // x 违规
        { id: 'c', clip: {} }, // 缺 scale → 无违规
      ],
    },
    {
      type: 'video',
      name: 'Overlay',
      segments: [
        { id: 'o1', clip: { scale: { x: 1.0000001, y: 1 } } }, // 1e-7 < 容差 1e-6 → 无违规
        { id: 'o2', clip: { scale: { x: 1, y: 1.1 } } }, // y 违规
      ],
    },
    { type: 'audio', name: '', segments: [{ id: 'au1' }] },
    { type: 'text', name: '', segments: [{ id: 'tx1' }, { id: 'tx2' }] },
  ],
};

const writeJson = (dir, name, obj) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(obj), 'utf-8');
};

const writeBytes = (dir, name, bytes) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), bytes);
};

/** 递归快照(相对路径 → 内容或 DIR 标记):验证只读不写 */
const snapshotTree = (root) => {
  const out = {};
  const walk = (dir, rel) => {
    for (const name of fs.readdirSync(dir)) {
      const abs = path.join(dir, name);
      const key = rel ? `${rel}/${name}` : name;
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        out[key] = 'DIR';
        walk(abs, key);
      } else {
        out[key] = fs.readFileSync(abs).toString('base64');
      }
    }
  };
  walk(root, '');
  return out;
};

const ENCRYPTED_BYTES = Buffer.from([0x9d, 0x33, 0x71, 0x0a, 0x88]); // 密文首字节不是 { 也不是空白

// ---------------------------------------------------------------------------
// classifyDraftFile(首字节三态)
// ---------------------------------------------------------------------------

describe('classifyDraftFile(首字节三态)', () => {
  test('首字节 { → plaintext;空白(空格/换行/制表)后 { → plaintext', () => {
    assert.equal(classifyDraftFile(Buffer.from('{"duration":1}')), 'plaintext');
    assert.equal(classifyDraftFile(Buffer.from(' \t\r\n {"duration":1}')), 'plaintext');
    assert.equal(classifyDraftFile(Buffer.from([0x7b, 0x00, 0x9d])), 'plaintext');
  });

  test('0 字节 → empty;null/undefined/非字节输入容错 → empty,不抛', () => {
    assert.equal(classifyDraftFile(Buffer.alloc(0)), 'empty');
    assert.equal(classifyDraftFile(null), 'empty');
    assert.equal(classifyDraftFile(undefined), 'empty');
  });

  test('其余一律 encrypted:二进制密文 / 非 { 文本 / 任意首字节', () => {
    assert.equal(classifyDraftFile(ENCRYPTED_BYTES), 'encrypted');
    assert.equal(classifyDraftFile(Buffer.from('[1,2,3]')), 'encrypted');
    assert.equal(classifyDraftFile(Buffer.from('draft is encrypted')), 'encrypted');
    assert.equal(classifyDraftFile(Buffer.from([0x00, 0x7b])), 'encrypted'); // NUL 开头
  });
});

// ---------------------------------------------------------------------------
// summarizeDraft(结构摘要)
// ---------------------------------------------------------------------------

describe('summarizeDraft(标准单时间线)', () => {
  test('1 视频轨 + 1 片段 scale(1,1) → 全零违规,track/segments/时长/画布/fps 一一对应', () => {
    const s = summarizeDraft(SINGLE_TIMELINE);
    assert.equal(s.durationMs, 48500); // 微秒 → 毫秒
    assert.equal(s.videoTracks, 1);
    assert.equal(s.overlayTracks, 0);
    assert.equal(s.audioTracks, 0);
    assert.equal(s.textTracks, 0);
    assert.equal(s.segments, 1);
    assert.equal(s.scaleViolations, 0);
    assert.deepEqual(s.canvas, { width: 720, height: 1280 });
    assert.equal(s.fps, 30);
    assert.equal(s.timelines, null);
  });

  test('Overlay 轨单独计 + scale 违规计数(容差 1e-6,缺 scale 不算)', () => {
    const s = summarizeDraft(MULTI_TRACK);
    assert.equal(s.videoTracks, 1); // 主轨(非 Overlay)
    assert.equal(s.overlayTracks, 1); // name=="Overlay" 的 video 轨
    assert.equal(s.audioTracks, 1);
    assert.equal(s.textTracks, 1);
    assert.equal(s.segments, 5); // 所有 video 型轨(主轨 3 + Overlay 2)的片段和
    assert.equal(s.scaleViolations, 2); // 主轨 x=1.2 + Overlay y=1.1;x=1.0000001 在容差内
  });

  test('缺 canvas_config → null;顶层 canvas 字段兜底;timelines 非数值 → null', () => {
    const noCanvas = summarizeDraft({ tracks: [] });
    assert.equal(noCanvas.canvas, null);
    const fallbackCanvas = summarizeDraft({ canvas: { width: 720, height: 1280 }, timelines: 3 });
    assert.deepEqual(fallbackCanvas.canvas, { width: 720, height: 1280 });
    assert.equal(fallbackCanvas.timelines, 3); // 顶层数值字段原样带回
    assert.equal(summarizeDraft({ timelines: ['a'] }).timelines, null); // 非数值 → null
  });

  test('null / 空对象 / 缺字段 → 全零全 null,不抛', () => {
    for (const bad of [null, undefined, {}, 42, 'x']) {
      const s = summarizeDraft(bad);
      assert.equal(s.durationMs, null);
      assert.equal(s.videoTracks, 0);
      assert.equal(s.overlayTracks, 0);
      assert.equal(s.audioTracks, 0);
      assert.equal(s.textTracks, 0);
      assert.equal(s.segments, 0);
      assert.equal(s.scaleViolations, 0);
      assert.equal(s.canvas, null);
      assert.equal(s.fps, null);
      assert.equal(s.timelines, null);
    }
  });
});

// ---------------------------------------------------------------------------
// inspectDraftsRoot(混合草稿根,只读)
// ---------------------------------------------------------------------------

describe('inspectDraftsRoot(混合草稿根)', () => {
  /** tmp 草稿根:明文 / 密文 / 无 content / 坏 JSON / 空 content / 多时间线(2 子时间线)+ 根级杂散文件 */
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-drafts-'));

    // 明文:content + meta 都是明文 JSON
    const plainDir = path.join(root, '明文A');
    writeJson(plainDir, 'draft_content.json', SINGLE_TIMELINE);
    writeJson(plainDir, 'draft_meta_info.json', { draft_name: '明文A' });

    // 密文:content + meta 都是密文字节(不解析)
    const encDir = path.join(root, '密文B');
    writeBytes(encDir, 'draft_content.json', ENCRYPTED_BYTES);
    writeBytes(encDir, 'draft_meta_info.json', Buffer.from([0x51, 0x02, 0x7b]));

    // 无 content:目录还在,content 没了
    fs.mkdirSync(path.join(root, '无内容C'), { recursive: true });

    // 坏 JSON:首字节 { 是明文,但截断了
    writeBytes(path.join(root, '坏JSON-D'), 'draft_content.json', Buffer.from('{"duration": 12, "tracks": ['));

    // 空 content:0 字节
    writeBytes(path.join(root, '空E'), 'draft_content.json', Buffer.alloc(0));

    // 多时间线:根 content 明文 + Timelines/project.json + 2 条子时间线(1 明文 1 密文)
    const mtDir = path.join(root, '多时间线F');
    writeJson(mtDir, 'draft_content.json', SINGLE_TIMELINE);
    writeJson(path.join(mtDir, 'Timelines'), 'project.json', {
      main_timeline_id: 'uuid-main',
      timelines: [{ id: 'uuid-aaaa' }, { id: 'uuid-bbbb' }],
    });
    writeJson(path.join(mtDir, 'Timelines', 'uuid-aaaa'), 'draft_content.json', SINGLE_TIMELINE);
    writeBytes(
      path.join(mtDir, 'Timelines', 'uuid-bbbb'),
      'draft_content.json',
      ENCRYPTED_BYTES,
    );

    // 根级杂散文件(剪映自己会写 root_meta_info.json 之类):一级文件跳过
    fs.writeFileSync(path.join(root, 'root_meta_info.json'), '{}', 'utf-8');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('混合目录 → 各草稿 status/summary/metaStatus 断言,杂散文件跳过,结果按名称排序', () => {
    const report = inspectDraftsRoot(root);
    assert.equal(report.ok, true);
    assert.equal(report.error, undefined);
    assert.equal(report.root, path.resolve(root));
    assert.deepEqual(
      report.drafts.map((d) => d.name),
      ['坏JSON-D', '多时间线F', '密文B', '无内容C', '明文A', '空E'], // 码点排序,文件不在列
    );
    const byName = new Map(report.drafts.map((d) => [d.name, d]));

    const plain = byName.get('明文A');
    assert.equal(plain.status, 'plaintext');
    assert.equal(plain.summary.videoTracks, 1);
    assert.equal(plain.summary.segments, 1);
    assert.equal(plain.timelines, null);
    assert.equal(plain.metaStatus, 'plaintext');
    assert.ok(Number.isFinite(plain.mtimeMs) && plain.mtimeMs > 0);
    assert.equal(plain.path, path.join(path.resolve(root), '明文A'));

    const enc = byName.get('密文B');
    assert.equal(enc.status, 'encrypted');
    assert.equal(enc.summary, null); // 密文不解析
    assert.equal(enc.timelines, null);
    assert.equal(enc.metaStatus, 'encrypted');

    const missing = byName.get('无内容C');
    assert.equal(missing.status, 'broken');
    assert.equal(missing.summary, null);
    assert.equal(missing.metaStatus, 'missing');

    const badJson = byName.get('坏JSON-D');
    assert.equal(badJson.status, 'broken');
    assert.equal(badJson.summary, null);
    assert.equal(badJson.metaStatus, 'missing');

    const mt = byName.get('多时间线F');
    assert.equal(mt.status, 'multitimeline');
    assert.ok(mt.summary, '多时间线根 content 仍给 summary');
    assert.equal(mt.summary.videoTracks, 1);
    assert.deepEqual(mt.timelines, { count: 2, plaintext: 1, encrypted: 1 });
    assert.equal(mt.metaStatus, 'missing');

    const empty = byName.get('空E');
    assert.equal(empty.status, 'empty');
    assert.equal(empty.summary, null);

    assert.deepEqual(report.summary, {
      total: 6,
      plaintext: 1,
      encrypted: 1,
      broken: 2,
      multitimeline: 1,
    });
    assert.deepEqual(report.warnings, []);
  });

  test('root 不存在 / 非目录 / 空串 → ok:false + error,不抛', () => {
    const missing = inspectDraftsRoot(path.join(root, '不存在'));
    assert.equal(missing.ok, false);
    assert.ok(missing.error && missing.error.includes('不存在'));
    assert.deepEqual(missing.drafts, []);
    assert.deepEqual(missing.warnings, []);

    const fileRoot = path.join(root, 'root_meta_info.json'); // 是文件不是目录
    assert.equal(inspectDraftsRoot(fileRoot).ok, false);
    assert.equal(inspectDraftsRoot('').ok, false);
    assert.equal(inspectDraftsRoot(null).ok, false);
  });

  test('content 被占成目录(读取异常)→ 折 broken + warnings 记原因', () => {
    const dir = path.join(root, '占位G');
    fs.mkdirSync(path.join(dir, 'draft_content.json'), { recursive: true }); // content 是目录
    const report = inspectDraftsRoot(root);
    assert.equal(report.ok, true);
    const g = report.drafts.find((d) => d.name === '占位G');
    assert.equal(g.status, 'broken');
    assert.equal(g.metaStatus, 'missing'); // 占位G 没有 meta 文件,如实记 missing
    assert.ok(report.warnings.some((w) => w.includes('占位G')));
  });

  test('幂等只读:跑两次结果一致,目录树快照不变', () => {
    const before = snapshotTree(root);
    const first = inspectDraftsRoot(root);
    const second = inspectDraftsRoot(root);
    assert.deepEqual(second, first);
    assert.deepEqual(snapshotTree(root), before); // 没有任何写入
  });
});

describe('defaultDraftsRoot(本机探测)', () => {
  test('返回 null 或真实存在的目录路径,与 os.homedir 拼接口径一致', () => {
    const result = defaultDraftsRoot();
    if (result === null) {
      assert.ok(true);
    } else {
      const expected = path.join(
        os.homedir(),
        'AppData',
        'Local',
        'JianyingPro',
        'User Data',
        'Projects',
        'com.lveditor.draft',
      );
      assert.equal(path.resolve(result), path.resolve(expected));
      assert.ok(fs.statSync(result).isDirectory());
    }
  });
});
