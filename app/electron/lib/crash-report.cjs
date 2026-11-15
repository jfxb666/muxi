'use strict';

/**
 * W6.3 错误边界与自愈:产线崩溃档案(主进程侧)。
 * 产线任务失败(非取消)→ 记一条崩溃 JSON 到 <userData>/diagnostics/crashes/,
 * 诊断包导出与恢复页「最近产线错误」共同消费;写档是旁路,失败绝不影响产线结果。
 * 同指纹(stage+error 摘要)重复崩溃归并计数,避免反复失败堆出无限文件。
 */

const fs = require('node:fs');
const path = require('node:path');

const CRASH_DIR_NAME = 'crashes';
const RECENT_LIMIT = 20;

/** 稳定摘要:FNV-1a 变体(与渲染层 error-report 同族;非安全哈希,仅归并指纹) */
const stableHash = (input) => {
  let hash = 0x811c9dc5;
  const text = String(input || '');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
};

/** 指纹 = stage + error(首 200 字符);workDir 每次运行都不同,不参与指纹 */
const crashFingerprint = (stage, error) =>
  stableHash(`${String(stage || '')}|${String(error || '').slice(0, 200)}`);

const readJsonSafe = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) || fallback;
  } catch {
    return fallback;
  }
};

/**
 * 记录一次产线崩溃;同指纹归并计数并刷新时间。
 * @returns {object|null} 档案条目;dir 不可用等旁路失败返回 null(不抛)
 */
const recordPipelineCrash = ({ dir, error, stage, workDir, draftName, stderrTail, extra } = {}) => {
  if (!dir || typeof dir !== 'string') return null;
  try {
    const crashDir = path.join(dir, CRASH_DIR_NAME);
    fs.mkdirSync(crashDir, { recursive: true });
    const message = String(error || '').trim() || '未知错误';
    const id = `crash-${crashFingerprint(stage, message)}`;
    const file = path.join(crashDir, `${id}.json`);
    const now = new Date().toISOString();
    const existing = readJsonSafe(file, null);
    const entry = existing && typeof existing === 'object'
      ? { ...existing, count: (Number(existing.count) || 1) + 1, lastAt: now }
      : {
          id,
          kind: 'pipeline',
          stage: String(stage || ''),
          error: message.slice(0, 500),
          workDir: String(workDir || ''),
          draftName: String(draftName || ''),
          stderrTail: String(stderrTail || '').slice(0, 2000),
          extra: extra && typeof extra === 'object' ? extra : {},
          count: 1,
          occurredAt: now,
          lastAt: now,
        };
    fs.writeFileSync(file, JSON.stringify(entry, null, 2), 'utf-8');
    return entry;
  } catch {
    return null; // 旁路:写不进去也不影响产线结果
  }
};

/** 最近产线崩溃(按 lastAt 倒序,封顶 20);目录缺失/不可读 → [] */
const readRecentCrashes = (dir, limit = RECENT_LIMIT) => {
  if (!dir || typeof dir !== 'string') return [];
  try {
    const crashDir = path.join(dir, CRASH_DIR_NAME);
    const files = fs.readdirSync(crashDir).filter((name) => name.endsWith('.json'));
    const entries = files
      .map((name) => readJsonSafe(path.join(crashDir, name), null))
      .filter((entry) => entry && typeof entry === 'object' && entry.id);
    entries.sort((a, b) => String(b.lastAt || '').localeCompare(String(a.lastAt || '')));
    return entries.slice(0, Math.max(1, limit));
  } catch {
    return [];
  }
};

module.exports = { recordPipelineCrash, readRecentCrashes, crashFingerprint, CRASH_DIR_NAME };
