'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  detectFfmpeg,
  probeVideo,
  listEpisodes,
  checkDirectory,
} = require('../media.cjs');
const {
  buildMediaUrl,
  isAllowedMediaPath,
} = require('../media-protocol.cjs');
const { applyProbeRoot, resolveProbeTarget } = require('../media-root.cjs');

// 媒体域路由:目录/文件选择、剧集列举、ffmpeg 配置、探针、media-url 白名单、打开路径。
// deps 显式注入,不引 electron 副作用;白名单校验与进度上报原样保留。

/**
 * @param {{
 *   ipcMain: Pick<import('electron').IpcMain, 'handle'>,
 *   dialog: Pick<import('electron').Dialog, 'showOpenDialog'>,
 *   shell: Pick<import('electron').Shell, 'openPath'>,
 *   getMainWindow: () => import('electron').BrowserWindow | null,
 *   getStore: () => { get: () => any, patch: (p: any) => any },
 *   sendProgress: (sender: any, payload: any) => void,
 *   collectMediaRoots: (config: any) => string[],
 * }} deps
 */
const registerMediaRoutes = ({
  ipcMain, dialog, shell, getMainWindow, getStore, sendProgress, collectMediaRoots,
}) => {
  ipcMain.handle('desktop:pick-directory', async (_event, options = {}) => {
    const multi = options.multiSelections === true;
    const result = await dialog.showOpenDialog(getMainWindow(), {
      title: options.title || '选择文件夹',
      defaultPath: options.defaultPath || undefined,
      // multiSelections(P7 批量导入):一次选多个素材目录,逐个建工程
      properties: multi
        ? ['openDirectory', 'createDirectory', 'multiSelections']
        : ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, path: '', paths: [] };
    }
    return {
      canceled: false,
      path: result.filePaths[0],
      paths: multi ? result.filePaths : [result.filePaths[0]],
    };
  });

  ipcMain.handle('desktop:pick-file', async (_event, options = {}) => {
    const result = await dialog.showOpenDialog(getMainWindow(), {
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

  ipcMain.handle('desktop:list-episodes', (_event, payload) => {
    const { dir, adopt } = resolveProbeTarget(payload);
    const result = listEpisodes(dir);
    // adopt === false(设置抽屉重绑探测):只列举,不改写 materialRoot,避免把当前
    // 工程的片源目录挤出 media:// 白名单;缺省/true 维持现状(legacy 导入页零变化)。
    if (result.ok && adopt !== false) {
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

  ipcMain.handle('desktop:probe-directory', async (event, payload) => {
    const { dir, adopt } = resolveProbeTarget(payload);
    const status = detectFfmpeg(getStore().get());
    const listed = listEpisodes(dir);
    if (!listed.ok) return { ...listed, probes: [] };
    if (!status.ffprobe.found) {
      return { ...listed, probes: [], error: '未找到 ffprobe：请先安装 ffmpeg，或在设置里手动指定路径' };
    }

    // 成功路径才登记素材根:media:// 白名单四个根默认全空,不回写的话
    // desktop:media-url 一律 empty-roots,导入页拿不到可播放的片源。
    // 只认主进程 listEpisodes 返回的真实 dir,绝不从渲染层入参放宽白名单。
    // adopt === false(设置抽屉重绑探测):跳过回写,不动当前工程白名单。
    if (adopt !== false) {
      const rootPatch = applyProbeRoot(getStore().get(), listed);
      if (rootPatch) getStore().patch(rootPatch);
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
};

module.exports = { registerMediaRoutes };
