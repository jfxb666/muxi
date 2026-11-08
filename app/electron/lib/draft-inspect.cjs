'use strict';

/**
 * 剪映草稿检查:只读巡检草稿根,把每个草稿的明文/密文/结构状态盘出来给用户看。
 * 纯 node 不依赖 electron:main.cjs 只做 IPC 薄接线,所有容错折进返回值不抛。
 * 口径(与产线写出口径一一对应):
 * - 剪映 8.9 把打开保存过的草稿整体加密(首字节不再是 `{`),classifyDraftFile 按首字节三态判定;
 * - draft_content.json 顶层 duration 单位微秒(pyJianYingDraft Timerange),这里折成毫秒;
 * - 画布字段是 canvas_config(pyJianYingDraft script_file.py / multitimeline_core.rewrite_json),
 *   任务书里说的「顶层 canvas 字段」按顶层 canvas 兜底;
 * - Overlay = name=="Overlay" 的 video 轨(inject_overlay.py OVERLAY_NAME),单独计数;
 * - clip.scale 是 {x,y} 嵌套对象,±1.0 容差 1e-6;
 * - 11.x 多时间线草稿:目录下有 Timelines/project.json,子时间线在 Timelines/<uuid>/draft_content.json
 *   (skills/jianying-editor/references/multitimeline.md)。
 * 只读保证:全程只 stat / readdir / read,不写不改不删任何文件。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CONTENT_NAME = 'draft_content.json';
const META_NAME = 'draft_meta_info.json';
const TIMELINES_DIR_NAME = 'Timelines';
const TIMELINES_PROJECT_NAME = 'project.json';

/** scale 视作等于 1.0 的容差:|v - 1| > 1e-6 才算违规 */
const SCALE_EPSILON = 1e-6;

// JSON 首字节前的合法空白:空格 \t \n \v \f \r
const JSON_WHITESPACE = new Set([0x20, 0x09, 0x0a, 0x0b, 0x0c, 0x0d]);

const messageOf = (error) => String((error && error.message) || error);

const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const toFiniteNumber = (value) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

// ---------------------------------------------------------------------------
// classifyDraftFile(首字节三态)
// ---------------------------------------------------------------------------

/**
 * 按首字节判三态:首字节 `{`(或空白后 `{`)→ plaintext;0 字节 → empty;否则 → encrypted。
 * 剪映加密草稿是整体密文,首字节必不是 `{`;这里只看首字节,不做任何解密尝试。
 * 非字节输入(null/undefined)按「没有字节」处理 → empty,不抛。
 */
const classifyDraftFile = (bytes) => {
  if (!bytes || typeof bytes.length !== 'number' || bytes.length === 0) return 'empty';
  let i = 0;
  while (i < bytes.length && JSON_WHITESPACE.has(bytes[i])) i += 1;
  if (i >= bytes.length) return 'encrypted'; // 全是空白:有字节但不像 JSON,按规范归 encrypted
  return bytes[i] === 0x7b ? 'plaintext' : 'encrypted'; // 0x7b = '{'
};

// ---------------------------------------------------------------------------
// summarizeDraft(结构摘要)
// ---------------------------------------------------------------------------

/** clip.scale {x,y} 是否越界:x/y 任一 ≠ 1.0(容差 1e-6)即违规;缺 scale/字段不判违规 */
const isScaleViolation = (scale) => {
  if (!isPlainObject(scale)) return false;
  const x = toFiniteNumber(scale.x);
  const y = toFiniteNumber(scale.y);
  if (x !== null && Math.abs(x - 1) > SCALE_EPSILON) return true;
  if (y !== null && Math.abs(y - 1) > SCALE_EPSILON) return true;
  return false;
};

/**
 * 摘要一份已 JSON.parse 的 draft_content.json。字段缺失一律 null/0,不抛。
 * - tracks 按 type 统计;video 轨里 name=="Overlay" 的单独计 overlayTracks(不重复计 videoTracks);
 * - segments = 所有 video 型轨(主轨 + Overlay)的片段数之和;scaleViolations 同口径(主轨与 Overlay);
 * - durationMs = 顶层 duration(微秒) / 1000;
 * - canvas = 顶层 canvas_config 的 {width,height},缺失回退顶层 canvas 字段,两者都缺 → null;
 * - timelines = 顶层数值字段 timelines(若存在)否则 null。
 */
const summarizeDraft = (contentObj) => {
  const content = isPlainObject(contentObj) ? contentObj : {};
  let videoTracks = 0;
  let overlayTracks = 0;
  let audioTracks = 0;
  let textTracks = 0;
  let segments = 0;
  let scaleViolations = 0;

  const tracks = Array.isArray(content.tracks) ? content.tracks : [];
  for (const track of tracks) {
    if (!isPlainObject(track)) continue;
    const type = typeof track.type === 'string' ? track.type : '';
    if (type === 'video') {
      if (track.name === 'Overlay') overlayTracks += 1;
      else videoTracks += 1;
      const segs = Array.isArray(track.segments) ? track.segments : [];
      segments += segs.length;
      for (const seg of segs) {
        if (!isPlainObject(seg)) continue;
        if (isScaleViolation(isPlainObject(seg.clip) ? seg.clip.scale : null)) scaleViolations += 1;
      }
    } else if (type === 'audio') {
      audioTracks += 1;
    } else if (type === 'text') {
      textTracks += 1;
    }
  }

  const canvasSource = isPlainObject(content.canvas_config)
    ? content.canvas_config
    : isPlainObject(content.canvas)
      ? content.canvas
      : null;
  const canvas =
    canvasSource !== null &&
    toFiniteNumber(canvasSource.width) !== null &&
    toFiniteNumber(canvasSource.height) !== null
      ? { width: canvasSource.width, height: canvasSource.height }
      : null;

  const durationUs = toFiniteNumber(content.duration);
  return {
    durationMs: durationUs === null ? null : durationUs / 1000,
    videoTracks,
    audioTracks,
    textTracks,
    overlayTracks,
    segments,
    canvas,
    fps: toFiniteNumber(content.fps),
    scaleViolations,
    timelines: toFiniteNumber(content.timelines) === null ? null : content.timelines,
  };
};

// ---------------------------------------------------------------------------
// inspectDraftsRoot(只读巡检)
// ---------------------------------------------------------------------------

/** meta 三态:文件存在 → classify(明文/密文,空文件记 null=未知);不存在 → 'missing';IO 异常 → null */
const classifyMeta = (metaPath) => {
  try {
    if (!fs.statSync(metaPath).isFile()) return null;
  } catch {
    return 'missing';
  }
  try {
    const kind = classifyDraftFile(fs.readFileSync(metaPath));
    if (kind === 'plaintext') return 'plaintext';
    if (kind === 'encrypted') return 'encrypted';
    return null;
  } catch {
    return null;
  }
};

/**
 * 扫 Timelines/<uuid>/draft_content.json(逐个 classify):
 * count = Timelines 一级子目录数;plaintext/encrypted 只数能判出明文/密文的子时间线。
 * project.json 在(调用方已确认),目录读不动 → 全零,不抛。
 */
const scanTimelines = (timelinesDir) => {
  const result = { count: 0, plaintext: 0, encrypted: 0 };
  let names = [];
  try {
    names = fs.readdirSync(timelinesDir);
  } catch {
    return result;
  }
  for (const name of names) {
    const subDir = path.join(timelinesDir, name);
    try {
      if (!fs.statSync(subDir).isDirectory()) continue;
    } catch {
      continue;
    }
    result.count += 1;
    let kind = null;
    try {
      kind = classifyDraftFile(fs.readFileSync(path.join(subDir, CONTENT_NAME)));
    } catch {
      kind = null; // 子时间线缺 content → 不计入明文/密文
    }
    if (kind === 'plaintext') result.plaintext += 1;
    else if (kind === 'encrypted') result.encrypted += 1;
  }
  return result;
};

/** 安全取 mtime:取不到 → 0 */
const mtimeOf = (target) => {
  try {
    return fs.statSync(target).mtimeMs;
  } catch {
    return 0;
  }
};

/** 巡检单个草稿目录(只读)。content 的三种读取异常(缺失/被占/读不动)都折 broken,不抛。 */
const inspectOneDraft = (name, dirPath, warnings) => {
  const contentPath = path.join(dirPath, CONTENT_NAME);
  const metaStatus = classifyMeta(path.join(dirPath, META_NAME));

  let contentStat = null;
  try {
    contentStat = fs.statSync(contentPath);
  } catch {
    contentStat = null;
  }
  if (!contentStat) {
    // content 不存在 → broken(草稿目录残缺)
    return {
      name,
      path: dirPath,
      status: 'broken',
      summary: null,
      timelines: null,
      metaStatus,
      mtimeMs: mtimeOf(dirPath),
    };
  }
  if (!contentStat.isFile()) {
    warnings.push(`草稿「${name}」draft_content.json 读取失败: 不是常规文件`);
    return {
      name,
      path: dirPath,
      status: 'broken',
      summary: null,
      timelines: null,
      metaStatus,
      mtimeMs: mtimeOf(dirPath),
    };
  }

  let bytes;
  try {
    bytes = fs.readFileSync(contentPath);
  } catch (error) {
    warnings.push(`草稿「${name}」draft_content.json 读取失败: ${messageOf(error)}`);
    return {
      name,
      path: dirPath,
      status: 'broken',
      summary: null,
      timelines: null,
      metaStatus,
      mtimeMs: contentStat.mtimeMs,
    };
  }

  const kind = classifyDraftFile(bytes);
  const base = { name, path: dirPath, metaStatus, mtimeMs: contentStat.mtimeMs };
  if (kind === 'encrypted') {
    // 密文不解析(剪映 8.9 整体加密;可由产线重建明文)
    return { ...base, status: 'encrypted', summary: null, timelines: null };
  }
  if (kind === 'empty') {
    return { ...base, status: 'empty', summary: null, timelines: null };
  }

  let parsed = null;
  try {
    parsed = JSON.parse(bytes.toString('utf-8'));
  } catch {
    parsed = null;
  }
  if (!isPlainObject(parsed)) {
    return { ...base, status: 'broken', summary: null, timelines: null };
  }

  const summary = summarizeDraft(parsed);
  const hasTimelinesProject = (() => {
    try {
      return fs.statSync(path.join(dirPath, TIMELINES_DIR_NAME, TIMELINES_PROJECT_NAME)).isFile();
    } catch {
      return false;
    }
  })();
  if (hasTimelinesProject) {
    return {
      ...base,
      status: 'multitimeline',
      summary,
      timelines: scanTimelines(path.join(dirPath, TIMELINES_DIR_NAME)),
    };
  }
  return { ...base, status: 'plaintext', summary, timelines: null };
};

/**
 * 只读巡检草稿根。
 * @param {string} root - 草稿根目录(空串 = 没探测到默认根)
 * @returns {{ok: boolean, root: string, drafts: Array, summary: {total,plaintext,encrypted,broken,multitimeline}, warnings: string[], error?: string}}
 *   drafts 一级子目录逐个巡检(跳过文件),按名称排序;empty 只进 total 不进其余桶;
 *   summary.worst 之类不在这里算——渲染层自己按需聚合。绝不写盘。
 */
const inspectDraftsRoot = (root) => {
  const emptySummary = { total: 0, plaintext: 0, encrypted: 0, broken: 0, multitimeline: 0 };
  const fail = (error) => ({
    ok: false,
    root: typeof root === 'string' ? root : '',
    drafts: [],
    summary: emptySummary,
    warnings: [],
    error,
  });
  if (typeof root !== 'string' || root.trim() === '') {
    return fail('未找到剪映草稿根目录(本机没有 %LOCALAPPDATA%\\JianyingPro\\...\\com.lveditor.draft)');
  }
  const resolvedRoot = path.resolve(root.trim());

  let rootStat = null;
  try {
    rootStat = fs.statSync(resolvedRoot);
  } catch {
    return fail(`草稿根目录不存在: ${resolvedRoot}`);
  }
  if (!rootStat.isDirectory()) {
    return fail(`不是目录: ${resolvedRoot}`);
  }

  let names = [];
  try {
    names = fs.readdirSync(resolvedRoot);
  } catch (error) {
    return fail(`草稿根目录读取失败: ${messageOf(error)}`);
  }

  const drafts = [];
  const warnings = [];
  for (const name of names) {
    const dirPath = path.join(resolvedRoot, name);
    try {
      if (!fs.statSync(dirPath).isDirectory()) continue; // 一级文件(如 root_meta_info.json)跳过
    } catch {
      continue; // 扫描间隙消失的条目跳过
    }
    try {
      drafts.push(inspectOneDraft(name, dirPath, warnings));
    } catch (error) {
      // 逐个 catch:任何未预期异常折成该草稿 broken + warning,不让整个巡检炸掉
      drafts.push({
        name,
        path: dirPath,
        status: 'broken',
        summary: null,
        timelines: null,
        metaStatus: null,
        mtimeMs: 0,
      });
      warnings.push(`草稿「${name}」扫描失败: ${messageOf(error)}`);
    }
  }

  drafts.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const summary = { total: drafts.length, plaintext: 0, encrypted: 0, broken: 0, multitimeline: 0 };
  for (const draft of drafts) {
    if (summary[draft.status] !== undefined) summary[draft.status] += 1;
  }
  return { ok: true, root: resolvedRoot, drafts, summary, warnings };
};

// ---------------------------------------------------------------------------
// defaultDraftsRoot(本机默认草稿根探测)
// ---------------------------------------------------------------------------

/**
 * 探测剪映默认草稿根 %LOCALAPPDATA%\JianyingPro\User Data\Projects\com.lveditor.draft
 * (按 os.homedir 拼接,与 envcheck.cjs 同口径)。存在返回路径,否则 null。
 */
const defaultDraftsRoot = () => {
  const candidate = path.join(
    os.homedir(),
    'AppData',
    'Local',
    'JianyingPro',
    'User Data',
    'Projects',
    'com.lveditor.draft',
  );
  try {
    return fs.statSync(candidate).isDirectory() ? candidate : null;
  } catch {
    return null;
  }
};

module.exports = {
  classifyDraftFile,
  summarizeDraft,
  inspectDraftsRoot,
  defaultDraftsRoot,
};
