'use strict';

/**
 * 快照服务:扫描产线 workDir 下的 snapshot/ 目录,列真实落盘的明文快照。
 * 纯 node 不依赖 electron:main.cjs 只做 IPC 薄接线,所有容错折进返回值不抛。
 * 落盘口径与 Python 侧 run_pipeline.py 的 snapshot 步骤一一对应:
 * - <workDir>/snapshot/<draftName>/**   草稿目录整份拷贝(shutil.copytree)
 * - <workDir>/snapshot/plan.tsv         切点表(shutil.copy2,整次产线共用一份)
 */

const fs = require('node:fs');
const path = require('node:path');

const SNAPSHOT_DIR_NAME = 'snapshot';
const PLAN_FILE_NAME = 'plan.tsv';

const messageOf = (error) => String((error && error.message) || error);

/** 单条 fs 调用:错误折成 {ok:false, code, error},绝不抛出 */
const attempt = (fn) => {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    return { ok: false, code: (error && error.code) || '', error };
  }
};

/**
 * 快照目录顶层普通文件 → {name,size,path},按文件名排序。
 * 只列顶层:草稿目录里的子目录(素材等)渲染层用不到,不递归展开;
 * stat 失败的条目记进 missing,不中断整轮扫描。
 */
const listFiles = (dir, missing) => {
  const listed = attempt(() => fs.readdirSync(dir, { withFileTypes: true }));
  if (!listed.ok) {
    missing.push(`${path.basename(dir)} 读取失败: ${messageOf(listed.error)}`);
    return [];
  }
  const files = [];
  for (const entry of listed.value) {
    if (!entry.isFile()) continue;
    const filePath = path.join(dir, entry.name);
    const stat = attempt(() => fs.statSync(filePath));
    if (!stat.ok) {
      missing.push(`${entry.name} 读取失败: ${messageOf(stat.error)}`);
      continue;
    }
    files.push({ name: entry.name, size: stat.value.size, path: filePath });
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
};

/**
 * 读一个快照目录 → {item, missing}。
 * @returns {{item: object|null, missing: string[]}} 不是目录(散文件) → item 为 null
 */
const readSnapshot = (dir, label, planPath) => {
  const stat = attempt(() => fs.statSync(dir));
  if (!stat.ok) {
    return { item: null, missing: [`${label} 读取失败: ${messageOf(stat.error)}`] };
  }
  if (!stat.value.isDirectory()) return { item: null, missing: [] };
  const missing = [];
  const files = listFiles(dir, missing);
  const sizeBytes = files.reduce((sum, file) => sum + file.size, 0);
  return {
    item: {
      id: label,
      label,
      createdAt: new Date(stat.value.mtimeMs).toISOString(),
      mtimeMs: stat.value.mtimeMs,
      sizeBytes,
      hasPlan: files.some((file) => file.name === PLAN_FILE_NAME) || Boolean(planPath),
      dirPath: dir,
      files,
    },
    missing,
  };
};

/** snapshot/plan.tsv 是整次产线的切点表;缺失只记 missing,不影响快照项本身 */
const readPlan = (root, missing) => {
  const filePath = path.join(root, PLAN_FILE_NAME);
  const stat = attempt(() => fs.statSync(filePath));
  if (!stat.ok || !stat.value.isFile()) {
    missing.push(PLAN_FILE_NAME);
    return null;
  }
  return { name: PLAN_FILE_NAME, size: stat.value.size, path: filePath };
};

/**
 * 汇总一个产线 workDir 下的全部明文快照。
 * @param {string} workDir - 产线工作目录(config.pipeline.lastWorkDir)
 * @returns {{ok: boolean, workDir: string, items: Array<{id:string,label:string,createdAt:string,
 *   mtimeMs:number,sizeBytes:number,hasPlan:boolean,dirPath:string,
 *   files:Array<{name:string,size:number,path:string}>}>, missing: string[],
 *   plan: {name:string,size:number,path:string}|null, reason?: string}}
 *   items 按 mtime 倒序(新快照在前);无目录/无快照项 → ok:false + reason,items 为空,绝不抛。
 */
const collectSnapshots = (workDir) => {
  const empty = { ok: false, workDir: '', items: [], missing: [], plan: null };
  if (typeof workDir !== 'string' || workDir.trim() === '') {
    return { ...empty, reason: 'workDir 缺失,无法读取快照' };
  }
  const root = path.join(workDir, SNAPSHOT_DIR_NAME);
  const rootStat = attempt(() => fs.statSync(root));
  if (!rootStat.ok) {
    const reason =
      rootStat.code === 'ENOENT'
        ? `尚未产出快照:${root} 不存在`
        : `快照目录读取失败:${messageOf(rootStat.error)}`;
    return { ...empty, workDir, reason };
  }
  if (!rootStat.value.isDirectory()) {
    return { ...empty, workDir, reason: `快照路径不是目录:${root}` };
  }
  const listed = attempt(() => fs.readdirSync(root, { withFileTypes: true }));
  if (!listed.ok) {
    return { ...empty, workDir, reason: `快照目录读取失败:${messageOf(listed.error)}` };
  }

  const missing = [];
  const plan = readPlan(root, missing);
  const items = [];
  for (const entry of listed.value) {
    if (entry.name === PLAN_FILE_NAME || !entry.isDirectory()) continue;
    const read = readSnapshot(path.join(root, entry.name), entry.name, plan ? plan.path : '');
    if (read.item) items.push(read.item);
    missing.push(...read.missing);
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs || a.label.localeCompare(b.label));

  if (items.length === 0) {
    return { ok: false, workDir, items: [], missing, plan, reason: `快照目录里没有草稿快照:${root}` };
  }
  return { ok: true, workDir, items, missing, plan };
};

module.exports = { collectSnapshots };
