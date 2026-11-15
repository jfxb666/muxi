'use strict';

/**
 * 自动更新（PRD 12.3）：基于 GitHub Releases 的轻量更新器（自研，不依赖 electron-updater）。
 * - 检查：GET /repos/jfxb666/muxi/releases/latest（private 仓库需要 GitHub Token，存 SecretStore）
 * - 下载：releases/assets/{id} + Accept: application/octet-stream（302 → 签名直链）流式落盘 userData/updates/
 * - 安装：NSIS 静默安装(/S)后退出应用
 * - 进度/状态统一经 desktop:update-status 推给渲染层；设置页「软件更新」面板消费。
 * - 开发态不检查；启动检查默认开启，可在设置里关闭（config.autoUpdate.enabled）。
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { summarizeNotes } = require('./update-release-notes.cjs');

const REPO = 'jfxb666/muxi';
const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;

/** 语义化版本比较：返回 >0 / 0 / <0；容忍 v 前缀与缺段 */
const compareVersions = (a, b) => {
  const pa = String(a || '').trim().replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').trim().replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
};

/**
 * GET 一个 URL，跟随重定向；重定向后丢弃 Authorization（GitHub 签名直链拒绝多余头）。
 * resolve(HttpIncomingMessage)，由调用方按 Accept 消费（JSON 流 / 二进制流）。
 */
const githubGet = (url, token, accept, depth = 0) => new Promise((resolve, reject) => {
  if (depth > 5) { reject(new Error('重定向次数过多')); return; }
  const headers = {
    'User-Agent': 'muxi-updater',
    Accept: accept || 'application/vnd.github+json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const req = https.request(url, { method: 'GET', headers }, (res) => {
    const code = Number(res.statusCode) || 0;
    if (code >= 300 && code < 400 && res.headers.location) {
      res.resume();
      githubGet(res.headers.location, '', accept, depth + 1).then(resolve, reject);
      return;
    }
    resolve(res);
  });
  req.on('error', reject);
  req.setTimeout(30000, () => req.destroy(new Error('请求超时')));
  req.end();
});

const readBody = (res) => new Promise((resolve, reject) => {
  let data = '';
  res.setEncoding('utf-8');
  res.on('data', (c) => { data += c; });
  res.on('end', () => resolve(data));
  res.on('error', reject);
});

/** 流式下载到 destFile；onProgress({received,total,percent}) 按块回调 */
const downloadToFile = (res, destFile, onProgress) => new Promise((resolve, reject) => {
  const total = Number(res.headers['content-length']) || 0;
  fs.promises.mkdir(path.dirname(destFile), { recursive: true })
    .then(() => {
      const out = fs.createWriteStream(destFile);
      let received = 0;
      res.on('data', (chunk) => {
        received += chunk.length;
        try { onProgress?.({ received, total, percent: total ? Math.min(100, Math.round((received / total) * 100)) : 0 }); } catch { /* 进度回调失败不影响下载 */ }
      });
      res.on('error', reject);
      out.on('error', reject);
      out.on('finish', () => resolve(destFile));
      res.pipe(out);
    })
    .catch(reject);
});

const createUpdateService = ({ app, logger, ipcMain, getMainWindow, getGithubToken, setGithubToken, getStore, fetchLatestImpl }) => {
  let status = { state: 'idle', message: '尚未检查更新' };
  let releaseInfo = null; // { version, tagName, name, notes, htmlUrl, asset:{id,name,size,url} }
  let downloadedFile = null;
  let busy = ''; // '' | 'checking' | 'downloading'

  const currentVersion = () => app.getVersion();

  const publicState = () => ({
    ...status,
    busy,
    currentVersion: currentVersion(),
    latestVersion: releaseInfo?.version || null,
    releaseUrl: releaseInfo?.htmlUrl || null,
    downloadedFile,
    /** W6.5 版本公告:release notes 摘要(title + 最多 8 行 + hasMore) */
    releaseNotes: releaseInfo ? summarizeNotes(releaseInfo.notes) : null,
  });

  const setStatus = (patch) => {
    status = { ...status, ...patch };
    logger?.info?.('update status', status);
    try {
      const win = getMainWindow?.();
      if (win && !win.isDestroyed()) win.webContents.send('desktop:update-status', publicState());
    } catch { /* 窗口正在关,忽略 */ }
    return status;
  };

  /** 拉 latest release 元数据；找不到安装包/权限不足都抛可读错误（fetchLatestImpl 供测试注入） */
  const defaultFetchLatest = async () => {
    const token = String(getGithubToken?.() || '').trim();
    const res = await githubGet(API_LATEST, token);
    const code = Number(res.statusCode) || 0;
    if (code === 404) { res.resume(); throw new Error('仓库还没有任何 release'); }
    if (code === 401 || code === 403) { res.resume(); throw new Error('GitHub Token 缺失、无效或无权限（private 仓库检查更新需要 Token）'); }
    if (code !== 200) { res.resume(); throw new Error(`检查更新失败（HTTP ${code}）`); }
    const body = JSON.parse(await readBody(res));
    const assets = Array.isArray(body.assets) ? body.assets : [];
    const asset = assets.find((a) => /^muxi-Setup-[\w.-]+\.exe$/i.test(String(a.name || ''))) || assets.find((a) => /\.exe$/i.test(String(a.name || ''))) || null;
    if (!asset) throw new Error('最新 release 里没有 Windows 安装包');
    return {
      version: String(body.tag_name || '').replace(/^v/i, ''),
      tagName: String(body.tag_name || ''),
      name: String(body.name || ''),
      notes: String(body.body || ''),
      htmlUrl: String(body.html_url || ''),
      asset: { id: asset.id, name: String(asset.name), size: Number(asset.size) || 0, url: String(asset.url) },
    };
  };

  const fetchLatest = fetchLatestImpl || defaultFetchLatest;

  const checkNow = async ({ silent = false } = {}) => {
    if (busy) return publicState();
    busy = 'checking';
    if (!silent) setStatus({ state: 'checking', message: '正在检查更新…' });
    try {
      const info = await fetchLatest();
      releaseInfo = info;
      downloadedFile = null;
      const hasUpdate = compareVersions(info.version, currentVersion()) > 0;
      busy = '';
      if (hasUpdate) {
        setStatus({ state: 'available', message: `发现新版本 v${info.version}（当前 v${currentVersion()}）` });
      } else {
        setStatus({ state: 'latest', message: `已是最新版本（v${currentVersion()}）` });
      }
      return publicState();
    } catch (error) {
      busy = '';
      const message = String(error?.message || error);
      setStatus({ state: 'error', message });
      if (!silent) logger?.warn?.('update check failed', { error: message });
      return publicState();
    }
  };

  const downloadNow = async () => {
    if (busy) return { ok: false, reason: busy === 'downloading' ? '正在下载中' : '正在检查中', status: publicState() };
    if (!releaseInfo) {
      // 没检查过就点下载：先补一次检查
      const state = await checkNow();
      if (!releaseInfo) return { ok: false, reason: state.message || '请先检查更新', status: state };
    }
    if (compareVersions(releaseInfo.version, currentVersion()) <= 0) {
      return { ok: false, reason: '当前已是最新版本，无需下载', status: publicState() };
    }
    busy = 'downloading';
    setStatus({ state: 'downloading', message: `开始下载 v${releaseInfo.version}…`, percent: 0 });
    const token = String(getGithubToken?.() || '').trim();
    const destFile = path.join(app.getPath('userData'), 'updates', `muxi-Setup-${releaseInfo.version}.exe`);
    try {
      const res = await githubGet(releaseInfo.asset.url, token, 'application/octet-stream');
      const code = Number(res.statusCode) || 0;
      if (code !== 200) {
        res.resume();
        throw new Error(code === 401 || code === 403 ? '下载被拒绝：GitHub Token 缺失或无权限（private 仓库下载需要 Token）' : `下载失败（HTTP ${code}）`);
      }
      await downloadToFile(res, destFile, ({ percent }) => {
        setStatus({ state: 'downloading', message: `正在下载 v${releaseInfo.version}…`, percent });
      });
      downloadedFile = destFile;
      busy = '';
      setStatus({ state: 'downloaded', message: `v${releaseInfo.version} 已下载完成，可安装`, percent: 100 });
      return { ok: true, file: destFile, status: publicState() };
    } catch (error) {
      busy = '';
      const message = String(error?.message || error);
      setStatus({ state: 'error', message });
      logger?.warn?.('update download failed', { error: message });
      return { ok: false, reason: message, status: publicState() };
    }
  };

  const installNow = async () => {
    if (!downloadedFile || !fs.existsSync(downloadedFile)) {
      return { ok: false, reason: '还没有已下载完成的安装包' };
    }
    try {
      const child = spawn(downloadedFile, ['/S'], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', (error) => logger?.warn?.('installer spawn failed', { error: String(error) }));
      child.unref();
      setTimeout(() => app.quit(), 500);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: String(error?.message || error) };
    }
  };

  ipcMain.handle('desktop:update-check', async () => ({ ok: true, state: await checkNow() }));
  ipcMain.handle('desktop:update-download', async () => downloadNow());
  ipcMain.handle('desktop:update-install', async () => installNow());
  ipcMain.handle('desktop:update-state', async () => publicState());
  ipcMain.handle('desktop:update-config-get', async () => ({
    autoCheck: getStore().get().autoUpdate?.enabled !== false,
  }));
  ipcMain.handle('desktop:update-config-set', async (_event, patch) => {
    const enabled = Boolean(patch && patch.autoCheck);
    getStore().patch({ autoUpdate: { enabled } });
    return { ok: true, autoCheck: enabled };
  });
  ipcMain.handle('desktop:github-token-masked', async () => {
    const token = String(getGithubToken?.() || '').trim();
    if (!token) return { masked: '' };
    return { masked: token.length > 12 ? `${token.slice(0, 6)}••••••${token.slice(-4)}` : '••••••' };
  });
  ipcMain.handle('desktop:github-token-set', async (_event, token) => {
    const value = String(token || '').trim();
    if (!value) return { ok: false, error: 'Token 不能为空' };
    setGithubToken?.(value);
    return { ok: true };
  });

  return {
    available: () => true,
    status: () => publicState(),
    /** 启动后台检查：打包态 + 自动检查开启时，延迟 8 秒静默检查一次（失败不打扰）。
     * W6.5:发现新版时 desktop:update-status 推送携带 releaseNotes 摘要,设置弹窗更新 tab 即开即读。 */
    checkOnStartup: async () => {
      if (!app.isPackaged) return null;
      if (getStore().get().autoUpdate?.enabled === false) return null;
      setTimeout(() => { void checkNow({ silent: true }); }, 8000);
      return null;
    },
  };
};

module.exports = { createUpdateService, compareVersions };

