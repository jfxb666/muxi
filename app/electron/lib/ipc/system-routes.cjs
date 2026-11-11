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
};

module.exports = { registerSystemRoutes, PAGE_TITLES };
