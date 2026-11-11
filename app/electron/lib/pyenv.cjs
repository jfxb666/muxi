'use strict';

/**
 * Python 解释器选址(envcheck / pipeline-service 共用)。
 * 零配置目标:安装包自带 <repoRoot>/tools/pyenv/portable(便携 CPython + 预装依赖),
 * 用户机器上不需要装 Python;开发机上退回 tools/pyenv/.venv,最后才是 PATH。
 * 不 import electron。
 */

const fs = require('node:fs');
const path = require('node:path');

const DEV_REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

const repoRootOf = (repoRoot) =>
  typeof repoRoot === 'string' && repoRoot.trim() ? path.resolve(repoRoot.trim()) : DEV_REPO_ROOT;

const portableDir = (repoRoot) => path.join(repoRootOf(repoRoot), 'tools', 'pyenv', 'portable');
const portablePython = (repoRoot) => path.join(portableDir(repoRoot), 'python.exe');
const portableRuntimeFile = (repoRoot) => path.join(portableDir(repoRoot), 'runtime.json');
const venvPython = (repoRoot) =>
  path.join(repoRootOf(repoRoot), 'tools', 'pyenv', '.venv', 'Scripts', 'python.exe');

const isFile = (target) => {
  try {
    return Boolean(target) && fs.statSync(target).isFile();
  } catch {
    return false;
  }
};

/** 便携运行时的构建标记(build-pyenv.mjs 写入);缺失/坏 JSON → null */
const readPortableRuntime = (repoRoot) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(portableRuntimeFile(repoRoot), 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

/** 给人看的解释器来源(全站统一,别处不要再写 venv 之类的行话) */
const PYTHON_SOURCE_LABELS = {
  manual: '手动指定',
  portable: '内置运行环境',
  venv: '开发机环境',
  path: '系统 Python',
};

/** 依次尝试的顺序:手动 → 内置 → 开发机 venv → PATH */
const pythonCandidates = ({ repoRoot, configPythonPath } = {}) => {
  const root = repoRootOf(repoRoot);
  const manual = typeof configPythonPath === 'string' ? configPythonPath.trim() : '';
  const list = [];
  if (manual) list.push({ exe: manual, source: 'manual' });
  list.push({ exe: portablePython(root), source: 'portable' });
  list.push({ exe: venvPython(root), source: 'venv' });
  list.push({ exe: 'python', source: 'path' });
  return list;
};

/** 按存在性选址(不跑进程):手动路径原样采信,其次内置,再次开发机,最后 PATH 的 python */
const pickPythonPath = ({ repoRoot, configPythonPath } = {}) => {
  const manual = typeof configPythonPath === 'string' ? configPythonPath.trim() : '';
  if (manual) return manual;
  const root = repoRootOf(repoRoot);
  const bundled = portablePython(root);
  if (isFile(bundled)) return bundled;
  const dev = venvPython(root);
  if (isFile(dev)) return dev;
  return 'python';
};

module.exports = {
  DEV_REPO_ROOT,
  repoRootOf,
  portableDir,
  portablePython,
  portableRuntimeFile,
  venvPython,
  isFile,
  readPortableRuntime,
  pythonCandidates,
  pickPythonPath,
  PYTHON_SOURCE_LABELS,
};
