'use strict';

/**
 * 环境检测:把本机事实(剪映 / ffmpeg / ffprobe / Python / 目录 / 磁盘)检测出来给用户看。
 * 不 import electron;命令执行统一走可注入的 _internals.runCapture,便于测试。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const media = require('./media.cjs');

// 默认仓库根只按 dev 布局推导(__dirname = <仓库根>/app/electron/lib 向上三级)。
// T23 打包约定:本文件是库、不 import electron,「是否打包」的判断只放调用方——
// main.cjs(app.isPackaged)总是显式传 opts.repoRoot(打包态 = <resources>/app-root,
// extraResources 布局见 app/electron-builder.yml);不传 repoRoot 直调本模块时,默认值即 dev 推导。
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const RUN_TIMEOUT_MS = 15000;
const EXPECTED_ONNXRUNTIME_VERSION = '1.20.1';

const PY_VERSION_SNIPPET = 'import sys;print(sys.version.split()[0])';
// 每个 import 单独 try,失败收集进 missing;顺带带回 onnxruntime 版本
const PY_PACKAGES_SNIPPET = [
  'import json,importlib',
  "mods=['rapidocr_onnxruntime','cv2','numpy','PIL','onnxruntime','uiautomation']",
  'missing=[]',
  'onnx_ver=""',
  'for m in mods:',
  '    try:',
  '        mod=importlib.import_module(m)',
  '        if m=="onnxruntime":',
  '            onnx_ver=getattr(mod,"__version__","")',
  '    except Exception:',
  '        missing.append(m)',
  'print(json.dumps({"missing":missing,"onnxruntime":onnx_ver}))',
].join('\n');

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

const runCapture = (exe, args) => {
  if (!exe) {
    return { ok: false, code: null, stdout: '', stderr: '命令为空' };
  }
  try {
    const result = spawnSync(exe, args, {
      windowsHide: true,
      encoding: 'utf8',
      timeout: RUN_TIMEOUT_MS,
    });
    if (result.error) {
      return {
        ok: false,
        code: result.status,
        stdout: result.stdout || '',
        stderr: String(result.error.message || result.error),
      };
    }
    return {
      ok: result.status === 0,
      code: result.status,
      stdout: result.stdout || '',
      stderr: result.stderr || '',
    };
  } catch (error) {
    return { ok: false, code: null, stdout: '', stderr: String(error && error.message) };
  }
};

// 测试通过替换这两个成员注入假实现(晚绑定,内部一律经 _internals 调用)
const _internals = {
  runCapture,
  detectFfmpeg: media.detectFfmpeg,
};

const isFile = (target) => {
  try {
    return Boolean(target) && fs.statSync(target).isFile();
  } catch {
    return false;
  }
};

const dirExists = (target) => {
  try {
    return Boolean(target) && fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
};

const samePath = (a, b) => {
  try {
    return path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase();
  } catch {
    return false;
  }
};

const firstNonEmptyLine = (text) =>
  String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line) || '';

const tail = (text, max = 300) => {
  const value = String(text || '').replace(/\s+$/, '');
  if (!value) return '';
  return value.length > max ? `…${value.slice(-max)}` : value;
};

// ---------------------------------------------------------------------------
// 纯函数
// ---------------------------------------------------------------------------

/**
 * `ffmpeg version 6.1.1-essentials_build-www.gyan.dev Copyright (c) 2000-2023 …`
 *   → `6.1.1-essentials_build`(取 `version ` 之后、第一个空格之前,再去掉 `-www.*` 站点后缀)
 * `ffmpeg version N-92722-gf22fcd4483 Copyright (c) 2000-2018 …` → `N-92722-gf22fcd4483`
 * 不匹配 → null
 */
const parseFfmpegVersionLine = (line) => {
  if (typeof line !== 'string') return null;
  const marker = 'version ';
  const index = line.toLowerCase().indexOf(marker);
  if (index < 0) return null;
  const rest = line.slice(index + marker.length).trim();
  if (!rest) return null;
  const token = rest.split(/\s+/)[0];
  if (!token) return null;
  return token.replace(/-www\.[A-Za-z0-9.-]+$/, '') || null;
};

/**
 * 从目录名列表里挑剪映版本目录(形如 `8.9.0.13361` / `11.8.0.14716`,纯数字点分段 ≥3 段),
 * 返回数值最大的那个;空数组 / 无匹配 → null。
 */
const VERSION_DIR_PATTERN = /^\d+(?:\.\d+){2,}$/;

const versionToParts = (name) => name.split('.').map((part) => Number.parseInt(part, 10));

const compareVersionParts = (a, b) => {
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const pickJianyingAppsRootScan = (dirNames) => {
  if (!Array.isArray(dirNames)) return null;
  let best = null;
  let bestParts = null;
  for (const name of dirNames) {
    if (typeof name !== 'string' || !VERSION_DIR_PATTERN.test(name)) continue;
    const parts = versionToParts(name);
    if (!best || compareVersionParts(parts, bestParts) > 0) {
      best = name;
      bestParts = parts;
    }
  }
  return best;
};

const CHECK_STATUSES = new Set(['pass', 'warn', 'fail']);

/** 把任意检测产出归一成 {id, label, status, detail};未知状态一律归 fail(不许默默变绿)。 */
const classifyCheck = (check) => {
  const source = check && typeof check === 'object' ? check : {};
  const status = CHECK_STATUSES.has(source.status) ? source.status : 'fail';
  return {
    id: typeof source.id === 'string' && source.id ? source.id : 'unknown',
    label:
      typeof source.label === 'string' && source.label
        ? source.label
        : typeof source.id === 'string' && source.id
          ? source.id
          : '未知项',
    status,
    detail: typeof source.detail === 'string' ? source.detail : source.detail ? String(source.detail) : '',
  };
};

/** 聚合:worst 有 fail → 'fail',有 warn → 'warn',否则 'pass'(含空数组)。 */
const summarize = (checks) => {
  const list = Array.isArray(checks) ? checks : [];
  let pass = 0;
  let warn = 0;
  let fail = 0;
  for (const check of list) {
    const status = check && typeof check === 'object' ? check.status : undefined;
    if (status === 'pass') pass += 1;
    else if (status === 'warn') warn += 1;
    else fail += 1;
  }
  const worst = fail > 0 ? 'fail' : warn > 0 ? 'warn' : 'pass';
  return { pass, warn, fail, worst };
};

/**
 * 「版本早于 2020」的启发式:版本行里没有 `essentials_build`,且 Copyright 年份 ≤ 2018。
 * 命中本机 PATH 上 `ffmpeg version N-92722-gf22fcd4483 Copyright (c) 2000-2018` 这类老快照。
 */
const isLegacyFfmpegLine = (line) => {
  const text = String(line || '');
  if (!text) return false;
  if (text.toLowerCase().includes('essentials_build')) return false;
  const years = [...text.matchAll(/\b(?:19|20)\d{2}\b/g)].map((match) => Number(match[0]));
  if (!years.length) return false;
  return Math.max(...years) <= 2018;
};

// ---------------------------------------------------------------------------
// 各检测项构造
// ---------------------------------------------------------------------------

const buildJianyingCheck = (jianyingRoot) => {
  const id = 'jianying';
  const label = '剪映';
  if (!dirExists(jianyingRoot)) {
    return { id, label, status: 'fail', detail: `未检测到剪映(目录不存在: ${jianyingRoot})` };
  }
  const appsDir = path.join(jianyingRoot, 'Apps');
  const appsExists = dirExists(appsDir);
  const scanDir = appsExists ? appsDir : jianyingRoot;
  let names = [];
  try {
    names = fs.readdirSync(scanDir);
  } catch {
    names = [];
  }
  const version = pickJianyingAppsRootScan(names);
  const versionDir = version ? path.join(scanDir, version) : '';
  // 启动器位置三种实测布局都认:根目录 / Apps 下 / 版本目录内
  const exeCandidates = [
    path.join(jianyingRoot, 'JianyingPro.exe'),
    path.join(appsDir, 'JianyingPro.exe'),
    versionDir ? path.join(versionDir, 'JianyingPro.exe') : '',
  ].filter(Boolean);
  const exePath = exeCandidates.find(isFile) || '';
  if (!exePath) {
    if (version) {
      return {
        id,
        label,
        status: 'warn',
        detail: `发现版本目录 ${version} 但未找到 JianyingPro.exe(扫描: ${scanDir})`,
      };
    }
    return { id, label, status: 'fail', detail: `剪映目录存在但未找到 JianyingPro.exe: ${jianyingRoot}` };
  }
  if (version) {
    return {
      id,
      label,
      status: 'pass',
      detail: `版本 ${version},待确认能否打开 11.x 多时间线草稿(启动器: ${exePath})`,
    };
  }
  return { id, label, status: 'pass', detail: `检测到 JianyingPro.exe,未识别出版本目录(启动器: ${exePath})` };
};

const buildDraftRootCheck = (defaultDraftRoot) => {
  const id = 'jianying-draft-root';
  const label = '剪映草稿根目录';
  if (dirExists(defaultDraftRoot)) {
    return { id, label, status: 'pass', detail: `草稿根目录存在: ${defaultDraftRoot}` };
  }
  return {
    id,
    label,
    status: 'fail',
    detail: `草稿根目录不存在: ${defaultDraftRoot}(需在本机剪映里打开过草稿才会生成)`,
  };
};

const buildDirCheck = (id, label, rawDir) => {
  const target = typeof rawDir === 'string' ? rawDir.trim() : '';
  if (!target) {
    return { id, label, status: 'warn', detail: '未提供路径,跳过' };
  }
  // 复用 media.cjs 的 checkDirectory(存在性 + 可读 + 写删临时文件)
  const result = media.checkDirectory(target, { writable: true });
  if (result.ok) {
    return { id, label, status: 'pass', detail: `目录存在且可写: ${target}` };
  }
  return { id, label, status: 'fail', detail: `${result.error || '目录不可用'}: ${target}` };
};

const probeVersion = (exe) => {
  const res = _internals.runCapture(exe, ['-version']);
  const line = firstNonEmptyLine(res.stdout);
  return { res, line, version: parseFfmpegVersionLine(line) };
};

/**
 * ffmpeg / ffprobe 共用:手动路径 / PATH(detectFfmpeg)命中 → 跑 `-version` 取版本;
 * PATH 命中的是 2018 老快照且仓库自带 tools\ffmpeg\bin 可用 → 改用仓库自带(pass,detail 记录事实);
 * tools 也拿不到 → warn 建议改用 tools;什么都找不到 → fail。
 */
const buildFfToolCheck = (kind, label, detect, toolsBinDir, rawManualPath) => {
  const info = kind === 'ffmpeg' ? detect.ffmpeg : detect.ffprobe;
  const toolsExe = path.join(toolsBinDir, process.platform === 'win32' ? `${kind}.exe` : kind);
  const manual = typeof rawManualPath === 'string' ? rawManualPath.trim() : '';
  const manualHit = Boolean(manual) && info.found && samePath(info.path, manual);

  if (info.found && info.path) {
    const { res, line, version } = probeVersion(info.path);
    if (version) {
      if (!manualHit && isLegacyFfmpegLine(line)) {
        const toolsProbe = probeVersion(toolsExe);
        if (toolsProbe.version) {
          return {
            id: kind,
            label,
            status: 'pass',
            detail: `PATH 上是老快照(版本 ${version},2018 年及以前),已改用仓库自带 tools\\ffmpeg\\bin:版本 ${toolsProbe.version}(${toolsExe})`,
          };
        }
        return {
          id: kind,
          label,
          status: 'warn',
          detail: `PATH 上的版本过旧(版本 ${version},2018 年及以前),建议改用仓库自带 tools\\ffmpeg\\bin${
            isFile(toolsExe) ? '' : '(该文件当前不存在)'
          }或在设置中手动指定路径(PATH 命中: ${info.path})`,
        };
      }
      return {
        id: kind,
        label,
        status: 'pass',
        detail: `版本 ${version}(${manualHit ? '手动指定' : 'PATH'}: ${info.path})`,
      };
    }
    // 命中了但取不到版本 → tools 兜底
    const toolsProbe = probeVersion(toolsExe);
    if (toolsProbe.version) {
      return {
        id: kind,
        label,
        status: 'pass',
        detail: `版本 ${toolsProbe.version}(仓库自带: ${toolsExe};${info.path} 未能取到版本)`,
      };
    }
    return {
      id: kind,
      label,
      status: 'fail',
      detail: `${label} 存在但版本探测失败: ${tail(res.stderr) || tail(res.stdout, 120) || `退出码 ${res.code}`}`,
    };
  }

  if (isFile(toolsExe)) {
    const toolsProbe = probeVersion(toolsExe);
    if (toolsProbe.version) {
      return { id: kind, label, status: 'pass', detail: `版本 ${toolsProbe.version}(仓库自带: ${toolsExe})` };
    }
    return {
      id: kind,
      label,
      status: 'fail',
      detail: `${label} 执行失败: ${tail(toolsProbe.res.stderr) || `退出码 ${toolsProbe.res.code}`}`,
    };
  }

  return {
    id: kind,
    label,
    status: 'fail',
    detail: `未找到 ${label}(手动路径${manual ? '无效' : '未提供'}、PATH 上没有、${toolsExe} 也不存在)`,
  };
};

/** 依次尝试 手动路径 → tools\pyenv\.venv → PATH `python`,返回选中的解释器。 */
const resolvePython = (rawManualPath, venvPython) => {
  const tried = [];
  const candidates = [];
  const manual = typeof rawManualPath === 'string' ? rawManualPath.trim() : '';
  if (manual) candidates.push({ exe: manual, source: '手动指定' });
  candidates.push({ exe: venvPython, source: 'tools\\pyenv\\.venv' });
  candidates.push({ exe: 'python', source: 'PATH' });

  for (const candidate of candidates) {
    if (candidate.exe !== 'python' && !isFile(candidate.exe)) {
      tried.push(`${candidate.exe}(不存在)`);
      continue;
    }
    const res = _internals.runCapture(candidate.exe, ['-c', PY_VERSION_SNIPPET]);
    const out = String(res.stdout || '').trim();
    if (res.ok && /^3\.\d+/.test(out)) {
      return { selected: { exe: candidate.exe, source: candidate.source, version: out }, tried };
    }
    tried.push(
      `${candidate.exe}(退出码 ${res.code},${out ? `输出 ${out.slice(0, 40)}` : tail(res.stderr, 80) || '无输出'})`,
    );
  }
  return { selected: null, tried };
};

const buildPythonCheck = (probe) => {
  const id = 'python';
  const label = 'Python';
  if (!probe) return { id, label, status: 'fail', detail: '未找到 Python 3.x' };
  if (probe.error) return { id, label, status: 'fail', detail: `Python 探测异常: ${probe.error}` };
  if (probe.selected) {
    const { exe, source, version } = probe.selected;
    return { id, label, status: 'pass', detail: `Python ${version}(${source}: ${exe})` };
  }
  return {
    id,
    label,
    status: 'fail',
    detail: `未找到 Python 3.x。尝试过: ${probe.tried.join('; ') || '(无候选)'}`,
  };
};

const buildPackagesCheck = (probe) => {
  const id = 'python-venv-packages';
  const label = 'Python 依赖包';
  const selected = probe && probe.selected;
  if (!selected) {
    return { id, label, status: 'fail', detail: '未找到可用 Python,跳过依赖包检测' };
  }
  const res = _internals.runCapture(selected.exe, ['-c', PY_PACKAGES_SNIPPET]);
  if (!res.ok) {
    return {
      id,
      label,
      status: 'fail',
      detail: `依赖检测脚本执行失败: ${tail(res.stderr) || `退出码 ${res.code}`}`,
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(String(res.stdout || '').trim() || '{}');
  } catch {
    return { id, label, status: 'fail', detail: `依赖检测输出无法解析: ${tail(res.stdout, 160)}` };
  }
  const missing = Array.isArray(parsed.missing) ? parsed.missing.map(String) : [];
  if (missing.length) {
    return {
      id,
      label,
      status: 'fail',
      detail: `缺少依赖: ${missing.join(', ')}(需在 venv 安装 rapidocr-onnxruntime / opencv-python / numpy / pillow / onnxruntime==1.20.1)`,
    };
  }
  const onnxVersion = String(parsed.onnxruntime || '');
  const where = `(${selected.source}: ${selected.exe})`;
  if (onnxVersion && onnxVersion !== EXPECTED_ONNXRUNTIME_VERSION) {
    return {
      id,
      label,
      status: 'warn',
      detail: `依赖齐备,但 onnxruntime 为 ${onnxVersion}(实测稳定版 ${EXPECTED_ONNXRUNTIME_VERSION},不要升级)${where}`,
    };
  }
  return {
    id,
    label,
    status: 'pass',
    detail: `依赖齐备${onnxVersion ? `(onnxruntime ${onnxVersion})` : ''}${where}`,
  };
};

const buildDiskCheck = (repoRoot) => {
  const id = 'disk';
  const label = '磁盘剩余空间';
  const stats = fs.statfsSync(repoRoot);
  const freeBytes = Number(stats.bavail) * Number(stats.bsize);
  if (!Number.isFinite(freeBytes) || freeBytes < 0) {
    return { id, label, status: 'fail', detail: `statfs 返回异常(repoRoot: ${repoRoot})` };
  }
  const freeGb = freeBytes / 1024 ** 3;
  const drive = path.parse(repoRoot).root || repoRoot;
  if (freeGb < 1) {
    return { id, label, status: 'fail', detail: `剩余空间仅 ${freeGb.toFixed(2)} GB(< 1GB,建稿可能失败): ${drive}` };
  }
  if (freeGb < 10) {
    return { id, label, status: 'warn', detail: `剩余空间 ${freeGb.toFixed(1)} GB(< 10GB,偏紧): ${drive}` };
  }
  return { id, label, status: 'pass', detail: `剩余 ${freeGb.toFixed(1)} GB(${drive})` };
};

// ---------------------------------------------------------------------------
// 总检
// ---------------------------------------------------------------------------

/**
 * opts: {ffmpegPath?, ffprobePath?, pythonPath?, draftDir?, materialDir?, endingDir?, repoRoot?}
 * 返回 {checks, summary, generatedAt};任何单项异常都折成该项 fail,不让总检抛。
 */
const checkEnvironment = async (opts = {}) => {
  const options = opts && typeof opts === 'object' ? opts : {};
  const repoRoot =
    typeof options.repoRoot === 'string' && options.repoRoot.trim()
      ? path.resolve(options.repoRoot.trim())
      : DEFAULT_REPO_ROOT;
  const toolsBinDir = path.join(repoRoot, 'tools', 'ffmpeg', 'bin');
  const venvPython = path.join(repoRoot, 'tools', 'pyenv', '.venv', 'Scripts', 'python.exe');
  const jianyingRoot = path.join(os.homedir(), 'AppData', 'Local', 'JianyingPro');
  const defaultDraftRoot = path.join(jianyingRoot, 'User Data', 'Projects', 'com.lveditor.draft');

  const checks = [];
  const push = (id, label, build) => {
    try {
      checks.push(classifyCheck(build()));
    } catch (error) {
      checks.push(
        classifyCheck({
          id,
          label,
          status: 'fail',
          detail: `检测项内部异常: ${(error && error.message) || error}`,
        }),
      );
    }
  };

  // 剪映
  push('jianying', '剪映', () => buildJianyingCheck(jianyingRoot));
  push('jianying-draft-root', '剪映草稿根目录', () => buildDraftRootCheck(defaultDraftRoot));

  // 自定义草稿目录(与剪映默认草稿根不同才另报一项)
  const draftDir = typeof options.draftDir === 'string' ? options.draftDir.trim() : '';
  const draftDirIsDefault = draftDir && samePath(draftDir, defaultDraftRoot);
  if (draftDir && !draftDirIsDefault) {
    push('jianying-draft-custom', '剪映草稿目录(自定义)', () =>
      buildDirCheck('jianying-draft-custom', '剪映草稿目录(自定义)', draftDir),
    );
  }

  // ffmpeg / ffprobe(detectFfmpeg 只调一次,两项共用)
  let detect = {
    ffmpeg: { found: false, path: '', version: '' },
    ffprobe: { found: false, path: '', version: '' },
    ready: false,
    source: 'missing',
  };
  try {
    detect = _internals.detectFfmpeg({
      ffmpeg: { ffmpegPath: options.ffmpegPath || '', ffprobePath: options.ffprobePath || '' },
    });
  } catch (error) {
    // 保底:让两项各自走 tools 兜底 / fail,而不是总检抛
    detect.detectError = String((error && error.message) || error);
  }
  push('ffmpeg', 'ffmpeg', () => buildFfToolCheck('ffmpeg', 'ffmpeg', detect, toolsBinDir, options.ffmpegPath));
  push('ffprobe', 'ffprobe', () => buildFfToolCheck('ffprobe', 'ffprobe', detect, toolsBinDir, options.ffprobePath));

  // Python(先选解释器,依赖检测复用同一个)
  let pythonProbe = null;
  try {
    pythonProbe = resolvePython(options.pythonPath, venvPython);
  } catch (error) {
    pythonProbe = { error: String((error && error.message) || error), selected: null, tried: [] };
  }
  push('python', 'Python', () => buildPythonCheck(pythonProbe));
  push('python-venv-packages', 'Python 依赖包', () => buildPackagesCheck(pythonProbe));

  // 目录可写
  push('dir-material', '素材目录', () => buildDirCheck('dir-material', '素材目录', options.materialDir));
  push('dir-ending', '片尾目录', () => buildDirCheck('dir-ending', '片尾目录', options.endingDir));
  push('dir-draft', '草稿输出目录', () => buildDirCheck('dir-draft', '草稿输出目录', options.draftDir));

  // 磁盘(repoRoot 所在盘)
  push('disk', '磁盘剩余空间', () => buildDiskCheck(repoRoot));

  // OCR 环境变量:不是检测当前 shell,是给 UI 的说明项(运行时由 pyrunner 注入)
  push('ocr-env', 'OCR 环境变量', () => ({
    id: 'ocr-env',
    label: 'OCR 环境变量',
    status: 'pass',
    detail: '由 run_pipeline.py 运行时注入 OMP_NUM_THREADS=1、KMP_DUPLICATE_LIB_OK=TRUE',
  }));

  return {
    checks,
    summary: summarize(checks),
    generatedAt: new Date().toISOString(),
  };
};

module.exports = {
  parseFfmpegVersionLine,
  pickJianyingAppsRootScan,
  classifyCheck,
  summarize,
  checkEnvironment,
  _internals,
};
