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
const { inspectDraftsRoot, defaultDraftsRoot } = require('./lib/draft-inspect.cjs');
const { computePreflight, probeEndings } = require('./lib/preflight.cjs');
const envcheck = require('./lib/envcheck.cjs');
const {
  buildMediaUrl,
  decodeMediaUrl,
  guessContentTypeFromPath,
  isAllowedMediaPath,
} = require('./lib/media-protocol.cjs');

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

  ipcMain.handle('desktop:pipeline-run', (event, spec) => {
    currentSender = event.sender;
    return pipelineService.run(spec);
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
