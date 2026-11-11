#!/usr/bin/env node
'use strict';
// build-pyenv.mjs — 生成「内置 Python 运行环境」(tools/pyenv/portable)。
//
// 为什么是这个做法:安装包要在目标机零配置跑产线,就不能依赖目标机装 Python。
// 做法是拿开发机上已锁版本的解释器 + 依赖,整棵拷进 tools/pyenv/portable:
//   1) 解释器来自 .venv/pyvenv.cfg 的 home(uv 装的 CPython 3.12,自带 vcruntime,可整体搬迁);
//   2) 依赖直接把 .venv/Lib/site-packages 覆盖过来 —— 版本与 requirements.txt 完全一致,
//      而且全程离线,不需要任何 pip 下载。
// 产物结构:<repo>/tools/pyenv/portable/{python.exe, python312.dll, Lib/site-packages, runtime.json}
// electron-builder 通过 extraResources 把它放到 <resources>/app-root/tools/pyenv/portable,
// 打包态 pyenv.cjs 优先选中它(见 electron/lib/pyenv.cjs 的选址顺序)。
//
// 用法:node scripts/build-pyenv.mjs [--force] [--base <解释器目录>] [--out <输出目录>] [--keep-tk]
//   --force  已存在也重建(默认存在且自检通过就跳过)
//   --base   CPython 目录;缺省读 tools/pyenv/.venv/pyvenv.cfg 的 home
//   --out    输出目录;缺省 tools/pyenv/portable
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_DIR = path.resolve(APP_DIR, '..');
const PYENV_DIR = path.join(REPO_DIR, 'tools', 'pyenv');
const VENV_DIR = path.join(PYENV_DIR, '.venv');
const REQUIREMENTS = path.join(PYENV_DIR, 'requirements.txt');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const OUT_DIR = path.resolve(opt('out', path.join(PYENV_DIR, 'portable')));
const RUNTIME_FILE = path.join(OUT_DIR, 'runtime.json');

const log = (msg) => console.log(`[pyenv] ${msg}`);
const fail = (msg) => { console.error(`[pyenv] 失败: ${msg}`); process.exit(1); };

/** 读 .venv/pyvenv.cfg 的 home(= 真实解释器目录);venv 解释器本身不可搬迁,只能拿它的源 */
const baseFromVenv = () => {
  const cfg = path.join(VENV_DIR, 'pyvenv.cfg');
  if (!fs.existsSync(cfg)) return '';
  const home = fs.readFileSync(cfg, 'utf-8').split(/\r?\n/)
    .map((line) => line.split('=')).find(([key]) => key && key.trim() === 'home');
  return home ? home.slice(1).join('=').trim() : '';
};

/** 解释器整树的拷贝过滤:去掉开发机专属、产线用不到的大件,保留 DLL 与 stdlib */
const COPY_SKIP = new Set(['Lib/site-packages', 'Lib/test', 'Lib/idlelib', 'Lib/turtledemo', 'Lib/tkinter', '__pycache__', 'include', 'libs', 'Scripts']);

const skipPath = (src) => {
  const rel = path.relative(BASE_DIR, src).split(path.sep).join('/');
  if (!rel) return false;
  const keepTk = flag('keep-tk');
  if (!keepTk && (rel === 'tcl' || rel === 'DLLs/tcl86t.dll' || rel === 'DLLs/tk86t.dll' || rel === 'pythonw.exe')) return true;
  return COPY_SKIP.has(rel);
};

const runPython = (exe, code) => spawnSync(exe, ['-c', code], { encoding: 'utf-8', timeout: 120000 });

const smoke = () => {
  const exe = path.join(OUT_DIR, 'python.exe');
  if (!fs.existsSync(exe)) return { ok: false, reason: 'python.exe 不存在' };
  const code = [
    'import sys, onnxruntime, cv2, numpy, rapidocr_onnxruntime as r',
    'print(__import__("json").dumps({',
    '  "python": ".".join(map(str, sys.version_info[:3])),',
    '  "onnxruntime": onnxruntime.__version__, "cv2": cv2.__version__,',
    '  "numpy": numpy.__version__, "rapidocr": getattr(r, "__version__", "?")}))',
  ].join('\n');
  const probe = runPython(exe, code);
  if (probe.status !== 0) {
    return { ok: false, reason: (probe.stderr || probe.stdout || '').trim().split(/\r?\n/).slice(-3).join(' | ') };
  }
  try {
    return { ok: true, versions: JSON.parse(probe.stdout.trim().split(/\r?\n/).pop()) };
  } catch {
    return { ok: false, reason: `自检输出无法解析: ${probe.stdout}` };
  }
};

const dirSizeMB = (dir) => {
  let total = 0;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else { try { total += fs.statSync(full).size; } catch { /* 拷完即可,单个文件测不到就不算 */ } }
    }
  };
  walk(dir);
  return Math.round(total / 1024 / 1024);
};

const BASE_DIR = path.resolve(opt('base', baseFromVenv()));

if (!flag('force') && fs.existsSync(RUNTIME_FILE)) {
  const report = smoke();
  if (report.ok) {
    log(`已存在且自检通过,跳过(${OUT_DIR}, ${dirSizeMB(OUT_DIR)}MB)。要重建加 --force`);
    console.log(JSON.stringify(report.versions, null, 2));
    process.exit(0);
  }
  log(`已存在的运行环境自检失败(${report.reason}),重建`);
}

if (!BASE_DIR || !fs.existsSync(path.join(BASE_DIR, 'python.exe'))) {
  fail(`找不到可搬迁的 CPython 目录: ${BASE_DIR || '(空)'}
  先建开发机 venv(python -m venv tools/pyenv/.venv)并装好 tools/pyenv/requirements.txt,
  或用 --base 直接指向一个 CPython 3.12 目录(不要指向 venv 自身,venv 不可搬迁)`);
}
if (!fs.existsSync(path.join(VENV_DIR, 'Lib', 'site-packages'))) {
  fail(`找不到依赖: ${path.join(VENV_DIR, 'Lib', 'site-packages')}
  先装依赖:pip install -r tools/pyenv/requirements.txt`);
}

log(`解释器: ${BASE_DIR}`);
log(`依赖:   ${path.join(VENV_DIR, 'Lib', 'site-packages')}`);
log(`输出:   ${OUT_DIR}`);

if (fs.existsSync(OUT_DIR)) {
  log('清理旧输出');
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
}
fs.mkdirSync(OUT_DIR, { recursive: true });

log('拷贝解释器(约 52MB)…');
fs.cpSync(BASE_DIR, OUT_DIR, { recursive: true, filter: (src) => !skipPath(src) });

log('覆盖依赖(约 460MB,这一步最慢)…');
fs.cpSync(path.join(VENV_DIR, 'Lib', 'site-packages'), path.join(OUT_DIR, 'Lib', 'site-packages'), {
  recursive: true,
  filter: (src) => !src.split(path.sep).includes('__pycache__'),
});

const report = smoke();
if (!report.ok) fail(`运行环境自检失败: ${report.reason}`);

const runtime = {
  python: report.versions.python,
  builtAt: new Date().toISOString(),
  sourceInterpreter: BASE_DIR,
  packages: report.versions,
  sizeMB: dirSizeMB(OUT_DIR),
};
fs.writeFileSync(RUNTIME_FILE, `${JSON.stringify(runtime, null, 2)}\n`, 'utf-8');
log(`完成: ${runtime.sizeMB}MB,Python ${runtime.python},onnxruntime ${report.versions.onnxruntime}`);
console.log(JSON.stringify(runtime, null, 2));
