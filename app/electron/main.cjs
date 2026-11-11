'use strict';

const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { ConfigStore } = require('./lib/config.cjs');
const { createWindowSaver } = require('./lib/window-state.cjs');
const {
  detectFfmpeg,
  probeVideo,
  listEpisodes,
  checkDirectory,
} = require('./lib/media.cjs');
const { createPipelineService, resolvePythonPath } = require('./lib/pipeline-service.cjs');
const { collectArtifacts } = require('./lib/artifacts.cjs');
const { collectSnapshots } = require('./lib/snapshots.cjs');
const { inspectDraftsRoot, defaultDraftsRoot } = require('./lib/draft-inspect.cjs');
const { computePreflight, probeEndings } = require('./lib/preflight.cjs');
const envcheck = require('./lib/envcheck.cjs');
const {
  buildMediaUrl,
  decodeMediaUrl,
  guessContentTypeFromPath,
  isAllowedMediaPath,
} = require('./lib/media-protocol.cjs');
const { applyProbeRoot } = require('./lib/media-root.cjs');
const { spawn } = require('node:child_process');
const {
  GROUPS, PARAM_SCHEMA, PRESETS,
  normalizeProjectConfig, buildSpecOverrides, unknownKeys, applyPresetConfig,
} = require('./lib/project-config.cjs');

const APP_NAME = '幕析';
/** Windows 上 userData 目录按这个名字落盘：%APPDATA%/Muxi(2026-11-08 更名幕析,配置目录全新,不迁移旧 ShortDramaSlicer 数据) */
app.setName('Muxi');

/**
 * 仓库根(放 skills/ 与 tools/)。
 * T23 打包布局约定:main.cjs 是唯一知道打包态的地方(app.isPackaged)——
 * electron-builder extraResources 把 skills/tools 落到 <resources>/app-root/(见 app/electron-builder.yml),
 * 与仓库同构;打包后下游(pipeline-service / envcheck)一律吃这里的注入值,自身不感知 electron。
 * dev 态:app/electron 向上两级。
 */
const REPO_ROOT = app.isPackaged
  ? path.join(process.resourcesPath, 'app-root')
  : path.resolve(__dirname, '../..');

const PAGE_TITLES = {
  start: '开始',
  import: '导入',
  understand: '理解',
  cut: '剪辑',
  library: '片尾库',
  settings: '设置',
};

const DEV_URL = process.env.ELECTRON_START_URL || '';
const RENDERER_HTML = path.resolve(__dirname, '../prototype/dist/desktop.html');

// ---- media:// 自定义协议(T10)----
// dev 渲染层在 http://localhost:3000,<video src="file:///..."> 会被 webSecurity 拦;
// 让渲染层拿 media:/// URL,由主进程校验白名单后回源 file://。
// Electron 33 行为依据(以 node_modules/electron@33.4.11/electron.d.ts 为准):
// - registerSchemesAsPrivileged 必须在 app.ready 之前调用;privileges.stream 让 <video>
//   可流式播放(支持 Range 拖进度条),supportFetchAPI 允许渲染层 fetch 该 scheme。
// - protocol.handle(Electron >= 25)收标准 Request、返回 Response | Promise<Response>。
// - net.fetch 默认可请求 file: 走内置 file 协议实现(支持 Range);handler 里 fetch 的
//   是 file:// 而非自定义协议,不存在递归,也无需 bypassCustomProtocolHandlers。
// 必须在模块加载期(app.ready 前)注册,放 createWindow 之后就来不及了。
protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { stream: true, supportFetchAPI: true } },
]);

/**
 * 威胁模型:渲染层代码等同于第三方页面代码,一旦被注入,这段白名单就是最后一道防线。
 * media:// handler 与 desktop:media-url IPC 都只认下面四个配置根,防止任意读盘。
 */
const collectMediaRoots = (config) => {
  const paths = (config && config.paths) || {};
  const pipeline = (config && config.pipeline) || {};
  return [paths.materialRoot, paths.endingRoot, pipeline.lastWorkDir, paths.draftOutput]
    .map((root) => (typeof root === 'string' ? root.trim() : ''))
    .filter(Boolean);
};

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {ConfigStore | null} */
let store = null;
/** @type {ReturnType<typeof createWindowSaver> | null} */
let windowSaver = null;

const getStore = () => {
  if (!store) {
    store = new ConfigStore(app.getPath('userData'));
  }
  return store;
};

const sendProgress = (sender, payload) => {
  if (sender && !sender.isDestroyed()) {
    sender.send('desktop:progress', payload);
  }
};

const createWindow = () => {
  const config = getStore().get();
  const defaults = config.window || {};
  const width = Number(defaults.width) || 1440;
  const height = Number(defaults.height) || 900;

  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 1024,
    minHeight: 720,
    center: true,
    show: false,
    title: APP_NAME,
    backgroundColor: '#1c1917',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.resolve(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  // 桌面应用不需要菜单栏（也就没有浏览器地址栏 / 标签页）
  Menu.setApplicationMenu(null);

  // 窗口尺寸记忆（T22）：resize/maximize 走 500ms 防抖合并落 config.window，
  // 纯逻辑在 lib/window-state.cjs（可注入 timer 测试），这里只做事件接线。
  windowSaver = createWindowSaver({
    patch: (windowPatch) => getStore().patch(windowPatch),
    getCurrent: () => getStore().get(),
  });
  mainWindow.on('resize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const bounds = mainWindow.getBounds();
    windowSaver.onResize(bounds.width, bounds.height);
  });
  mainWindow.on('maximize', () => windowSaver.onMaximize());
  mainWindow.on('unmaximize', () => windowSaver.onUnmaximize());

  // 上次关窗时是最大化 → show 之前先 maximize（show 由下方 ready-to-show 触发）
  if (windowSaver.shouldRestoreMaximized(config)) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) mainWindow.show();
  });

  if (DEV_URL) {
    mainWindow.loadURL(DEV_URL);
    if (process.env.ELECTRON_OPEN_DEVTOOLS === '1') {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  } else if (fs.existsSync(RENDERER_HTML)) {
    mainWindow.loadFile(RENDERER_HTML);
  } else {
    dialog.showErrorBox(
      '缺少构建产物',
      `找不到 ${RENDERER_HTML}\n请先执行 pnpm build:prototype，或使用 pnpm electron:dev 启动开发版。`,
    );
  }

  // 外部链接交给系统浏览器，窗口自身不允许跳转到站外
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
};

/**
 * media:// 协议 handler(须在 app.ready 后调用;URL 契约见 lib/media-protocol.cjs 文件头)。
 * 每个请求都重新过白名单——roots 从 config 实时取,改配置不用重启。
 * 白名单是安全边界:decodeMediaUrl 拿回的路径必须经 isAllowedMediaPath,才允许回源 file://。
 */
const registerMediaProtocol = () => {
  protocol.handle('media', async (request) => {
    // 1) media:/// URL → 绝对路径
    const decodedPath = decodeMediaUrl(request.url);
    // 2) 白名单校验(唯一安全边界)
    const check = isAllowedMediaPath(decodedPath, collectMediaRoots(getStore().get()));
    if (!check.ok) {
      return new Response('Forbidden', { status: 403 });
    }
    // 3) 回源 file://。fs.realpathSync.native 是 libuv 原生实现(Windows 上返回磁盘真实
    //    大小写并解析 junction),利于 Chromium 精确命中;不可用或文件刚被删就退回
    //    normalized 路径,让 net.fetch 自然失败 → 下面兜底 404。
    let response;
    try {
      let realPath = check.normalized;
      if (fs.realpathSync.native) {
        try {
          realPath = fs.realpathSync.native(check.normalized);
        } catch {
          // 文件在白名单校验后消失:保持 normalized,交给 net.fetch 失败
        }
      }
      response = await net.fetch(pathToFileURL(realPath).toString());
    } catch {
      return new Response('Not Found', { status: 404 });
    }
    // 4) 透传 body/状态码,按扩展名补 Content-Type(未知 → application/octet-stream)
    const headers = new Headers(response.headers);
    headers.set('Content-Type', guessContentTypeFromPath(check.normalized));
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
};

const registerIpc = () => {
  // 预加载脚本同步拿一次配置，让渲染进程首帧就能用本地路径 / 持久态
  ipcMain.on('desktop:config-sync', (event) => {
    event.returnValue = getStore().get();
  });

  ipcMain.handle('desktop:config-get', () => getStore().get());

  ipcMain.handle('desktop:config-set', (_event, patch) => getStore().patch(patch || {}));

  ipcMain.handle('desktop:state-load', (_event, key) => getStore().getState(key));

  ipcMain.handle('desktop:state-save', (_event, key, value) => {
    if (typeof key !== 'string' || !key) return false;
    getStore().setState(key, value);
    return true;
  });

  ipcMain.handle('desktop:pick-directory', async (_event, options = {}) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: options.title || '选择文件夹',
      defaultPath: options.defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, path: '' };
    }
    return { canceled: false, path: result.filePaths[0] };
  });

  ipcMain.handle('desktop:pick-file', async (_event, options = {}) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: options.title || '选择文件',
      defaultPath: options.defaultPath || undefined,
      properties: ['openFile'],
      filters: Array.isArray(options.filters) ? options.filters : undefined,
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, path: '' };
    }
    return { canceled: false, path: result.filePaths[0] };
  });

  ipcMain.handle('desktop:list-episodes', (_event, dir) => {
    const result = listEpisodes(dir);
    if (result.ok) {
      getStore().patch({ paths: { materialRoot: result.dir } });
    }
    return result;
  });

  ipcMain.handle('desktop:check-directory', (_event, dir, options) =>
    checkDirectory(dir, options),
  );

  ipcMain.handle('desktop:ffmpeg-status', () => detectFfmpeg(getStore().get()));

  ipcMain.handle('desktop:ffmpeg-set-path', (_event, exePath) => {
    const target = String(exePath || '').trim();
    if (!target) {
      getStore().patch({ ffmpeg: { ffmpegPath: '', ffprobePath: '' } });
      return { ok: true, status: detectFfmpeg(getStore().get()) };
    }
    const info = fs.existsSync(target) && fs.statSync(target).isFile();
    if (!info) {
      return { ok: false, error: '该路径不存在或不是可执行文件', status: detectFfmpeg(getStore().get()) };
    }
    const sibling = path.join(
      path.dirname(target),
      process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe',
    );
    const ffprobePath = fs.existsSync(sibling) ? sibling : '';
    getStore().patch({ ffmpeg: { ffmpegPath: target, ffprobePath } });
    return { ok: true, status: detectFfmpeg(getStore().get()) };
  });

  ipcMain.handle('desktop:probe-media', async (event, filePath) => {
    const status = detectFfmpeg(getStore().get());
    if (!status.ffprobe.found) {
      return { ok: false, path: filePath, error: '未找到 ffprobe：请先安装 ffmpeg，或在设置里手动指定路径' };
    }
    sendProgress(event.sender, { task: 'probe', phase: 'start', percent: 5, file: filePath });
    const probe = await probeVideo(filePath, status.ffprobe.path);
    sendProgress(event.sender, {
      task: 'probe',
      phase: probe.ok ? 'done' : 'error',
      percent: 100,
      file: filePath,
    });
    return probe;
  });

  ipcMain.handle('desktop:probe-directory', async (event, dir) => {
    const status = detectFfmpeg(getStore().get());
    const listed = listEpisodes(dir);
    if (!listed.ok) return { ...listed, probes: [] };
    if (!status.ffprobe.found) {
      return { ...listed, probes: [], error: '未找到 ffprobe：请先安装 ffmpeg，或在设置里手动指定路径' };
    }

    // 成功路径才登记素材根:media:// 白名单四个根默认全空,不回写的话
    // desktop:media-url 一律 empty-roots,导入页拿不到可播放的片源。
    // 只认主进程 listEpisodes 返回的真实 dir,绝不从渲染层入参放宽白名单。
    const rootPatch = applyProbeRoot(getStore().get(), listed);
    if (rootPatch) getStore().patch(rootPatch);

    const total = listed.episodes.length;
    const probes = [];
    for (let index = 0; index < total; index += 1) {
      const episode = listed.episodes[index];
      sendProgress(event.sender, {
        task: 'probe-directory',
        phase: 'probing',
        percent: Math.round((index / Math.max(1, total)) * 100),
        current: index + 1,
        total,
        file: episode.name,
      });
      probes.push(await probeVideo(episode.path, status.ffprobe.path));
    }
    sendProgress(event.sender, {
      task: 'probe-directory',
      phase: 'done',
      percent: 100,
      current: total,
      total,
      file: '',
    });
    return { ...listed, probes };
  });

  // 渲染层提前问「这个绝对路径能不能播」:过白名单后发 media:/// URL(T13 播放器用)
  ipcMain.handle('desktop:media-url', (_event, absPath) => {
    const check = isAllowedMediaPath(absPath, collectMediaRoots(getStore().get()));
    if (!check.ok) {
      return { ok: false, reason: check.reason };
    }
    return { ok: true, url: buildMediaUrl(check.normalized) };
  });

  ipcMain.handle('desktop:open-path', async (_event, target) => {
    if (!target) return false;
    const error = await shell.openPath(String(target));
    return error ? { ok: false, error } : { ok: true };
  });

  ipcMain.on('desktop:set-page', (_event, pageId) => {
    const label = PAGE_TITLES[pageId];
    if (mainWindow && label) {
      mainWindow.setTitle(`${APP_NAME} — ${label}`);
    }
  });

  ipcMain.handle('desktop:app-info', () => ({
    name: APP_NAME,
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    userData: app.getPath('userData'),
    configFile: getStore().file,
    dev: Boolean(DEV_URL),
  }));

  // ---- 产线服务(T6):逻辑全在 pipeline-service.cjs,这里只做接线 ----
  // 进度要发给窗口(sender 在 handle 里才有),run 前记下当前 sender 供 onProgress 用
  let currentSender = null;
  const pipelineService = createPipelineService({
    pythonPath: resolvePythonPath({
      configPythonPath: getStore().get().pipeline?.pythonPath,
      repoRoot: REPO_ROOT,
    }),
    // 打包态:run_pipeline.py 在 <resources>/app-root/skills/muxi-pipeline(dev 态等于缺省推导,无行为变化)
    repoRoot: REPO_ROOT,
    getFfmpegPaths: () => {
      const status = detectFfmpeg(getStore().get());
      return { ffmpegPath: status.ffmpeg.path || '', ffprobePath: status.ffprobe.path || '' };
    },
    getDefaultDirs: () => getStore().get().paths || {},
    // 模板视频(T20):渲染层只存 config.template.video,主进程在这里注入 spec;
    // 渲染层显式给了 spec.templateVideo 时不覆盖(pipeline-service 内部处理)
    getTemplateVideo: () => getStore().get().template?.video || '',
    workRoot: path.join(app.getPath('userData'), 'pipeline'),
    onProgress: (payload) => sendProgress(currentSender, payload),
    // 产线结算落 config:剪辑页/理解页靠 lastWorkDir 找产物(media:// 白名单也读它)
    persistState: (state) => getStore().patch({ pipeline: state }),
  });

  // ---------------------------------------------------------------- 参数中心 / AI / 组合器
  const readJsonSafe = (file, fallback) => {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch {
      return fallback;
    }
  };

  const workDirOf = () =>
    getStore().get().pipeline?.lastWorkDir ||
    path.join(app.getPath('userData'), 'pipeline', 'current');

  const secretsFile = () => path.join(app.getPath('userData'), 'llm-secrets.json');

  const readLlmKey = () => String(readJsonSafe(secretsFile(), {}).apiKey || '');

  const maskedKey = (key) => {
    if (!key) return '';
    if (key.length <= 8) return `${key.slice(0, 2)}****`;
    return `${key.slice(0, 4)}****${key.slice(-4)}`;
  };

  const projectResponse = () => ({
    config: normalizeProjectConfig(getStore().get().project || {}),
    schema: PARAM_SCHEMA,
    groups: GROUPS,
    presets: PRESETS,
  });

  /** 把参数中心配置落成 workDir/project.json，供 Python 侧读取（Key 不写入） */
  const ensureProjectJson = (workDir) => {
    const cfg = normalizeProjectConfig(getStore().get().project || {});
    try {
      fs.mkdirSync(workDir, { recursive: true });
      fs.writeFileSync(path.join(workDir, 'project.json'), JSON.stringify(cfg, null, 2), 'utf-8');
    } catch (error) {
      console.warn('[project] 写 project.json 失败:', error && error.message);
    }
    return cfg;
  };

  const runPy = (scriptName, args) => new Promise((resolve) => {
    const cfg = getStore().get();
    const py = resolvePythonPath({
      configPythonPath: cfg.pipeline?.pythonPath,
      repoRoot: REPO_ROOT,
    });
    const script = path.join(REPO_ROOT, 'skills', 'muxi-pipeline', scriptName);
    const env = { ...process.env };
    const key = readLlmKey();
    if (key) env.MUXI_LLM_API_KEY = key;
    let out = '';
    let err = '';
    let settled = false;
    const finish = (code, message) => {
      if (settled) return;
      settled = true;
      resolve({ code, out, err: message ? `${err}\n${message}`.trim() : err });
    };
    let proc;
    try {
      proc = spawn(py, [script, ...args], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      finish(-1, String((error && error.message) || error));
      return;
    }
    proc.stdout.on('data', (chunk) => { out += String(chunk); });
    proc.stderr.on('data', (chunk) => { err += String(chunk); });
    proc.on('error', (error) => finish(-1, String((error && error.message) || error)));
    proc.on('close', (code) => finish(code, ''));
  });

  const readPoints = (workDir) => {
    const highlight = readJsonSafe(path.join(workDir, 'ai_highlight.json'), { points: [] });
    const narration = readJsonSafe(path.join(workDir, 'ai_narration.json'), { items: [] });
    const byId = new Map((narration.items || []).map((n) => [n.point_id, n]));
    return (Array.isArray(highlight.points) ? highlight.points : []).map((p) => {
      const n = byId.get(p.point_id);
      return n ? { ...p, assigned_narration: n.text || p.assigned_narration } : p;
    });
  };

  ipcMain.handle('desktop:project-config-get', () => projectResponse());

  ipcMain.handle('desktop:project-config-set', (_event, patch) => {
    const ignored = unknownKeys(patch || {});
    const clean = normalizeProjectConfig(patch, getStore().get().project || {});
    getStore().patch({ project: clean });
    ensureProjectJson(workDirOf());
    return { ...projectResponse(), ignored };
  });

  ipcMain.handle('desktop:project-preset', (_event, name) => {
    const clean = applyPresetConfig(name);
    getStore().patch({ project: clean });
    ensureProjectJson(workDirOf());
    return projectResponse();
  });

  ipcMain.handle('desktop:llm-key-masked', () => maskedKey(readLlmKey()));

  ipcMain.handle('desktop:llm-key-set', (_event, key) => {
    try {
      const value = String(key || '').trim();
      const dir = path.dirname(secretsFile());
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(secretsFile(), JSON.stringify({ apiKey: value }), { encoding: 'utf-8', mode: 0o600 });
      return { ok: true, masked: maskedKey(value) };
    } catch (error) {
      return { ok: false, masked: '', error: String((error && error.message) || error) };
    }
  });

  ipcMain.handle('desktop:sample-frames', async (_event, opts = {}) => {
    const work = workDirOf();
    const count = Math.max(1, Math.min(12, Number(opts?.count) || 6));
    const draft = readJsonSafe(path.join(work, 'spec_draft.json'), null);
    if (!draft || !Array.isArray(draft.rows) || !draft.rows.length) {
      return { ok: false, reason: '尚未生成切点表，请先在「理解」步骤运行产线。', frames: [] };
    }
    const cfg = getStore().get();
    const ff = cfg.ffmpeg?.ffmpegPath || 'ffmpeg';
    const material = draft.source_dir || cfg.paths?.materialRoot || '';
    const outDir = path.join(work, 'sample_frames');
    try { fs.mkdirSync(outDir, { recursive: true }); } catch { /* 忽略，下面逐条报错 */ }
    const frames = [];
    for (const row of draft.rows.slice(0, count)) {
      const n = row?.start?.file;
      const at = Math.max(0, Number(row?.start?.at_s || 0));
      if (!n || !material) { frames.push({ no: row?.idx, ok: false, reason: '切点缺少素材定位' }); continue; }
      const src = path.join(material, String(n) + '.mp4');
      if (!fs.existsSync(src)) {
        frames.push({ no: row.idx, ok: false, episode: Number(n), reason: `找不到素材 ${n}.mp4` });
        continue;
      }
      const out = path.join(outDir, `frame_${row.idx}.png`);
      const code = await new Promise((resolve) => {
        let p;
        try {
          p = spawn(ff, ['-ss', String(at), '-i', src, '-frames:v', '1',
                         '-vf', 'scale=480:-2', '-y', out],
                    { windowsHide: true, stdio: 'ignore' });
        } catch { resolve(-1); return; }
        p.on('error', () => resolve(-1));
        p.on('close', (c) => resolve(c));
      });
      if (code !== 0 || !fs.existsSync(out)) {
        frames.push({ no: row.idx, ok: false, episode: Number(n), reason: `抽帧失败 (exit ${code})` });
        continue;
      }
      frames.push({
        no: row.idx, ok: true, at, episode: Number(n),
        url: 'data:image/png;base64,' + fs.readFileSync(out).toString('base64'),
      });
    }
    return {
      ok: frames.some((f) => f.ok),
      reason: frames.some((f) => f.ok) ? '' : '没有成功抽出任何帧，请检查素材目录与 ffmpeg 路径。',
      frames,
    };
  });

  ipcMain.handle('desktop:llm-test', async (_event, payload = {}) => {
    const cfg = normalizeProjectConfig(getStore().get().project || {});
    const base = String(payload?.baseUrl || cfg.llmBaseUrl || '').trim().replace(/\/+$/, '');
    const model = String(payload?.modelId || cfg.llmModel || '').trim();
    if (!base) return { ok: false, message: '请先填写接口地址（Base URL）。', models: [] };
    const key = readLlmKey();
    const headers = key ? { Authorization: 'Bearer ' + key } : {};
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const resp = await fetch(base + '/models', { headers, signal: controller.signal });
      if (!resp.ok) {
        return { ok: false, message: `接口返回 HTTP ${resp.status}${key ? '' : '（未配置 API Key）'}`,
                 models: [] };
      }
      const data = await resp.json();
      const raw = (data && (data.data || data.models)) || [];
      const models = (Array.isArray(raw) ? raw : [])
        .map((m) => (typeof m === 'string' ? m : String(m?.id || m?.name || '')))
        .filter(Boolean).slice(0, 100);
      return {
        ok: true,
        models,
        message: model
          ? (models.includes(model)
              ? `连接正常，模型 ${model} 可用（共 ${models.length} 个）。`
              : `连接正常，共 ${models.length} 个模型；但当前填写的「${model}」不在列表中，请核对模型名。`)
          : `连接正常，共 ${models.length} 个模型。`,
      };
    } catch (error) {
      return { ok: false, message: `连接失败：${String((error && error.message) || error)}`, models: [] };
    } finally {
      clearTimeout(timer);
    }
  });

  ipcMain.handle('desktop:ai-analyze', async () => {
    const work = workDirOf();
    ensureProjectJson(work);
    const configPath = path.join(work, 'project.json');
    const subs = path.join(work, 'subs_abs.tsv');
    if (!fs.existsSync(subs)) {
      return {
        ok: false, used: false, cacheHit: false, points: [],
        reason: '尚未运行产线，缺少 subs_abs.tsv 台词表。请先完成「理解」步骤再分析。',
        warnings: [],
      };
    }
    const cfg = normalizeProjectConfig(getStore().get().project || {});
    if (!cfg.llmEnabled) {
      return {
        ok: true, used: false, cacheHit: false, points: readPoints(work),
        reason: '已在设置中关闭 AI 语义分析，使用现有标记点。', warnings: [],
      };
    }
    const result = await runPy('llm_hooks.py', ['--work', work, '--config', configPath]);
    if (result.code !== 0) {
      return {
        ok: false, used: false, cacheHit: false, points: readPoints(work),
        reason: `AI 分析未执行（exit ${result.code}）：${String(result.err || '').slice(0, 300)}`,
        warnings: [],
      };
    }
    const status = readJsonSafe(path.join(work, 'ai_status.json'), { used: false, reason: '未写出状态' });
    return {
      ok: true,
      used: Boolean(status.used),
      cacheHit: Boolean(status.cache_hit),
      reason: String(status.reason || (status.used ? '分析完成' : '未使用 LLM，已回退规则候选')),
      points: readPoints(work),
      warnings: Array.isArray(status.warnings) ? status.warnings : [],
    };
  });

  ipcMain.handle('desktop:ai-points-get', () => readPoints(workDirOf()));

  ipcMain.handle('desktop:ai-points-set', (_event, points) => {
    const work = workDirOf();
    if (!Array.isArray(points)) return false;
    try {
      fs.mkdirSync(work, { recursive: true });
      const cfg = normalizeProjectConfig(getStore().get().project || {});
      const existing = readJsonSafe(path.join(work, 'ai_highlight.json'), {});
      fs.writeFileSync(path.join(work, 'ai_highlight.json'), JSON.stringify({
        ...existing,
        provider_id: existing.provider_id || 'manual',
        prompt_hash: existing.prompt_hash || '',
        points,
      }, null, 2), 'utf-8');
      const narrations = points
        .filter((p) => p.assigned_narration)
        .map((p) => ({ point_id: p.point_id, text: p.assigned_narration }));
      fs.writeFileSync(path.join(work, 'ai_narration.json'), JSON.stringify({
        style_id: cfg.narrationStyle, items: narrations,
      }, null, 2), 'utf-8');
      return true;
    } catch (error) {
      console.warn('[ai-points] 保存失败:', error && error.message);
      return false;
    }
  });

  ipcMain.handle('desktop:combo-estimate', async () => {
    const work = workDirOf();
    ensureProjectJson(work);
    const configPath = path.join(work, 'project.json');
    const result = await runPy('combo_planner.py', [
      '--estimate', '--work', work, '--config', configPath,
    ]);
    const fallback = {
      total: 0, available: 0, headQuota: 0, tailQuota: 0,
      warnings: ['尚未生成可用组合：请先跑产线并完成 AI 高光识别。'], combos: [],
    };
    if (result.code !== 0) {
      return { ...fallback, warnings: [`组合预估未完成：${String(result.err || '').slice(0, 200)}`] };
    }
    const file = path.join(work, 'combo_estimate.json');
    const data = readJsonSafe(file, null);
    if (!data) return { ...fallback, warnings: ['组合器未写出预估结果。'] };
    return {
      total: Number(data.total) || 0,
      available: Number(data.available) || 0,
      headQuota: Number(data.head_quota) || 0,
      tailQuota: Number(data.tail_quota) || 0,
      warnings: Array.isArray(data.warnings) ? data.warnings : [],
      combos: Array.isArray(data.combos) ? data.combos : [],
    };
  });

  ipcMain.handle('desktop:pipeline-run', (event, spec) => {
    currentSender = event.sender;
    // 参数中心是唯一来源：同名参数以设置为准，表单只提供路径/剧名等工程字段
    const overrides = buildSpecOverrides(getStore().get().project || {});
    // Key 只在本进程内存注入 spawn env，不写 spec.json / project.json / 日志 / 快照
    const key = readLlmKey();
    if (key) process.env.MUXI_LLM_API_KEY = key;
    return pipelineService.run({ ...(spec || {}), ...overrides });
  });

  ipcMain.handle('desktop:pipeline-cancel', () => pipelineService.cancel());

  // 产线产物汇总(T9):读 config.pipeline.lastWorkDir 下的 plan/offsets/subs/spec/result
  ipcMain.handle('desktop:pipeline-artifacts', () => {
    const lastWorkDir = getStore().get().pipeline?.lastWorkDir;
    if (!lastWorkDir) {
      return { ok: false, error: '尚未运行产线' };
    }
    return collectArtifacts(lastWorkDir);
  });

  // 明文快照列表(S2):列 workDir/snapshot/ 下真实落盘的草稿快照与 plan.tsv,无产物 → {ok:false, reason}
  ipcMain.handle('desktop:pipeline-snapshots', () => collectSnapshots(workDirOf()));

  // 预检真算(T15):素材 7 项 + 编排 3 项全部从产线产物实算,无演示数据。
  // 数据收集在这里,纯算在 lib/preflight.cjs(computePreflight 缺数据折 warn/fail 不抛)。
  ipcMain.handle('desktop:pipeline-preflight', async () => {
    const config = getStore().get();
    const paths = config.paths || {};
    const lastWorkDir = config.pipeline?.lastWorkDir;
    const artifacts = lastWorkDir
      ? collectArtifacts(lastWorkDir)
      : { ok: false, error: '尚未运行产线' };

    // coverage.json(T11 落盘):缺文件/坏 JSON/非对象 → null,预检该项降级「数据缺失」
    let coverage = null;
    if (lastWorkDir) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(lastWorkDir, 'coverage.json'), 'utf-8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) coverage = parsed;
      } catch {
        coverage = null;
      }
    }

    const ffStatus = detectFfmpeg(config);

    // 模板视频(T20):config.template.video 选了模板且文件真实存在才传,
    // 预检才输出第 11 项 template-video(探 pix_fmt 判 alpha);没选/文件没了 → 不出现该项
    const configuredTemplate = config.template?.video;
    const templateVideo =
      typeof configuredTemplate === 'string' &&
      configuredTemplate.trim() !== '' &&
      fs.existsSync(configuredTemplate.trim())
        ? configuredTemplate.trim()
        : '';

    // 片尾探测:endingRoot 存在才探 1..12.mp4,断号即止(与产线 probe_tail_durations 同口径)
    const endingProbes = await probeEndings(paths.endingRoot || '', ffStatus.ffprobe.path || '');

    // 环境位:草稿目录可写(自定义 draftOutput 优先,否则剪映默认根)+ 磁盘余量(repoRoot 所在盘)
    const defaultDraftRoot = path.join(
      os.homedir(),
      'AppData',
      'Local',
      'JianyingPro',
      'User Data',
      'Projects',
      'com.lveditor.draft',
    );
    const draftTarget = paths.draftOutput || defaultDraftRoot;
    const draftCheck = checkDirectory(draftTarget, { writable: true });
    let disk = null;
    try {
      const stats = fs.statfsSync(REPO_ROOT);
      const freeGb = (Number(stats.bavail) * Number(stats.bsize)) / 1024 ** 3;
      if (Number.isFinite(freeGb) && freeGb >= 0) disk = { freeGb };
    } catch {
      disk = null; // statfs 不可用 → 预检该项「数据缺失」
    }

    return computePreflight({
      artifacts,
      coverage,
      endingProbes,
      envBits: {
        draftWritable: { ok: draftCheck.ok, error: draftCheck.error || '', dir: draftTarget },
        disk,
      },
      ffprobePath: ffStatus.ffprobe.path || '',
      templateVideo,
    });
  });

  ipcMain.handle('desktop:env-check', (_event, opts) =>
    envcheck.checkEnvironment({
      ...(opts && typeof opts === 'object' ? opts : {}),
      repoRoot: REPO_ROOT,
    }),
  );

  // 草稿检查(只读):root 缺省时自动探测剪映默认草稿根;lib 只 stat/readdir/read,不写盘
  ipcMain.handle('desktop:draft-inspect', (_event, root) =>
    inspectDraftsRoot(
      typeof root === 'string' && root.trim() !== '' ? root.trim() : defaultDraftsRoot() || '',
    ),
  );
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerMediaProtocol();
    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (store) store.flush();
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    // 关窗前 500ms 内的 resize/maximize 防抖可能还没到期，退出前强制落一次
    if (windowSaver) windowSaver.flushNow();
    if (store) store.flush();
  });
}
