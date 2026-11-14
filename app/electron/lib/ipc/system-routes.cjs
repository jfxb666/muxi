'use strict';

// 系统域路由:set-page(窗口标题)、app-info(版本/路径元信息)。

// 渲染层页面 id → 窗口标题后缀
const PAGE_TITLES = {
  start: '开始',
  import: '导入',
  understand: '理解',
  cut: '剪辑',
  library: '片尾库',
  settings: '设置',
};

/**
 * @param {{
 *   ipcMain: Pick<import('electron').IpcMain, 'handle' | 'on'>,
 *   app: Pick<import('electron').App, 'getVersion' | 'getPath'>,
 *   getMainWindow: () => import('electron').BrowserWindow | null,
 *   getStore: () => { get: () => any, file?: string },
 *   pageTitles: Record<string, string>,
 *   appName: string,
 *   devUrl: string,
 * }} deps
 */
const registerSystemRoutes = ({
  ipcMain, app, getMainWindow, getStore, appName, devUrl, shell, repoRoot,
}) => {
  // 示例项目(首启向导「先看一遍完整流程」用):随包落在 app-root/tools/sample-project
  const sampleDir = repoRoot ? require('node:path').join(repoRoot, 'tools', 'sample-project') : '';
  ipcMain.on('desktop:set-page', (_event, pageId) => {
    const label = PAGE_TITLES[pageId];
    const win = getMainWindow();
    if (win && label) {
      win.setTitle(`${appName} — ${label}`);
    }
  });

  ipcMain.handle('desktop:app-info', () => ({
    name: appName,
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    userData: app.getPath('userData'),
    configFile: getStore().file,
    dev: Boolean(devUrl),
    sampleDir,
    sampleReady: Boolean(sampleDir) && require('node:fs').existsSync(sampleDir),
  }));

  // 只放行 http(s):指引里的「去剪映官网」这类外链,不给任意协议
  ipcMain.handle('desktop:open-url', (_event, rawUrl) => {
    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!/^https?:\/\//i.test(url)) {
      return { ok: false, error: '只支持 http/https 链接' };
    }
    if (!shell || typeof shell.openExternal !== 'function') {
      return { ok: false, error: '当前环境打不开浏览器' };
    }
    return shell.openExternal(url).then(
      () => ({ ok: true }),
      (error) => ({ ok: false, error: String((error && error.message) || error) }),
    );
  });

  // 本机硬件规格(评审 P9:落 system-routes,这里已注入 app/os 依赖):
  // 每条产线约 4-6GB(ffmpeg 转码 + OCR 分片 + Python),自动建议 = 核数÷2 与 内存÷6GB 取小,封顶 4。
  ipcMain.handle('desktop:system-specs', () => {
    const os = require('node:os');
    const cpuCores = os.cpus().length;
    const totalMemGB = os.totalmem() / 2 ** 30;
    const freeMemGB = os.freemem() / 2 ** 30;
    const byCores = Math.floor(cpuCores / 2);
    const byMem = Math.floor(totalMemGB / 6);
    const suggested = Math.max(1, Math.min(4, Math.min(byCores, byMem)));
    return {
      cpuCores,
      totalMemGB: Math.round(totalMemGB * 10) / 10,
      freeMemGB: Math.round(freeMemGB * 10) / 10,
      suggested,
    };
  });
};

module.exports = { registerSystemRoutes, PAGE_TITLES };
