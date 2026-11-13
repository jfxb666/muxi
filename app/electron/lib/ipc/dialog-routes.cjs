'use strict';

// 对话框域路由:把 window.confirm / window.alert 换成原生模态框。
// Electron 渲染进程不支持(调用即抛异常) window.confirm/alert,渲染层统一走这两个 IPC;
// deps 显式注入,不引 electron 副作用,与其它 *-routes.cjs 同构。

/**
 * @param {{
 *   ipcMain: Pick<import('electron').IpcMain, 'handle'>,
 *   dialog: Pick<import('electron').Dialog, 'showMessageBox'>,
 *   getMainWindow: () => import('electron').BrowserWindow | null,
 * }} deps
 */
const registerDialogRoutes = ({ ipcMain, dialog, getMainWindow }) => {
  // 确认框:确定/取消 双按钮,返回 boolean;窗口不在时按取消处理,不抛
  ipcMain.handle('desktop:dialog-confirm', async (_event, payload = {}) => {
    const message = typeof payload.message === 'string' ? payload.message : '';
    const title = typeof payload.title === 'string' && payload.title ? payload.title : '幕析';
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return false;
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      title,
      message,
      buttons: ['确定', '取消'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    return response === 0;
  });

  // 提示框:单"确定"按钮,返回 true(仅用于调用方 await 完成时机)
  ipcMain.handle('desktop:dialog-alert', async (_event, payload = {}) => {
    const message = typeof payload.message === 'string' ? payload.message : '';
    const title = typeof payload.title === 'string' && payload.title ? payload.title : '幕析';
    const detail = typeof payload.detail === 'string' ? payload.detail : undefined;
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return false;
    await dialog.showMessageBox(win, {
      type: 'info',
      title,
      message,
      detail,
      buttons: ['确定'],
      defaultId: 0,
      noLink: true,
    });
    return true;
  });
};

module.exports = { registerDialogRoutes };
