'use strict';

/**
 * 自动更新（PRD 12.3 可选接入）：electron-updater 不在包内时静默降级。
 * 检查失败只记日志，不阻断启动；开发态默认不检查，避免本地反复报错。
 * 手动检查/下载通过 IPC 暴露，便于设置页后续接入而不改主进程。
 */
const createUpdateService = ({ app, logger, ipcMain, updater = null }) => {
  let available = Boolean(updater);
  let lastStatus = { state: 'idle', message: '' };

  if (!available) {
    try {
      // 可选依赖：未安装或打包未带时不影响主流程
      // eslint-disable-next-line global-require
      const electronUpdater = require('electron-updater');
      updater = electronUpdater.autoUpdater;
      available = Boolean(updater);
    } catch {
      available = false;
    }
  }

  const report = (state, message) => {
    lastStatus = { state, message, at: Date.now() };
    logger?.info?.('update status', lastStatus);
    return lastStatus;
  };

  if (available) {
    updater.autoDownload = false;
    updater.on('error', (error) => report('error', String(error?.message || error)));
    updater.on('update-available', (info) => report('available', `发现新版本 ${info?.version || ''}`));
    updater.on('update-not-available', () => report('latest', '已是最新版本'));
    updater.on('download-progress', (progress) => report('downloading', `${Math.round(Number(progress?.percent) || 0)}%`));
    updater.on('update-downloaded', () => report('downloaded', '更新已下载，重启后安装'));
  }

  ipcMain.handle('desktop:update-check', async () => {
    if (!available) return { ok: false, reason: '未安装 electron-updater（可选能力）' };
    if (!app.isPackaged) return { ok: false, reason: '开发态不检查更新' };
    try {
      const result = await updater.checkForUpdates();
      return { ok: true, version: result?.updateInfo?.version || null, status: lastStatus };
    } catch (error) {
      return { ok: false, reason: String(error?.message || error), status: lastStatus };
    }
  });

  ipcMain.handle('desktop:update-download', async () => {
    if (!available) return { ok: false, reason: '未安装 electron-updater（可选能力）' };
    try {
      await updater.downloadUpdate();
      return { ok: true, status: lastStatus };
    } catch (error) {
      return { ok: false, reason: String(error?.message || error), status: lastStatus };
    }
  });

  ipcMain.handle('desktop:update-install', async () => {
    if (!available) return { ok: false, reason: '未安装 electron-updater（可选能力）' };
    try {
      updater.quitAndInstall(false, true);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: String(error?.message || error) };
    }
  });

  return {
    available: () => available,
    status: () => lastStatus,
    /** 启动后台检查：环境变量显式开启才跑，失败不抛出 */
    checkOnStartup: async () => {
      if (!available || !app.isPackaged || process.env.MUXI_AUTO_UPDATE !== '1') return null;
      try {
        await updater.checkForUpdates();
        return lastStatus;
      } catch (error) {
        logger?.warn?.('update check failed', { error: String(error?.message || error) });
        return report('error', String(error?.message || error));
      }
    },
  };
};

module.exports = { createUpdateService };
