#!/usr/bin/env node
/**
 * 一键打包 Windows 产物(流程参照剪贴板项目 scripts/package-win.mjs,三条本机坑原样继承)。
 *
 * 步骤串行,任一步失败即非 0 退出:
 *   ① pnpm --filter prototype build —— 渲染层 rspack 产物 → prototype/dist(--skip-render 可跳)
 *   ② electron-builder —— NSIS 安装包 release/muxi-Setup-<version>.exe + release/win-unpacked
 *
 * 三条本机实测坑(剪贴板项目验证过;MUXI 环境实测 ELECTRON_RUN_AS_NODE=1 同样存在):
 *   - ELECTRON_RUN_AS_NODE=1 默认存在,不清掉 electron-builder 子进程会退化成纯 Node;
 *   - 本机无 Python,禁止 @electron/rebuild(配置已锁 npmRebuild:false);
 *   - electron-builder 默认把 Electron zip 解到 win-unpacked.tmp 再 rename,本机必报
 *     EPERM/卡死 —— 绕法:预先复制已解压的 node_modules/electron/dist 到缓存目录,
 *     -c.electronDist=<缓存> 让 builder 走 emptyDir+copyDir 分支,完全不碰那次 rename。
 *
 * 用法:
 *   node scripts/package-win.mjs                # NSIS 安装包 + win-unpacked
 *   node scripts/package-win.mjs --dir          # 只打 win-unpacked(快速验证流程)
 *   node scripts/package-win.mjs --skip-render  # 复用现有 prototype/dist(渲染层没改时)
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const RELEASE = path.join(ROOT, 'release');
const BUILDER_CONFIG = path.join(ROOT, 'electron-builder.yml');
const ELECTRON_DIST_CACHE = path.join(ROOT, 'node_modules', '.muxi-electron-dist');
// 版本标记放缓存目录外面:放里面会被 copyDir 一起复制进 win-unpacked。
const ELECTRON_DIST_MARKER = path.join(ROOT, 'node_modules', '.muxi-electron-dist.version');
const ELECTRON_PKG = path.join(ROOT, 'node_modules', 'electron', 'package.json');
const ELECTRON_DIST_SRC = path.join(ROOT, 'node_modules', 'electron', 'dist');

const args = process.argv.slice(2);
const DIR_ONLY = args.includes('--dir');
const SKIP_RENDER = args.includes('--skip-render');
const VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

/** 去掉 ELECTRON_RUN_AS_NODE —— 本机默认带,不清 electron-builder 会退化成纯 Node。 */
function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

function run(label, command, commandArgs, opts = {}) {
  console.log('\n[package-win] ▶ ' + label);
  console.log('[package-win]   ' + command + ' ' + commandArgs.join(' '));
  const result = spawnSync(command, commandArgs, {
    cwd: opts.cwd ?? ROOT,
    env: cleanEnv(opts.env ?? {}),
    stdio: 'inherit',
    shell: opts.shell ?? false,
  });
  if (result.error) {
    console.error('[package-win] ✗ ' + label + ' 启动失败: ' + result.error.message);
    return 1;
  }
  const code = result.status ?? 1;
  console.log('[package-win] ' + (code === 0 ? '✓' : '✗') + ' ' + label + ' 退出码 ' + code);
  return code;
}

// ── ⓪ 内置 Python 运行环境 ────────────────────────────────────────────────
// 安装包要零配置:没有 tools/pyenv/portable 就不能打——否则又回到「用户自己装 Python」。
const PYENV_PORTABLE = path.join(ROOT, '..', 'tools', 'pyenv', 'portable');
if (!existsSync(path.join(PYENV_PORTABLE, 'python.exe'))) {
  console.error('[package-win] 缺少内置 Python 运行环境:' + PYENV_PORTABLE);
  console.error('[package-win] 先执行 node scripts/build-pyenv.mjs(开发机已装依赖时约 1 分钟)');
  process.exit(1);
}
if (!existsSync(path.join(PYENV_PORTABLE, 'runtime.json'))) {
  console.error('[package-win] 内置 Python 运行环境没通过自检(缺 runtime.json),重跑 node scripts/build-pyenv.mjs --force');
  process.exit(1);
}

// ── ① 渲染层 ────────────────────────────────────────────────────────────
if (!SKIP_RENDER) {
  // pnpm 在 Windows 上是 .cmd,Node 18+ 不带 shell 起不了 .cmd,这里走 shell:true 整串执行。
  if (run('① 构建渲染层(prototype → dist)', 'pnpm --config.verify-deps-before-run=false --filter prototype build', [], { shell: true }) !== 0) {
    console.error('[package-win] 渲染层构建失败,终止');
    process.exit(1);
  }
} else {
  if (!existsSync(path.join(ROOT, 'prototype', 'dist', 'desktop.html'))) {
    console.error('[package-win] --skip-render 但 prototype/dist/desktop.html 不存在,终止');
    process.exit(1);
  }
  console.log('[package-win] ⚠ --skip-render:复用现有 prototype/dist');
}

// ── ② electron-builder ─────────────────────────────────────────────────
const builderCli = path.join(ROOT, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js');
if (!existsSync(builderCli)) {
  console.error('[package-win] 找不到 electron-builder:' + builderCli);
  process.exit(1);
}

/** 从 electron 缓存 zip 解出一份完整 dist(pnpm 安装只留壳,electron.exe 在 zip 里)。 */
function extractElectronFromCache(version) {
  const cacheRoot = path.join(process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local'), 'electron', 'Cache');
  if (!existsSync(cacheRoot)) return null;
  const zipName = 'electron-v' + version + '-win32-x64.zip';
  for (const entry of readdirSync(cacheRoot)) {
    const zipPath = path.join(cacheRoot, entry, zipName);
    if (!existsSync(zipPath)) continue;
    console.log('[package-win] 从缓存解压 Electron ' + version + ': ' + zipPath);
    rmSync(ELECTRON_DIST_CACHE, { recursive: true, force: true });
    mkdirSync(ELECTRON_DIST_CACHE, { recursive: true });
    // PowerShell Expand-Archive 保留 zip 内顶层目录结构(electron-v33.4.11/…),解到临时再搬一层
    const tmpExtract = ELECTRON_DIST_CACHE + '.tmp';
    rmSync(tmpExtract, { recursive: true, force: true });
    mkdirSync(tmpExtract, { recursive: true });
    const ps = spawnSync('powershell', [
      '-NoProfile', '-Command',
      'Expand-Archive -LiteralPath "' + zipPath + '" -DestinationPath "' + tmpExtract + '" -Force',
    ], { stdio: 'inherit', shell: false });
    if (ps.status !== 0) {
      console.error('[package-win] ⚠ 缓存解压失败(退出码 ' + ps.status + ')');
      rmSync(tmpExtract, { recursive: true, force: true });
      return null;
    }
    // zip 里可能是顶层目录包着一层,把内容搬到 ELECTRON_DIST_CACHE 根
    const inner = readdirSync(tmpExtract);
    const sourceDir = inner.length === 1 && statSync(path.join(tmpExtract, inner[0])).isDirectory()
      ? path.join(tmpExtract, inner[0])
      : tmpExtract;
    cpSync(sourceDir, ELECTRON_DIST_CACHE, { recursive: true, dereference: true });
    rmSync(tmpExtract, { recursive: true, force: true });
    // 默认路径会删这两项,electronDist 分支不会,所以在副本里删掉。
    rmSync(path.join(ELECTRON_DIST_CACHE, 'resources', 'default_app.asar'), { force: true });
    rmSync(path.join(ELECTRON_DIST_CACHE, 'version'), { force: true });
    writeFileSync(ELECTRON_DIST_MARKER, version, 'utf8');
    console.log('[package-win] 已解压 Electron 就绪(来自缓存 zip)');
    return ELECTRON_DIST_CACHE;
  }
  return null;
}

/** 准备一份已解压的 Electron 目录喂给 electronDist,绕开 win-unpacked.tmp→rename 的 EPERM。 */
function prepareElectronDist() {
  if (!existsSync(ELECTRON_DIST_SRC) || !existsSync(ELECTRON_PKG)) return null;
  const version = JSON.parse(readFileSync(ELECTRON_PKG, 'utf8')).version;
  const cached = existsSync(ELECTRON_DIST_MARKER) ? readFileSync(ELECTRON_DIST_MARKER, 'utf8').trim() : '';
  const complete = existsSync(path.join(ELECTRON_DIST_CACHE, 'electron.exe'));
  if (cached === version && complete) {
    console.log('[package-win] 复用已解压的 Electron ' + version + ':' + ELECTRON_DIST_CACHE);
    return ELECTRON_DIST_CACHE;
  }
  // pnpm 安装的 electron 包 dist 里只有壳(LICENSES),electron.exe 在下载缓存 zip 里 —— 先试缓存
  console.log('[package-win] node_modules 内无完整 Electron(缺 electron.exe),尝试本地缓存 zip');
  const fromCache = extractElectronFromCache(version);
  if (fromCache) return fromCache;
  console.log('[package-win] 复制一份已解压的 Electron ' + version + ' → ' + ELECTRON_DIST_CACHE);
  rmSync(ELECTRON_DIST_CACHE, { recursive: true, force: true });
  mkdirSync(ELECTRON_DIST_CACHE, { recursive: true });
  cpSync(ELECTRON_DIST_SRC, ELECTRON_DIST_CACHE, { recursive: true, dereference: true });
  // 默认路径会删这两项,electronDist 分支不会,所以在副本里预先删掉。
  rmSync(path.join(ELECTRON_DIST_CACHE, 'resources', 'default_app.asar'), { force: true });
  rmSync(path.join(ELECTRON_DIST_CACHE, 'version'), { force: true });
  writeFileSync(ELECTRON_DIST_MARKER, version, 'utf8');
  console.log('[package-win] 已解压 Electron 就绪');
  return ELECTRON_DIST_CACHE;
}

/** 清空 release/win-unpacked 残留 —— 刚打完一轮时 Windows 还握着 exe 句柄,unlink 会 EPERM,重试兜底。 */
function cleanWinUnpacked() {
  const dir = path.join(RELEASE, 'win-unpacked');
  if (!existsSync(dir)) return;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true });
      console.log('[package-win] 已清理上次产物 win-unpacked');
      return;
    } catch (e) {
      console.warn('[package-win] ⚠ 清理 win-unpacked 第 ' + attempt + ' 次失败(' + String(e).split('\n')[0] + '),等 2 秒重试');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    }
  }
  console.error('[package-win] ✗ win-unpacked 清不掉(可能有幕析.exe 还在运行),请关掉后重跑');
  process.exit(1);
}

const electronDist = prepareElectronDist();
if (electronDist === null) {
  console.warn('[package-win] ⚠ 没找到本地 Electron 解压目录,退回默认 zip 解压路径(本机大概率 EPERM/卡死)');
}

cleanWinUnpacked();
const targetArgs = DIR_ONLY ? ['--dir'] : ['nsis'];
const distArgs = electronDist === null ? [] : ['-c.electronDist=' + electronDist];
const builderCode = run(
  '② electron-builder(' + (DIR_ONLY ? 'win-unpacked' : 'nsis') + ')',
  process.execPath,
  [builderCli, '--config', BUILDER_CONFIG, '--win', ...targetArgs, ...distArgs, '--publish', 'never'],
  {
    env: {
      ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
      ELECTRON_BUILDER_BINARIES_MIRROR: 'https://npmmirror.com/mirrors/electron-builder-binaries/',
    },
  }
);

// ── 结果校验:退出码 0 不够,产物文件必须真的在 ────────────────────────────
console.log('\n[package-win] 产物目录:' + RELEASE);
let produced = [];
try {
  produced = readdirSync(RELEASE)
    .map((name) => path.join(RELEASE, name))
    .filter((p) => statSync(p).isFile())
    .filter((p) => /\.(exe|blockmap|yml)$/i.test(p));
  for (const p of produced) console.log('  ' + path.basename(p) + '  ' + statSync(p).size + ' 字节');
} catch (e) {
  console.error('[package-win] 读取 release 目录失败:' + String(e));
}

if (builderCode !== 0) {
  console.error('[package-win] electron-builder 失败(退出码 ' + builderCode + ')');
  process.exit(builderCode);
}
const unpackedExe = path.join(RELEASE, 'win-unpacked', '幕析.exe');
const setupExe = path.join(RELEASE, 'muxi-Setup-' + VERSION + '.exe');
const exeFound = DIR_ONLY ? existsSync(unpackedExe) : existsSync(setupExe);
if (!exeFound) {
  console.error('[package-win] 退出码 0 但没找到 ' + (DIR_ONLY ? unpackedExe : setupExe));
  process.exit(1);
}
// 内置运行环境必须真的进包:win-unpacked 下没有 = 装完还是跑不起来
const packedPython = path.join(RELEASE, 'win-unpacked', 'resources', 'app-root', 'tools', 'pyenv', 'portable', 'python.exe');
if (!existsSync(packedPython)) {
  console.error('[package-win] ✗ 产物里没有内置 Python:' + packedPython);
  process.exit(1);
}
console.log('[package-win] 内置 Python 已进包:' + packedPython);
console.log('[package-win] 完成');
