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
  ipcMain, app, getMainWindow, getStore, appName, devUrl,
}) => {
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
  }));
};

module.exports = { registerSystemRoutes, PAGE_TITLES };
