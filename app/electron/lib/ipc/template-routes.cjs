'use strict';

// 模板库路由:T4 片头/片尾模板卡的后端。
// 库目录 <repoRoot>/tools/template-library/{head,tail}/,文件名即展示名;
// import 用 dialog 选视频后复制入库,delete 直接删文件。

const fs = require('node:fs');
const path = require('node:path');

const VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.avi', '.webm']);

const ensureDir = (dir) => { fs.mkdirSync(dir, { recursive: true }); };

const listDir = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && VIDEO_EXT.has(path.extname(e.name).toLowerCase()))
      .map((e) => ({ name: e.name, path: path.join(dir, e.name) }));
  } catch { return []; }
};

/**
 * @param {{
 *   ipcMain: Pick<import('electron').IpcMain, 'handle' | 'on'>,
 *   dialog?: Pick<import('electron').Dialog, 'showOpenDialog'>,
 *   repoRoot: string,
 * }} deps
 */
const registerTemplateRoutes = ({ ipcMain, dialog, repoRoot }) => {
  const libraryRoot = () => path.join(repoRoot, 'tools', 'template-library');

  // 模板清单:head/tail 两个桶,文件缺失视为空库
  ipcMain.handle('desktop:template-list', () => {
    const root = libraryRoot();
    const head = listDir(path.join(root, 'head'));
    const tail = listDir(path.join(root, 'tail'));
    return { ok: true, head, tail };
  });

  // 导入:弹单选文件框,复制进对应桶;重名自动加序号
  ipcMain.handle('desktop:template-import', async (_event, kind) => {
    if (kind !== 'head' && kind !== 'tail') return { ok: false, error: '模板类型不对' };
    if (!dialog || typeof dialog.showOpenDialog !== 'function') {
      return { ok: false, error: '当前环境选不了文件' };
    }
    const picked = await dialog.showOpenDialog({
      title: kind === 'head' ? '选择片头模板视频' : '选择片尾模板视频',
      properties: ['openFile'],
      filters: [{ name: '视频', extensions: [...VIDEO_EXT].map((e) => e.slice(1)) }],
    });
    if (picked.canceled || !picked.filePaths || !picked.filePaths[0]) return { ok: false, canceled: true };
    const src = picked.filePaths[0];
    const dir = path.join(libraryRoot(), kind);
    ensureDir(dir);
    // 重名不覆盖:video.mp4 → video-2.mp4
    let name = path.basename(src);
    const ext = path.extname(name);
    const stem = name.slice(0, name.length - ext.length);
    for (let n = 2; fs.existsSync(path.join(dir, name)); n += 1) name = stem + '-' + n + ext;
    const dest = path.join(dir, name);
    try {
      fs.copyFileSync(src, dest);
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) };
    }
    return { ok: true, name, path: dest };
  });

  // 删除:路径必须在库目录内,防误删库外文件
  ipcMain.handle('desktop:template-delete', (_event, target) => {
    const root = path.resolve(libraryRoot());
    const resolved = typeof target === 'string' ? path.resolve(target) : '';
    if (!resolved || !resolved.startsWith(root + path.sep)) {
      return { ok: false, error: '只能删除模板库里的文件' };
    }
    if (!VIDEO_EXT.has(path.extname(resolved).toLowerCase())) {
      return { ok: false, error: '只能删除模板库里的视频文件' };
    }
    try {
      fs.rmSync(resolved, { force: true });
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) };
    }
    return { ok: true };
  });
};

module.exports = { registerTemplateRoutes };
