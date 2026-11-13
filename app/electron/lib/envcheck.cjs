'use strict';

/**
 * 环境自检:把本机事实(剪映 / ffmpeg / ffprobe / 内置运行环境 / 目录 / 磁盘)检测出来给用户看。
 * 不 import electron;命令执行统一走可注入的 _internals.runCapture(异步,不阻塞主进程)。
 * 每项除 {id,label,status,detail} 外,未通过时还带 fix:告诉 UI 能一键修还是只能给指引。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const media = require('./media.cjs');
const pyenv = require('./pyenv.cjs');

// 默认仓库根只按 dev 布局推导(__dirname = <仓库根>/app/electron/lib 向上三级)。
// 打包态由 main.cjs(app.isPackaged)通过 opts.repoRoot 注入(<resources>/app-root)。
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const RUN_TIMEOUT_MS = 15000;
// Python 组件探测要 import rapidocr/cv2/numpy/onnxruntime 等重型库:
// 首次启动(冷磁盘缓存 + 杀毒软件实时扫描)下 import 本身就可能要几十秒,
// 15s 会把「组件齐备」误判成「执行超时/缺少组件」,给到 40s 余量。
const PY_PACKAGES_TIMEOUT_MS = 40000;
// 单个 Python 候选解释器的版本探测:快速失败,好换下一个候选,不必等满全局超时
const PY_VERSION_TIMEOUT_MS = 12000;
const EXPECTED_ONNXRUNTIME_VERSION = '1.20.1';
// 剪映 11.7 起草稿默认加密,生成的草稿仍可能打不开:只能警示,不能自动修。
const JIANYING_ENCRYPTED_FROM = [11, 7];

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

/** 异步跑一个命令并收 stdout/stderr:超过 timeoutMs 直接杀进程,永不 reject。 */
const runCapture = (exe, args, timeoutMs = RUN_TIMEOUT_MS) =>
  new Promise((resolve) => {
    if (!exe) {
      resolve({ ok: false, code: null, stdout: '', stderr: '命令为空' });
      return;
    }
    let settled = false;
    let child;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* 进程可能已退出 */
      }
      finish({ ok: false, code: null, stdout: '', stderr: '执行超时' });
    }, timeoutMs);
    try {
      child = spawn(exe, Array.isArray(args) ? args : [], { windowsHide: true });
    } catch (error) {
      finish({ ok: false, code: null, stdout: '', stderr: String((error && error.message) || error) });
      return;
    }
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (error) => {
      finish({ ok: false, code: null, stdout, stderr: String((error && error.message) || error) });
    });
    child.on('close', (code) => {
      finish({ ok: code === 0, code, stdout, stderr });
    });
  });

// 测试通过替换这两个成员注入假实现(晚绑定,内部一律经 _internals 调用;
// 假实现返回普通对象也能被 await,测试无需改成 async)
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

/** 从目录名列表里挑剪映版本目录(形如 `8.9.0.13361`),返回数值最大的那个;无匹配 → null。 */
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

/**
 * 真正决定「产线能不能跑」的项。
 * 剪映装没装 / 剪映版本 / 剪映默认草稿根 / 内置运行时 / 磁盘余量都只是提醒：
 * 草稿是写文件，剪映可以后装；为这些项拦住「一键出片」是误伤。
 */
const BLOCKING_CHECK_IDS = new Set([
  'ffmpeg',
  'ffprobe',
  'python',
  'python-venv-packages',
  'dir-material',
  'dir-ending',
  'dir-draft',
  'jianying-draft-custom',
]);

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
// 修复指引:status 不是 pass 的项带 fix,UI 据此出一键修复按钮或分步指引
// ---------------------------------------------------------------------------

const FIX_GUIDES = {
  jianying: {
    kind: 'guide',
    label: '安装剪映',
    url: 'https://lv.ulikecam.com/',
    steps: ['到剪映官网下载并安装(免费)', '安装后重新点「重新检测」', '装好后剪映会自动建好自己的草稿目录'],
  },
  'jianying-version': {
    kind: 'guide',
    label: '版本兼容说明',
    steps: [
      '剪映 11.7 起草稿默认加密,生成出来的草稿可能打不开',
      '稳妥做法:用剪映 11.6 或更早版本打开草稿',
      '也可以先生成一条,用当前剪映打开试试;打不开再降版本',
      '这条路没法自动修,只能事前提醒',
    ],
  },
  'jianying-draft-root': {
    kind: 'guide',
    label: '怎么让剪映建好草稿目录',
    steps: ['打开剪映,随便新建一个草稿再关掉', '或者在设置里把草稿输出目录改成自己的文件夹', '改完点「重新检测」'],
  },
  'jianying-draft-custom': { kind: 'auto', action: 'create-dir', target: 'draftDir', label: '自动创建草稿目录' },
  ffmpeg: { kind: 'auto', action: 'use-bundled-ffmpeg', label: '改用应用自带的 ffmpeg' },
  ffprobe: { kind: 'auto', action: 'use-bundled-ffmpeg', label: '改用应用自带的 ffprobe' },
  python: { kind: 'auto', action: 'reset-python-path', label: '恢复使用内置运行环境' },
  'runtime-portable': {
    kind: 'guide',
    label: '内置运行环境说明',
    steps: ['安装版自带运行环境,不需要额外安装', '开发版请先运行 pnpm build:pyenv 生成 tools/pyenv/portable', '或在设置里手动指定 Python 解释器'],
  },
  'python-venv-packages': {
    kind: 'auto',
    action: 'reinstall-packages',
    label: '重新检查组件',
    steps: ['内置运行环境损坏时,重新安装应用即可修复', '开发版可删掉 tools/pyenv/portable 后重新运行 pnpm build:pyenv'],
  },
  'dir-material': { kind: 'auto', action: 'create-dir', target: 'materialDir', label: '自动新建素材目录' },
  'dir-ending': { kind: 'auto', action: 'create-dir', target: 'endingDir', label: '自动新建片尾目录' },
  'dir-draft': { kind: 'auto', action: 'create-dir', target: 'draftDir', label: '自动新建草稿输出目录' },
  disk: {
    kind: 'guide',
    label: '腾出空间的办法',
    steps: ['清空回收站', '把旧的草稿/成片挪到别的盘', '至少留 10GB 再开始生成'],
  },
};

/** 只给未通过的项挂 fix(pass 项 UI 不需要按钮) */
const decorateFixes = (checks) =>
  (Array.isArray(checks) ? checks : []).map((check) => {
    if (!check || check.status === 'pass') return check;
    const guide = FIX_GUIDES[check.id];
    return guide ? { ...check, fix: { ...guide } } : check;
  });

// ---------------------------------------------------------------------------
// 各检测项构造
// ---------------------------------------------------------------------------

const buildJianyingCheck = (jianyingRoot) => {
  const id = 'jianying';
  const label = '剪映';
  if (!dirExists(jianyingRoot)) {
    return { id, label, status: 'fail', detail: '没检测到剪映(先装好剪映再回来检测)' };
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
        detail: `找到剪映 ${version} 的目录,但没找到启动程序(目录: ${scanDir})`,
      };
    }
    return { id, label, status: 'fail', detail: `剪映目录在,但没找到启动程序(${jianyingRoot}),建议重装剪映` };
  }
  if (version) {
    return { id, label, status: 'pass', detail: `已安装,版本 ${version}` };
  }
  return { id, label, status: 'pass', detail: '已安装(版本号没读出来,不影响使用)' };
};

/** 剪映 11.7+ 草稿加密:单独一项,只警示、不阻断(草稿生成不依赖剪映进程) */
const buildJianyingVersionCheck = (version) => {
  const id = 'jianying-version';
  const label = '剪映版本兼容';
  if (!version) {
    return { id, label, status: 'warn', detail: '没读到剪映版本号,无法判断草稿能不能打开' };
  }
  const parts = versionToParts(version);
  if (compareVersionParts(parts, JIANYING_ENCRYPTED_FROM) >= 0) {
    return {
      id,
      label,
      status: 'warn',
      detail: `剪映 ${parts[0]}.${parts[1]} 会加密草稿,生成出来的草稿可能打不开;建议用 11.6 或更早版本`,
    };
  }
  return { id, label, status: 'pass', detail: `剪映 ${version},可以打开生成的草稿` };
};

const buildDraftRootCheck = (defaultDraftRoot) => {
  const id = 'jianying-draft-root';
  const label = '剪映草稿目录';
  if (dirExists(defaultDraftRoot)) {
    return { id, label, status: 'pass', detail: '已找到剪映的草稿目录' };
  }
  return {
    id,
    label,
    status: 'fail',
    detail: '剪映还没建草稿目录(在本机剪映里新建过一个草稿就会有)',
  };
};

const buildDirCheck = (id, label, rawDir) => {
  const target = typeof rawDir === 'string' ? rawDir.trim() : '';
  if (!target) {
    return { id, label, status: 'warn', detail: '还没设置路径,先选一个文件夹' };
  }
  // 复用 media.cjs 的 checkDirectory(存在性 + 可读 + 写删临时文件)
  const result = media.checkDirectory(target, { writable: true });
  if (result.ok) {
    return { id, label, status: 'pass', detail: `可以读写: ${target}` };
  }
  return { id, label, status: 'fail', detail: `这个文件夹用不了(${result.error || '不可写'}): ${target}` };
};

/** ffmpeg/ffprobe 探测(异步,和 Python 探测并行跑) */
const probeVersion = async (exe) => {
  const res = await _internals.runCapture(exe, ['-version']);
  const line = firstNonEmptyLine(res.stdout);
  return { res, line, version: parseFfmpegVersionLine(line) };
};

/**
 * ffmpeg / ffprobe 共用:手动路径 / PATH(detectFfmpeg)命中 → 跑 `-version` 取版本;
 * PATH 命中的是 2018 老快照 → warn 提示改用自带(detectFfmpeg 运行时不会自动切换,切换走 env-fix);
 * 命中但取不到版本 → warn;应用自带也拿不到 → warn;什么都找不到 → fail。
 */
const buildFfToolCheck = async (kind, label, detect, toolsBinDir, rawManualPath) => {
  const info = kind === 'ffmpeg' ? detect.ffmpeg : detect.ffprobe;
  const toolsExe = path.join(toolsBinDir, process.platform === 'win32' ? `${kind}.exe` : kind);
  const manual = typeof rawManualPath === 'string' ? rawManualPath.trim() : '';
  const manualHit = Boolean(manual) && info.found && samePath(info.path, manual);

  if (info.found && info.path) {
    const { res, line, version } = await probeVersion(info.path);
    if (version) {
      if (!manualHit && isLegacyFfmpegLine(line)) {
        const toolsProbe = await probeVersion(toolsExe);
        if (toolsProbe.version) {
          return {
            id: kind,
            label,
            status: 'warn',
            detail: `系统里装的是 2018 年及以前的旧版本(${version}),应用自带 ${toolsProbe.version} 可用;运行时不会自动切换,建议在「环境修复」里改用自带版本`,
          };
        }
        return {
          id: kind,
          label,
          status: 'warn',
          detail: `系统里的版本太旧(${version}),建议改用应用自带版本${isFile(toolsExe) ? '' : '(当前设备上没有自带版本)'}`,
        };
      }
      return {
        id: kind,
        label,
        status: 'pass',
        detail: `版本 ${version}(${manualHit ? '手动指定' : '系统安装'})`,
      };
    }
    // 命中了但取不到版本 → 提示改用自带(detectFfmpeg 不会自动切换,不谎报已切换)
    const toolsProbe = await probeVersion(toolsExe);
    if (toolsProbe.version) {
      return {
        id: kind,
        label,
        status: 'warn',
        detail: `系统里的 ${label} 跑不起来,应用自带 ${toolsProbe.version} 可用;运行时不会自动切换,建议在「环境修复」里改用自带版本`,
      };
    }
    return {
      id: kind,
      label,
      status: 'fail',
      detail: `${label} 找到了但跑不起来: ${tail(res.stderr) || tail(res.stdout, 120) || '没有输出'}`,
    };
  }

  if (isFile(toolsExe)) {
    const toolsProbe = await probeVersion(toolsExe);
    if (toolsProbe.version) {
      return { id: kind, label, status: 'pass', detail: `版本 ${toolsProbe.version}(应用自带)` };
    }
    return { id: kind, label, status: 'fail', detail: `${label} 跑不起来: ${tail(toolsProbe.res.stderr) || '没有输出'}` };
  }

  return { id: kind, label, status: 'fail', detail: `没找到 ${label}(系统里没有,应用自带目录里也没有)` };
};

/** 依次尝试 手动路径 → 内置运行环境 → 开发机 venv → PATH `python`,返回选中的解释器。 */
const resolvePython = async (rawManualPath, repoRoot) => {
  const tried = [];
  for (const candidate of pyenv.pythonCandidates({ repoRoot, configPythonPath: rawManualPath })) {
    const where = pyenv.PYTHON_SOURCE_LABELS[candidate.source] || candidate.source;
    if (candidate.exe !== 'python' && !isFile(candidate.exe)) {
      tried.push(`${where}(未安装)`);
      continue;
    }
    const res = await _internals.runCapture(candidate.exe, ['-c', PY_VERSION_SNIPPET], PY_VERSION_TIMEOUT_MS);
    const out = String(res.stdout || '').trim();
    if (res.ok && /^3\.\d+/.test(out)) {
      return {
        selected: { exe: candidate.exe, source: candidate.source, label: where, version: out },
        tried,
      };
    }
    tried.push(`${where}(启动失败)`);
  }
  return { selected: null, tried };
};

const buildPythonCheck = (probe) => {
  const id = 'python';
  const label = '运行环境';
  if (!probe) return { id, label, status: 'fail', detail: '没找到可用的运行环境' };
  if (probe.error) return { id, label, status: 'fail', detail: `运行环境检测出错: ${probe.error}` };
  if (probe.selected) {
    return {
      id,
      label,
      status: 'pass',
      detail: `${probe.selected.label} ${probe.selected.version}(已就绪,不用另装)`,
    };
  }
  return {
    id,
    label,
    status: 'fail',
    detail: `没找到可用的运行环境。内置、系统、手动指定都试过了: ${probe.tried.join('; ') || '(无候选)'}`,
  };
};

const buildPackagesCheck = async (probe) => {
  const id = 'python-venv-packages';
  const label = '运行组件';
  const selected = probe && probe.selected;
  if (!selected) {
    return { id, label, status: 'fail', detail: '运行环境没就绪,组件检测先跳过' };
  }
  const res = await _internals.runCapture(selected.exe, ['-c', PY_PACKAGES_SNIPPET], PY_PACKAGES_TIMEOUT_MS);
  if (!res.ok) {
    return { id, label, status: 'fail', detail: `组件检测失败: ${tail(res.stderr) || '没有输出'}` };
  }
  let parsed;
  try {
    parsed = JSON.parse(String(res.stdout || '').trim() || '{}');
  } catch {
    return { id, label, status: 'fail', detail: `组件检测结果读不出来: ${tail(res.stdout, 160)}` };
  }
  const missing = Array.isArray(parsed.missing) ? parsed.missing.map(String) : [];
  if (missing.length) {
    return {
      id,
      label,
      status: 'fail',
      detail: `缺少组件: ${missing.join(', ')}(安装版重装应用即可修复)`,
    };
  }
  const onnxVersion = String(parsed.onnxruntime || '');
  if (onnxVersion && onnxVersion !== EXPECTED_ONNXRUNTIME_VERSION) {
    return {
      id,
      label,
      status: 'warn',
      detail: `组件齐备,但 onnxruntime 是 ${onnxVersion}(实测稳定版 ${EXPECTED_ONNXRUNTIME_VERSION},不要升级)`,
    };
  }
  return { id, label, status: 'pass', detail: `组件齐备${onnxVersion ? `(onnxruntime ${onnxVersion})` : ''}` };
};

/** 内置运行环境:零配置的关键。缺失只 warn(开发机上用 .venv 也能跑) */
const buildPortableCheck = (repoRoot) => {
  const id = 'runtime-portable';
  const label = '内置运行环境';
  const exe = pyenv.portablePython(repoRoot);
  if (!isFile(exe)) {
    return {
      id,
      label,
      status: 'warn',
      detail: '这台机器上没有内置运行环境(安装版才带),当前用的是系统环境',
    };
  }
  const info = pyenv.readPortableRuntime(repoRoot);
  const version = info && info.pythonVersion ? String(info.pythonVersion) : '';
  return {
    id,
    label,
    status: 'pass',
    detail: `已内置${version ? ` Python ${version}` : ''},用户不用装任何东西`,
  };
};

const buildDiskCheck = (repoRoot) => {
  const id = 'disk';
  const label = '磁盘空间';
  let stats;
  try {
    stats = fs.statfsSync(repoRoot);
  } catch {
    return { id, label, status: 'warn', detail: '读不到磁盘可用空间,略过这项' };
  }
  const freeBytes = Number(stats.bavail) * Number(stats.bsize);
  if (!Number.isFinite(freeBytes) || freeBytes < 0) {
    return { id, label, status: 'warn', detail: '读不到磁盘可用空间,略过这项' };
  }
  const freeGb = freeBytes / 1024 ** 3;
  const drive = path.parse(repoRoot).root || repoRoot;
  if (freeGb < 1) {
    return { id, label, status: 'fail', detail: `只剩 ${freeGb.toFixed(2)} GB(${drive}),生成草稿可能失败` };
  }
  if (freeGb < 10) {
    return { id, label, status: 'warn', detail: `只剩 ${freeGb.toFixed(1)} GB(${drive}),建议先清出空间` };
  }
  return { id, label, status: 'pass', detail: `可用 ${freeGb.toFixed(1)} GB(${drive})` };
};

// ---------------------------------------------------------------------------
// 总检
// ---------------------------------------------------------------------------

/**
 * opts: {ffmpegPath?, ffprobePath?, pythonPath?, draftDir?, materialDir?, endingDir?, repoRoot?}
 * 返回 {checks, summary, generatedAt};任何单项异常都折成该项 fail,不让总检抛。
 * 命令探测全部异步并行,主进程不会被 spawnSync 卡住。
 */
const checkEnvironment = async (opts = {}) => {
  const options = opts && typeof opts === 'object' ? opts : {};
  const repoRoot =
    typeof options.repoRoot === 'string' && options.repoRoot.trim()
      ? path.resolve(options.repoRoot.trim())
      : DEFAULT_REPO_ROOT;
  const toolsBinDir = path.join(repoRoot, 'tools', 'ffmpeg', 'bin');
  const jianyingRoot = path.join(os.homedir(), 'AppData', 'Local', 'JianyingPro');
  const defaultDraftRoot = path.join(jianyingRoot, 'User Data', 'Projects', 'com.lveditor.draft');

  // 剪映目录只读一次,版本项和安装项共用
  let jianyingVersion = null;
  try {
    const appsDir = path.join(jianyingRoot, 'Apps');
    const scanDir = dirExists(appsDir) ? appsDir : jianyingRoot;
    if (dirExists(scanDir)) jianyingVersion = pickJianyingAppsRootScan(fs.readdirSync(scanDir));
  } catch {
    jianyingVersion = null;
  }

  // 先启动探测(立即开始),再按声明顺序收集结果
  const pythonProbePromise = resolvePython(options.pythonPath, repoRoot).catch((error) => ({
    error: String((error && error.message) || error),
    selected: null,
    tried: [],
  }));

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
    detect.detectError = String((error && error.message) || error);
  }

  const tasks = [];
  const add = (id, label, build) => {
    tasks.push(
      (async () => {
        try {
          return classifyCheck(await build());
        } catch (error) {
          return classifyCheck({
            id,
            label,
            status: 'fail',
            detail: `检测项内部异常: ${(error && error.message) || error}`,
          });
        }
      })(),
    );
  };

  // 剪映
  add('jianying', '剪映', () => buildJianyingCheck(jianyingRoot));
  add('jianying-version', '剪映版本兼容', () => buildJianyingVersionCheck(jianyingVersion));
  add('jianying-draft-root', '剪映草稿目录', () => buildDraftRootCheck(defaultDraftRoot));

  // 自定义草稿目录(与剪映默认草稿根不同才另报一项)
  const draftDir = typeof options.draftDir === 'string' ? options.draftDir.trim() : '';
  const draftDirIsDefault = draftDir && samePath(draftDir, defaultDraftRoot);
  if (draftDir && !draftDirIsDefault) {
    add('jianying-draft-custom', '剪映草稿目录(自定义)', () =>
      buildDirCheck('jianying-draft-custom', '剪映草稿目录(自定义)', draftDir),
    );
  }

  add('ffmpeg', 'ffmpeg', () => buildFfToolCheck('ffmpeg', 'ffmpeg', detect, toolsBinDir, options.ffmpegPath));
  add('ffprobe', 'ffprobe', () => buildFfToolCheck('ffprobe', 'ffprobe', detect, toolsBinDir, options.ffprobePath));

  // 运行环境:先选解释器,组件检测复用同一个
  add('python', '运行环境', async () => buildPythonCheck(await pythonProbePromise));
  add('runtime-portable', '内置运行环境', () => buildPortableCheck(repoRoot));
  add('python-venv-packages', '运行组件', async () => buildPackagesCheck(await pythonProbePromise));

  // 目录可写
  add('dir-material', '素材目录', () => buildDirCheck('dir-material', '素材目录', options.materialDir));
  add('dir-ending', '片尾目录', () => buildDirCheck('dir-ending', '片尾目录', options.endingDir));
  add('dir-draft', '草稿输出目录', () => buildDirCheck('dir-draft', '草稿输出目录', options.draftDir));

  // 磁盘(repoRoot 所在盘)
  add('disk', '磁盘空间', () => buildDiskCheck(repoRoot));

  const checks = decorateFixes(await Promise.all(tasks));

  return {
    checks,
    summary: summarize(checks),
    // 只有这些项没过才会拦住生成；其余 fail 仅作提醒
    blocking: checks.filter((c) => c.status === 'fail' && BLOCKING_CHECK_IDS.has(c.id)).map((c) => c.id),
    generatedAt: new Date().toISOString(),
  };
};

// ---------------------------------------------------------------------------
// 体检结果缓存：整进程只跑一次（启动后台），之后各页面 / 生成闸门共享同一份报告。
// 指纹只取会改变检测结论的配置；force 用于用户主动点「重新检测」。
// ---------------------------------------------------------------------------

const READINESS_CACHE_FIELDS = [
  'ffmpegPath', 'ffprobePath', 'pythonPath',
  'materialDir', 'endingDir', 'draftDir', 'repoRoot',
];

const readinessFingerprint = (opts) =>
  READINESS_CACHE_FIELDS.map((key) => `${key}=${String((opts && opts[key]) || '').trim().toLowerCase()}`).join('|');

const getBlockingFailures = (report) =>
  (Array.isArray(report && report.checks) ? report.checks : []).filter(
    (check) => check && check.status === 'fail' && BLOCKING_CHECK_IDS.has(check.id),
  );

const getAdvisoryFailures = (report) =>
  (Array.isArray(report && report.checks) ? report.checks : []).filter(
    (check) => check && check.status === 'fail' && !BLOCKING_CHECK_IDS.has(check.id),
  );

/**
 * @param {{ttlMs?: number, check?: (opts: object) => Promise<object>}} input
 * 返回 { get(opts, force), invalidate(), peek() }；并发调用共用同一个 in-flight 检测。
 */
// 默认 24 小时 ≈ 应用一次运行期间只检测一次；配置指纹变化、用户主动 force、
// 一键修复后的复检都会另跑，不会用到过期事实。
const createEnvProvider = ({ ttlMs = 24 * 60 * 60 * 1000, check = checkEnvironment } = {}) => {
  let cached = null;
  let inFlight = null;
  let generation = 0;

  const execute = (opts) => {
    const key = readinessFingerprint(opts);
    if (inFlight && inFlight.key === key) return inFlight.promise;
    const gen = ++generation;
    const entry = { key, gen, promise: null };
    entry.promise = Promise.resolve()
      .then(() => check(opts))
      .then((report) => {
        // force 重跑后，旧的 in-flight 结果不得覆盖新报告
        if (gen === generation) cached = { key, at: Date.now(), report };
        return report;
      })
      .finally(() => {
        if (inFlight === entry) inFlight = null;
      });
    inFlight = entry;
    return entry.promise;
  };

  return {
    get: (opts = {}, force = false) => {
      const key = readinessFingerprint(opts);
      if (!force && cached && cached.key === key && Date.now() - cached.at < ttlMs) {
        return Promise.resolve(cached.report);
      }
      if (force) {
        cached = null;
        inFlight = null;
      }
      return execute(opts);
    },
    invalidate: () => {
      cached = null;
      inFlight = null;
      generation += 1;
    },
    peek: () => (cached && Date.now() - cached.at < ttlMs ? cached.report : null),
  };
};

/** 全进程唯一实例：main.cjs 启动预热与各 IPC 路由共用，避免四处各跑一遍 */
const envProvider = createEnvProvider({ check: checkEnvironment });

module.exports = {
  parseFfmpegVersionLine,
  pickJianyingAppsRootScan,
  classifyCheck,
  summarize,
  decorateFixes,
  checkEnvironment,
  BLOCKING_CHECK_IDS,
  getBlockingFailures,
  getAdvisoryFailures,
  createEnvProvider,
  envProvider,
  FIX_GUIDES,
  _internals,
};
