'use strict';

/**
 * 产物服务:读产线 workDir 里的落盘产物,解析成渲染层直接可用的结构。
 * 纯 node 不依赖 electron:main.cjs 只做 IPC 薄接线,所有容错折进返回值不抛。
 * 解析口径与 Python 侧写出一一对应:
 * - plan.tsv        auto_planner.write_plan_tsv(表头 no/start/end/tail/title/open/endq,绝对秒)
 * - offsets.json    01_timeline.py({total, files:[{n,dur,start,name,w,h,fps,…}]})
 * - subs_abs.tsv    03_merge_ocr.py(表头 n/a/b/a_abs/b_abs/text,列序固定)
 * - spec_draft.json auto_planner.build_plan(multitimeline_builder 的草稿 spec)
 */

const fs = require('node:fs');
const path = require('node:path');

/** 去掉 utf-8 BOM(Windows 侧编辑器常会带上) */
const stripBom = (text) =>
  typeof text === 'string' && text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const messageOf = (error) => String((error && error.message) || error);

/** 宽松取数:有限数字原样,纯数字字符串转数字,其余 → null */
const toNumberOrNull = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

/** 序号列对齐 Python int(float(x)) 口径:截断取整 */
const toIntOrNull = (value) => {
  const num = toNumberOrNull(value);
  return num === null ? null : Math.trunc(num);
};

/**
 * 把 TSV 文本切成数据行:去 BOM、按 \r?\n 切、丢掉空行与全空列行。
 * 首个数据行是表头,由调用方 slice(1) 丢掉。
 */
const toTsvDataLines = (text) =>
  stripBom(text)
    .split(/\r?\n/)
    .filter((line) => {
      if (line.trim() === '') return false;
      return !line.split('\t').every((cell) => cell.trim() === '');
    });

// ---- plan.tsv -------------------------------------------------------------

// plan.tsv 有两种列宽:7 列(含字幕 open/endq)或 5 列(无字幕素材不输出字幕列);
// 少于 5 列才算缺列,6 列行缺尾列按空串补。
const MIN_PLAN_COLUMNS = 5;

/**
 * 解析 plan.tsv。
 * @param {string} text - 文件原文(utf-8)
 * @returns {{ok: boolean, rows: Array<{no:number,start:number,end:number,tail:string,title:string,open:string,endq:string}>, skipped: number, error?: string}}
 *   列数不足或数字列坏值的行跳过并计入 skipped;空行/全空列静默忽略;0 行合法。
 */
const parsePlanTsv = (text) => {
  if (typeof text !== 'string') {
    return { ok: false, rows: [], skipped: 0, error: 'plan.tsv 内容不是文本' };
  }
  const rows = [];
  let skipped = 0;
  const dataLines = toTsvDataLines(text).slice(1); // 首行固定是表头
  for (const line of dataLines) {
    const cells = line.split('\t');
    if (cells.length < MIN_PLAN_COLUMNS) {
      skipped += 1;
      continue;
    }
    const no = toIntOrNull(cells[0]);
    const start = toNumberOrNull(cells[1]);
    const end = toNumberOrNull(cells[2]);
    if (no === null || start === null || end === null) {
      skipped += 1;
      continue;
    }
    rows.push({
      no,
      start,
      end,
      tail: cells[3],
      title: cells[4],
      open: cells[5] !== undefined ? cells[5] : '',
      endq: cells[6] !== undefined ? cells[6] : '',
    });
  }
  return { ok: true, rows, skipped };
};

// ---- offsets.json -----------------------------------------------------------

/**
 * offsets.json 条目归一成渲染层要用的七字段;多余字段(audio 等)不透传。
 * @returns {{n,dur,start,name,w,h,fps}|null} 非对象条目 → null(调用方丢弃)
 */
const normalizeOffsetsFile = (entry) => {
  if (!isPlainObject(entry)) return null;
  return {
    n: toNumberOrNull(entry.n),
    dur: toNumberOrNull(entry.dur),
    start: toNumberOrNull(entry.start),
    name: typeof entry.name === 'string' ? entry.name : null,
    w: toNumberOrNull(entry.w),
    h: toNumberOrNull(entry.h),
    fps: toNumberOrNull(entry.fps),
  };
};

/**
 * 解析已 JSON.parse 的 offsets 对象(字段缺失容错,w/h/fps 缺省 null)。
 * @param {unknown} obj - offsets.json 的解析结果
 * @returns {{ok: boolean, files: Array<{n,dur,start,name,w,h,fps}>, total: number|null, error?: string}}
 */
const parseOffsets = (obj) => {
  if (!isPlainObject(obj)) {
    return { ok: false, files: [], total: null, error: 'offsets.json 内容不是对象' };
  }
  const files = (Array.isArray(obj.files) ? obj.files : [])
    .map(normalizeOffsetsFile)
    .filter(Boolean);
  return { ok: true, files, total: toNumberOrNull(obj.total) };
};

// ---- subs_abs.tsv -----------------------------------------------------------

const SUBS_COLUMNS = 6;

/**
 * 解析 subs_abs.tsv(表头 n a b a_abs b_abs text)。
 * @param {string} text - 文件原文(utf-8)
 * @returns {{ok: boolean, rows: Array<{n:number,a:number,b:number,aAbs:number,bAbs:number,text:string}>, skipped: number, error?: string}}
 */
const parseSubsAbs = (text) => {
  if (typeof text !== 'string') {
    return { ok: false, rows: [], skipped: 0, error: 'subs_abs.tsv 内容不是文本' };
  }
  const rows = [];
  let skipped = 0;
  const dataLines = toTsvDataLines(text).slice(1); // 首行固定是表头
  for (const line of dataLines) {
    const cells = line.split('\t');
    if (cells.length < SUBS_COLUMNS) {
      skipped += 1;
      continue;
    }
    const n = toIntOrNull(cells[0]);
    const a = toNumberOrNull(cells[1]);
    const b = toNumberOrNull(cells[2]);
    const aAbs = toNumberOrNull(cells[3]);
    const bAbs = toNumberOrNull(cells[4]);
    if (n === null || a === null || b === null || aAbs === null || bAbs === null) {
      skipped += 1;
      continue;
    }
    rows.push({
      n,
      a,
      b,
      aAbs,
      bAbs,
      // text 是最后一列:万一文本里带制表符,把多余列拼回去不丢内容
      text: cells.slice(SUBS_COLUMNS - 1).join('\t'),
    });
  }
  return { ok: true, rows, skipped };
};

// ---- collectArtifacts -------------------------------------------------------

/** 读一个产物文本文件:缺失 → missing,其他 IO 错误(权限/目录占位)→ error */
const readArtifactText = (filePath) => {
  try {
    return { status: 'ok', text: fs.readFileSync(filePath, 'utf-8') };
  } catch (error) {
    if (error && error.code === 'ENOENT') return { status: 'missing' };
    return { status: 'error', error };
  }
};

/**
 * 读 JSON 产物:缺失 → null + missing 记文件名;
 * 坏 JSON / 不是对象 → null + missing 记「xx 解析失败」类文案。
 */
const readJsonArtifact = (filePath, label, missing) => {
  const file = readArtifactText(filePath);
  if (file.status === 'missing') {
    missing.push(label);
    return null;
  }
  if (file.status === 'error') {
    missing.push(`${label} 读取失败: ${messageOf(file.error)}`);
    return null;
  }
  try {
    const parsed = JSON.parse(stripBom(file.text));
    if (!isPlainObject(parsed)) {
      missing.push(`${label} 解析失败: 内容不是 JSON 对象`);
      return null;
    }
    return parsed;
  } catch (error) {
    missing.push(`${label} 解析失败: ${messageOf(error)}`);
    return null;
  }
};

/** 读 TSV 产物:缺失/读取失败/解析失败都折成 null + missing 记账 */
const readTsvArtifact = (workDir, name, parse, missing) => {
  const file = readArtifactText(path.join(workDir, name));
  if (file.status === 'missing') {
    missing.push(name);
    return null;
  }
  if (file.status === 'error') {
    missing.push(`${name} 读取失败: ${messageOf(file.error)}`);
    return null;
  }
  const parsed = parse(file.text);
  if (!parsed.ok) {
    missing.push(`${name} 解析失败: ${parsed.error}`);
    return null;
  }
  return parsed;
};

/**
 * 汇总一个产线 workDir 的全部产物。
 * @param {string} workDir - 产线工作目录(lastWorkDir)
 * @returns {{ok: boolean, workDir: string, plan: object|null, offsets: object|null,
 *   subs: object|null, specDraft: object|null, result: object|null, missing: string[], error?: string}}
 *   plan/offsets/subs 是各 parse 函数的完整返回;specDraft/result 是解析后的对象。
 *   缺哪个文件对应字段就是 null 并记入 missing,绝不抛。
 */
const collectArtifacts = (workDir) => {
  if (typeof workDir !== 'string' || workDir.trim() === '') {
    return {
      ok: false,
      workDir: typeof workDir === 'string' ? workDir : '',
      plan: null,
      offsets: null,
      subs: null,
      specDraft: null,
      result: null,
      missing: [],
      error: 'workDir 缺失,无法读取产线产物',
    };
  }
  const missing = [];
  const plan = readTsvArtifact(workDir, 'plan.tsv', parsePlanTsv, missing);
  const offsetsJson = readJsonArtifact(path.join(workDir, 'offsets.json'), 'offsets.json', missing);
  const subs = readTsvArtifact(workDir, 'subs_abs.tsv', parseSubsAbs, missing);
  const specDraft = readJsonArtifact(path.join(workDir, 'spec_draft.json'), 'spec_draft.json', missing);
  const result = readJsonArtifact(path.join(workDir, 'result.json'), 'result.json', missing);
  return {
    ok: true,
    workDir,
    plan,
    offsets: offsetsJson === null ? null : parseOffsets(offsetsJson),
    subs,
    specDraft,
    result,
    missing,
  };
};

module.exports = {
  parsePlanTsv,
  parseOffsets,
  parseSubsAbs,
  collectArtifacts,
};
