'use strict';

// 模板库路由:T4 片头/片尾模板卡的后端。
// 库目录 <repoRoot>/tools/template-library/{head,tail}/,文件名即展示名;
// import 用 dialog 选视频/图片:视频复制入库,图片用自带 ffmpeg 转成 5s 1080p 模板视频入库,
// delete 直接删文件。

const fs = require('node:fs');
const path = require('node:path');

const VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.avi', '.webm']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp']);

// 图片 → 模板视频:等比缩进 1920x1080 后黑边补齐,保持文字/印章完整
const FIT_1080P_VF = 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:black';

const defaultRunFfmpeg = ({ ffmpeg, args }) => new Promise((resolve) => {
  const { spawn } = require('node:child_process');
  const child = spawn(ffmpeg, ['-y', ...args], { windowsHide: true });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.on('error', (error) => resolve({ ok: false, error: String((error && error.message) || error) }));
  child.on('close', (code) => (code === 0
    ? resolve({ ok: true })
    : resolve({ ok: false, error: (stderr.split('\n').filter(Boolean).pop() || ('ffmpeg 退出码 ' + code)) })));
});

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
 *   runFfmpeg?: (job: { ffmpeg: string, src: string, dest: string, args: string[] }) => Promise<{ok: boolean, error?: string}>,
 * }} deps
 */
const registerTemplateRoutes = ({ ipcMain, dialog, repoRoot, runFfmpeg = defaultRunFfmpeg }) => {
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
    const exts = [...VIDEO_EXT, ...IMAGE_EXT].map((e) => e.slice(1));
    const picked = await dialog.showOpenDialog({
      title: kind === 'head' ? '选择片头模板(视频/图片)' : '选择片尾模板(视频/图片)',
      properties: ['openFile'],
      filters: [{ name: '视频/图片', extensions: exts }],
    });
    if (picked.canceled || !picked.filePaths || !picked.filePaths[0]) return { ok: false, canceled: true };
    const src = picked.filePaths[0];
    const srcExt = path.extname(src).toLowerCase();
    if (!VIDEO_EXT.has(srcExt) && !IMAGE_EXT.has(srcExt)) return { ok: false, error: '只支持视频或图片文件' };
    const dir = path.join(libraryRoot(), kind);
    ensureDir(dir);
    // 重名不覆盖:video.mp4 → video-2.mp4;图片统一落成 .mp4
    const stem = path.basename(src, path.extname(src));
    const targetExt = IMAGE_EXT.has(srcExt) ? '.mp4' : srcExt;
    let name = stem + targetExt;
    for (let n = 2; fs.existsSync(path.join(dir, name)); n += 1) name = stem + '-' + n + targetExt;
    const dest = path.join(dir, name);
    if (IMAGE_EXT.has(srcExt)) {
      const bundled = path.join(repoRoot, 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe');
      const ffmpeg = fs.existsSync(bundled) ? bundled : 'ffmpeg';
      const result = await runFfmpeg({
        ffmpeg,
        src,
        dest,
        args: ['-loop', '1', '-i', src, '-t', '5', '-r', '30', '-vf', FIT_1080P_VF, '-pix_fmt', 'yuv420p', dest],
      });
      if (!result || result.ok !== true) {
        return { ok: false, error: '图片转模板视频失败:' + ((result && result.error) || '未知原因') };
      }
      return { ok: true, name, path: dest, converted: true };
    }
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
