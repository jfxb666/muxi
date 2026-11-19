'use strict';
const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, safeStorage, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { ConfigStore } = require('./lib/config.cjs');
const { createTaskQueue } = require('./lib/task-queue.cjs');
const { createWindowSaver } = require('./lib/window-state.cjs');
const { detectFfmpeg } = require('./lib/media.cjs');
const { createPipelineService, resolvePythonPath } = require('./lib/pipeline-service.cjs');
const { createJobStore, projectJob } = require('./lib/job.cjs');
const envcheck = require('./lib/envcheck.cjs');
const { registerConfigRoutes } = require('./lib/ipc/config-routes.cjs');
const { registerMediaRoutes } = require('./lib/ipc/media-routes.cjs');
const { registerSystemRoutes } = require('./lib/ipc/system-routes.cjs');
const { registerProjectRoutes } = require('./lib/ipc/project-routes.cjs');
const { registerPipelineRoutes } = require('./lib/ipc/pipeline-routes.cjs');
const { registerMediaProtocol } = require('./lib/ipc/media-protocol-handler.cjs');
const { registerTemplateRoutes, templateLibraryRoot } = require('./lib/ipc/template-routes.cjs');
const { registerDialogRoutes } = require('./lib/ipc/dialog-routes.cjs');
const { registerProjectLibraryRoutes } = require('./lib/ipc/project-library-routes.cjs');
const { registerPlatformPackRoutes } = require('./lib/ipc/platform-pack-routes.cjs');
const { registerPerfRoutes } = require('./lib/ipc/perf-routes.cjs');
const { registerDiagnosticsRoutes } = require('./lib/ipc/diagnostics-routes.cjs');
const { createUpdateService } = require('./lib/update-service.cjs');
const { ProjectRegistry } = require('./lib/project-registry.cjs');
const { SecretStore } = require('./lib/secret-store.cjs');
const { ProviderKeyStore, readProviders, activeIdOf } = require('./lib/llm-providers.cjs');
const { Logger } = require('./lib/logger.cjs');

const APP_NAME = '幕析';
// userData 按 Muxi 落盘:%APPDATA%/Muxi(2026-11-08 更名幕析,配置目录全新,不迁移旧数据)
app.setName('Muxi');
// 仓库根(skills/ 与 tools/)。T23 打包布局:skills/tools 落到 <resources>/app-root/,与仓库同构;dev 态向上两级
const REPO_ROOT = app.isPackaged ? path.join(process.resourcesPath, 'app-root') : path.resolve(__dirname, '../..');
// media:// 自定义协议(T10):必须在 app.ready 前注册 privileges
protocol.registerSchemesAsPrivileged([{ scheme: 'media', privileges: { stream: true, supportFetchAPI: true } }]);
// media:// 白名单根(materialRoot/endingRoot/lastWorkDir/draftOutput + 模板库根),协议与 media-url 共用
const collectMediaRoots = (config) => { const p = (config && config.paths) || {}; const pl = (config && config.pipeline) || {};
  return [p.materialRoot, p.endingRoot, pl.lastWorkDir, pl.draftOutput, templateLibraryRoot(REPO_ROOT), REPO_ROOT ? path.join(REPO_ROOT, 'tools', 'sample-project') : ''].map((r) => (typeof r === 'string' ? r.trim() : '')).filter(Boolean);
};
let mainWindow = null;
let store = null; // 惰性初始化,见 getStore()
let registry = null; // 工程注册表(惰性初始化)
let logger = null;
const secretStores = new Map(); // 密钥域缓存：llm / github 各自独立加密文件
let providerKeyStore = null; // 多供应商 Key 域(按 providerId 各自加密文件)
let windowSaver = null;
let currentSender = null; // 产线进度发往的 sender(pipeline-run 时记录)
let lastEnvReport = null; // 启动后台体检结果:窗口还没就绪时先存着,加载完再推
const getStore = () => (store || (store = new ConfigStore(app.getPath('userData'))));
const getRegistry = () => (registry || (registry = new ProjectRegistry({ dir: app.getPath('userData') })));
const getLogger = () => (logger || (logger = new Logger({ dir: app.getPath('userData') })));
const getSecretStore = (name = 'llm') => {
  if (!secretStores.has(name)) {
    secretStores.set(name, new SecretStore({ dir: app.getPath('userData'), safeStorage, name }));
  }
  return secretStores.get(name);
};
const getProviderKeyStore = () => (providerKeyStore
  || (providerKeyStore = new ProviderKeyStore({ dir: app.getPath('userData'), safeStorage })));
/** 当前工程工作目录；没有打开工程时回退旧全局 lastWorkDir，兼容历史配置。 */
const workDirOf = () => {
  const reg = getRegistry();
  const current = reg.current();
  if (current) return reg.workDir(current.id);
  return getStore().get().pipeline?.lastWorkDir || path.join(app.getPath('userData'), 'pipeline', 'current');
};

const createWindow = () => {
  const defaults = getStore().get().window || {};
  // 窗口底色跟主题走（评审 P5）：海洋主题开窗瞬间不再闪暖色
  const theme = getStore().get().state?.settings?.theme;
  const windowBackground = theme === 'deep-ocean' ? '#0e101b' : '#1c1917';
  mainWindow = new BrowserWindow({
    width: Number(defaults.width) || 1440, height: Number(defaults.height) || 900,
    minWidth: 1024, minHeight: 720, center: true, show: false,
    title: APP_NAME, backgroundColor: windowBackground, autoHideMenuBar: true,
    icon: path.resolve(__dirname, '../build/icon.ico'),
    webPreferences: { preload: path.resolve(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  Menu.setApplicationMenu(null); // 桌面应用不需要菜单栏
  // 窗口尺寸记忆(T22):纯逻辑在 lib/window-state.cjs,这里只做事件接线
  windowSaver = createWindowSaver({ patch: (p) => getStore().patch(p), getCurrent: () => getStore().get() });
  mainWindow.on('resize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const b = mainWindow.getBounds();
    windowSaver.onResize(b.width, b.height);
  });
  mainWindow.on('maximize', () => windowSaver.onMaximize());
  mainWindow.on('unmaximize', () => windowSaver.onUnmaximize());
  if (windowSaver.shouldRestoreMaximized(getStore().get())) mainWindow.maximize();
  mainWindow.once('ready-to-show', () => { if (mainWindow) mainWindow.show(); });
  mainWindow.webContents.on('did-finish-load', () => pushEnvReport());
  const DEV_URL = process.env.ELECTRON_START_URL || '';
  const rendererHtml = path.resolve(__dirname, '../prototype/dist/desktop.html');
  if (DEV_URL) {
    mainWindow.loadURL(DEV_URL);
    if (process.env.ELECTRON_OPEN_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else if (fs.existsSync(rendererHtml)) { mainWindow.loadFile(rendererHtml); }
  else {
    dialog.showErrorBox('缺少构建产物', `找不到 ${rendererHtml}\n请先执行 pnpm build:prototype，或使用 pnpm electron:dev 启动开发版。`);
  }
  // 外部链接交给系统浏览器，窗口自身不允许跳转到站外
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
};

/** 把最近一次体检结果推给窗口(没有就什么都不做) */
const pushEnvReport = () => {
  if (!lastEnvReport || !mainWindow || mainWindow.isDestroyed()) return;
  try { mainWindow.webContents.send('desktop:env-status', lastEnvReport); } catch { /* 窗口正在关,忽略 */ }
};

/** 启动后后台体检:首屏不等它,结果到了再推(envcheck 已是异步,不会卡 UI) */
const runStartupEnvCheck = () => {
  const config = getStore().get() || {};
  const paths = config.paths || {};
  const ffmpeg = config.ffmpeg || {};
  return envcheck.envProvider.get({
    ffmpegPath: ffmpeg.ffmpegPath || '',
    ffprobePath: ffmpeg.ffprobePath || '',
    pythonPath: (config.pipeline && config.pipeline.pythonPath) || '',
    materialDir: paths.materialRoot || '',
    endingDir: paths.endingRoot || '',
    draftDir: paths.draftOutput || '',
    repoRoot: REPO_ROOT,
  }).then((report) => { lastEnvReport = report; pushEnvReport(); return report; })
    .catch(() => null);
};

/** IPC 分发:五个域路由 + deps 显式注入,路由模块自身不引 electron */
const registerIpc = () => {
  // 每次生成都重新选址:设置里改了 Python 路径立刻生效,不用重启(audit-11)
  const currentPythonPath = () => resolvePythonPath({
    configPythonPath: getStore().get().pipeline?.pythonPath, repoRoot: REPO_ROOT,
  });
  // 批量任务队列(P8 单例):产线生成与素材分析共用;并发度读 config.queue
  const systemSpecs = () => {
    const os = require('node:os');
    const cpuCores = os.cpus().length;
    const totalMemGB = os.totalmem() / 2 ** 30;
    const suggested = Math.max(1, Math.min(4, Math.min(Math.floor(cpuCores / 2), Math.floor(totalMemGB / 6))));
    return { cpuCores, totalMemGB, suggested };
  };
  const taskQueue = createTaskQueue({
    getConcurrency: () => {
      const queue = getStore().get().queue || {};
      if (queue.concurrencyMode === 'manual') return Number(queue.manualConcurrency) || 1;
      return systemSpecs().suggested;
    },
  });
  // PRD I0-B:长任务一律落 Job(userData/jobs/job-<id>.json + index.json),界面按 Job 投影
  const jobsDir = path.join(app.getPath('userData'), 'jobs');
  const jobStore = createJobStore({
    dir: jobsDir,
    logger: getLogger(),
  });
  /** Job 取消:按 job.kind 找到该链路的取消句柄(句柄由各域路由返回,不按 kind 一刀切) */
  const cancelHandlers = {};
  const pipelineService = createPipelineService({
    jobs: jobStore,
    // PRD P0:整条产线的 stdout/stderr 落 userData/jobs/<job_id>.log,路径写进 Job.logPath
    logDir: jobsDir,
    getProjectId: () => getRegistry().current()?.id || '',
    pythonPath: currentPythonPath(),
    getPythonPath: currentPythonPath,
    repoRoot: REPO_ROOT,
    getFfmpegPaths: () => { const s = detectFfmpeg(getStore().get()); return { ffmpegPath: s.ffmpeg.path || '', ffprobePath: s.ffprobe.path || '' }; },
    getDefaultDirs: () => getStore().get().paths || {},
    getTemplateVideo: () => getStore().get().template?.video || '',
    workRoot: path.join(app.getPath('userData'), 'pipeline'),
    onProgress: (payload) => { if (currentSender && !currentSender.isDestroyed()) currentSender.send('desktop:progress', payload); },
    persistState: (state) => getStore().patch({ pipeline: state }),
    // W6.3 产线崩溃自愈:失败落崩溃档案(userData/diagnostics/crashes/),诊断包与恢复页消费
    crashDir: path.join(app.getPath('userData'), 'diagnostics'),
    draftNameOf: () => getRegistry().current()?.title || '',
  });
  // 域路由共享 deps;密钥文件在 userData 下,与配置同层,不进 git
  const shared = { ipcMain, getStore, repoRoot: REPO_ROOT, resolveWorkDir: workDirOf,
    secretsFile: () => path.join(app.getPath('userData'), 'llm-secrets.json'),
    readSecret: () => getSecretStore().read(),
    writeSecret: (value) => getSecretStore().write(value) };
  /** 产线 spawn 用的 Key：优先当前激活供应商的独立加密 Key，回落旧单 Key 域 */
  const readLlmKeyOf = () => {
    const project = getStore().get().project || {};
    const list = readProviders(project);
    if (list.length) {
      const activeId = activeIdOf(project);
      const active = list.find((item) => item.id === activeId) || list[0];
      const key = getProviderKeyStore().read(active.id);
      if (key) return key;
    }
    return shared.readSecret();
  };
  registerConfigRoutes({ ipcMain, getStore });
  registerDiagnosticsRoutes({ ipcMain, app, getStore, repoRoot: REPO_ROOT, logger: getLogger(), registry: getRegistry() });
  registerMediaRoutes({ ipcMain, dialog, shell, getMainWindow: () => mainWindow, getStore, collectMediaRoots,
    sendProgress: (sender, payload) => { if (sender && !sender.isDestroyed()) sender.send('desktop:progress', payload); } });
  registerSystemRoutes({ ipcMain, app, getMainWindow: () => mainWindow, getStore, shell, repoRoot: REPO_ROOT,
    appName: APP_NAME, devUrl: process.env.ELECTRON_START_URL || '' });
  const projectRoutes = registerProjectRoutes({ ...shared, resolvePythonPath, getRegistry: () => getRegistry(),
    readProviderKey: (id) => getProviderKeyStore().read(id),
    writeProviderKey: (id, key) => getProviderKeyStore().write(id, key),
    sendProgress: (payload) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('desktop:progress', payload); },
    jobs: jobStore, logDir: jobsDir });
  cancelHandlers['ai-analyze'] = projectRoutes && projectRoutes.cancelAiAnalyze;
  // W4.5 LLM 成本仪表盘:账本落 userData/llm-usage.json(与密钥/日志同层,不进工程目录)
  require('./lib/llm-meter.cjs').setUsageFilePath(path.join(app.getPath('userData'), 'llm-usage.json'));
  // W4.1 平台适配出包:规格校验 + 标题话题模板 + 出包目录落盘
  registerPlatformPackRoutes({
    ipcMain, registry: getRegistry(),
    probeVideo: (filePath) => {
      const status = detectFfmpeg(getStore().get());
      if (!status.ffprobe.found) return Promise.resolve({ ok: false, path: filePath, error: '未找到 ffprobe' });
      return require('./lib/media.cjs').probeVideo(filePath, status.ffprobe.path);
    },
  });
  const libraryRoutes = registerProjectLibraryRoutes({
    ipcMain, getStore, repoRoot: REPO_ROOT, registry: getRegistry(),
    resolvePythonPath,
    taskQueue,
    logger: getLogger(),
    jobs: jobStore,
    logDir: jobsDir,
    sendProgress: (payload) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('desktop:progress', payload); },
  });
  cancelHandlers.analysis = libraryRoutes && libraryRoutes.cancelAnalysis;
  cancelHandlers.pipeline = () => pipelineService.cancel();
  // W4.3 投放回流:平台 CSV 报表解析 + 落盘 + 驾驶舱读取
  registerPerfRoutes({ ipcMain, registry: getRegistry() });
  registerTemplateRoutes({ ipcMain, dialog, repoRoot: REPO_ROOT });
  // 原生确认/提示框:替代渲染进程不可用的 window.confirm/alert(调用即抛异常)
  registerDialogRoutes({ ipcMain, dialog, getMainWindow: () => mainWindow });
  // PRD I0-B:Job 只读投影 + 取消(界面不自己造进度,只照 Job 显示)
  ipcMain.handle('desktop:job-list', () => ({ ok: true, jobs: jobStore.list().map(projectJob), enabled: jobStore.enabled }));
  ipcMain.handle('desktop:job-get', (_event, id) => {
    const job = jobStore.get(String(id || ''));
    return job ? { ok: true, job: projectJob(job) } : { ok: false, error: '没有这个任务' };
  });
  ipcMain.handle('desktop:job-cancel', async (_event, id) => {
    const job = jobStore.get(String(id || ''));
    if (!job) return { ok: false, error: '没有这个任务' };
    const cancel = cancelHandlers[job.kind];
    if (typeof cancel !== 'function') return { ok: false, error: '该任务不能取消' };
    let fired = false;
    try { fired = Boolean(await cancel()); } catch { fired = false; }
    return { ok: true, id: job.id, fired };
  });
  // PRD P0:log_path 可一键打开
  // - job-log-tail:界面内直接看日志尾(不弹外部应用,失败现场更好读)
  // - job-log-open:用系统默认程序打开日志文件(记事本/编辑器)
  // 只认 Job 仓库里登记过的路径,渲染层给的任意路径一律不认(不开放任意文件读取)
  ipcMain.handle('desktop:job-log-tail', (_event, payload = {}) => {
    const job = jobStore.get(String(payload.id || ''));
    if (!job) return { ok: false, error: '没有这个任务' };
    const tail = jobStore.tail(job, Number(payload.lines) || 400);
    return { ...tail, id: job.id };
  });
  ipcMain.handle('desktop:job-log-open', async (_event, id) => {
    const job = jobStore.get(String(id || ''));
    if (!job || !job.logPath) return { ok: false, error: '没有日志路径' };
    if (!fs.existsSync(job.logPath)) return { ok: false, error: '日志文件还不存在(任务还没真正开跑)' };
    const error = await shell.openPath(job.logPath);
    return error ? { ok: false, error } : { ok: true, path: job.logPath };
  });
  registerPipelineRoutes({ ...shared, pipelineService, taskQueue,
    readLlmKey: readLlmKeyOf,
    setCurrentSender: (sender) => { currentSender = sender; } });
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
  app.whenReady().then(() => {
    getLogger().installProcessHandlers();
    // 上次退出时还挂着的 Job 统一改判「上次退出时中断」,不猜它跑没跑完(PRD §8.1)
    try { require('./lib/job.cjs').createJobStore({ dir: path.join(app.getPath('userData'), 'jobs') }).recover(); } catch { /* 恢复失败不挡启动 */ }
    getLogger().info('app ready', { version: app.getVersion(), packaged: app.isPackaged, encryption: getSecretStore().encryptionAvailable() });
    registerMediaProtocol({ protocol, net, getConfig: () => getStore().get(), collectMediaRoots });
    registerIpc();
    const updateService = createUpdateService({
      app, logger: getLogger(), ipcMain,
      getMainWindow: () => mainWindow,
      getStore,
      getGithubToken: () => getSecretStore('github').read(),
      setGithubToken: (value) => getSecretStore('github').write(value),
    });
    createWindow();
    void updateService.checkOnStartup();
    runStartupEnvCheck(); // 不 await:首屏先出,体检结果异步推
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => {
    if (store) store.flush();
    if (logger) logger.close();
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('before-quit', () => {
    // 关窗前 500ms 内的 resize/maximize 防抖可能还没到期,退出前强制落一次
    if (windowSaver) windowSaver.flushNow();
    if (store) store.flush();
  });
}
