'use strict';

// 模板库路由:T4 片头/片尾模板卡的后端。
// 库目录 <repoRoot>/tools/template-library/{head,tail}/,文件名即展示名;
// import 用 dialog 选视频/图片:视频复制入库,图片用自带 ffmpeg 转成 5s 1080p 模板视频入库,
// delete 直接删文件。
// 缩略图:导入成功后顺带抽一帧 160px 宽 PNG 到同目录 thumb/,失败不阻断导入(E-1304 口径);
// list 只在 thumb 文件真实存在时带 thumbPath,渲染层没图回退文件名图标。

const fs = require('node:fs');
const path = require('node:path');
const { generateThumb, thumbPathFor } = require('../template-thumb.cjs');

// 模板库根:路由落盘与 main.cjs collectMediaRoots 的 media:// 白名单共用同一来源,禁止另写一份
const templateLibraryRoot = (repoRoot) => path.join(repoRoot, 'tools', 'template-library');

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
  const libraryRoot = () => templateLibraryRoot(repoRoot);
  // 与图片转换同一套 ffmpeg 解析:自带 tools/ffmpeg 优先,退 PATH
  const resolveFfmpeg = () => {
    const bundled = path.join(repoRoot, 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe');
    return fs.existsSync(bundled) ? bundled : 'ffmpeg';
  };

  // 模板清单:head/tail 两个桶,文件缺失视为空库;thumb 文件真实存在才带 thumbPath
  ipcMain.handle('desktop:template-list', () => {
    const root = libraryRoot();
    const withThumb = (item) => {
      const thumbPath = thumbPathFor(item.path);
      return fs.existsSync(thumbPath) ? { ...item, thumbPath } : item;
    };
    const head = listDir(path.join(root, 'head')).map(withThumb);
    const tail = listDir(path.join(root, 'tail')).map(withThumb);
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
      const ffmpeg = resolveFfmpeg();
      const result = await runFfmpeg({
        ffmpeg,
        src,
        dest,
        args: ['-loop', '1', '-i', src, '-t', '5', '-r', '30', '-vf', FIT_1080P_VF, '-pix_fmt', 'yuv420p', dest],
      });
      if (!result || result.ok !== true) {
        return { ok: false, error: '图片转模板视频失败:' + ((result && result.error) || '未知原因') };
      }
      // 顺带出缩略图;失败不阻断导入(E-1304 口径),generateThumb 内部吞掉一切错误
      await generateThumb({ ffmpeg: resolveFfmpeg(), templatePath: dest, runFfmpeg });
      return { ok: true, name, path: dest, converted: true };
    }
    try {
      fs.copyFileSync(src, dest);
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) };
    }
    // 顺带出缩略图;失败不阻断导入(E-1304 口径),generateThumb 内部吞掉一切错误
    await generateThumb({ ffmpeg: resolveFfmpeg(), templatePath: dest, runFfmpeg });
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
    // 顺带清理孤儿缩略图;失败不阻断删除本体(与导入侧 E-1304 同口径)
    try {
      fs.rmSync(thumbPathFor(resolved), { force: true });
    } catch {
      // 忽略:缩略图清理失败不影响模板删除结果
    }
    return { ok: true };
  });
};

module.exports = { registerTemplateRoutes, templateLibraryRoot };
