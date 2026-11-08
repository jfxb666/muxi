'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * 渲染进程唯一的主进程入口：window.desktop。
 * 用 sendSync 只取一次初始配置（小 JSON、启动期同步换取首帧可用的本地路径）。
 */
let initialConfig = null;
try {
  initialConfig = ipcRenderer.sendSync('desktop:config-sync');
} catch {
  initialConfig = null;
}

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  initialConfig,

  getConfig: () => ipcRenderer.invoke('desktop:config-get'),
  setConfig: (patch) => ipcRenderer.invoke('desktop:config-set', patch),

  loadState: (key) => ipcRenderer.invoke('desktop:state-load', key),
  saveState: (key, value) => ipcRenderer.invoke('desktop:state-save', key, value),

  pickDirectory: (options) => ipcRenderer.invoke('desktop:pick-directory', options),
  pickFile: (options) => ipcRenderer.invoke('desktop:pick-file', options),

  listEpisodes: (dir) => ipcRenderer.invoke('desktop:list-episodes', dir),
  checkDirectory: (dir, options) => ipcRenderer.invoke('desktop:check-directory', dir, options),

  ffmpegStatus: () => ipcRenderer.invoke('desktop:ffmpeg-status'),
  setFfmpegPath: (exePath) => ipcRenderer.invoke('desktop:ffmpeg-set-path', exePath),
  probeMedia: (filePath) => ipcRenderer.invoke('desktop:probe-media', filePath),
  probeDirectory: (dir) => ipcRenderer.invoke('desktop:probe-directory', dir),

  pipelineRun: (spec) => ipcRenderer.invoke('desktop:pipeline-run', spec),
  pipelineCancel: () => ipcRenderer.invoke('desktop:pipeline-cancel'),
  /** 上次产线 workDir 的产物汇总(plan/offsets/subs/spec_draft/result);没跑过 → {ok:false} */
  pipelineArtifacts: () => ipcRenderer.invoke('desktop:pipeline-artifacts'),
  /** 预检真算(T15):素材 7 项 + 编排 3 项,从产线产物实算,返回 {items, summary} */
  pipelinePreflight: () => ipcRenderer.invoke('desktop:pipeline-preflight'),
  envCheck: (opts) => ipcRenderer.invoke('desktop:env-check', opts),
  /** 草稿检查(只读):不传 root 时主进程自动探测剪映默认草稿根;返回 {ok, root, drafts, summary, warnings} */
  draftInspect: (root) => ipcRenderer.invoke('desktop:draft-inspect', root),

  /** 绝对路径 → media:/// 播放 URL(主进程过白名单;拒绝时 {ok:false, reason}) */
  mediaUrl: (filePath) => ipcRenderer.invoke('desktop:media-url', filePath),

  openPath: (target) => ipcRenderer.invoke('desktop:open-path', target),

  setPage: (pageId) => ipcRenderer.send('desktop:set-page', pageId),

  appInfo: () => ipcRenderer.invoke('desktop:app-info'),

  onProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:progress', handler);
    return () => ipcRenderer.removeListener('desktop:progress', handler);
  },
});
