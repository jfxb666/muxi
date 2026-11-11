'use strict';

// 配置/持久态域路由:config-sync(同步回执)、config-get/set、state-load/save。
// deps 显式注入,不引 electron 副作用,便于测试。

/**
 * @param {{
 *   ipcMain: Pick<import('electron').IpcMain, 'handle' | 'on'>,
 *   getStore: () => { get: () => any, patch: (p: any) => any, getState: (k: string) => any, setState: (k: string, v: any) => void },
 * }} deps
 */
const registerConfigRoutes = ({ ipcMain, getStore }) => {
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
};

module.exports = { registerConfigRoutes };
