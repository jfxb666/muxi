'use strict';

// 模板缩略图:导入成功后顺带用 ffmpeg 抽一帧 160px 宽 PNG,落同目录 thumb/<name>.png。
// 纯函数 + 可注入 runFfmpeg,不引 electron;失败一律 null 绝不抛(失败不阻断导入,E-1304 口径)。

const fs = require('node:fs');
const path = require('node:path');

/** thumb 落点:与模板视频同目录的 thumb/<去扩展名>.png */
const thumbPathFor = (templatePath) => {
  const src = String(templatePath || '');
  return path.join(path.dirname(src), 'thumb', path.basename(src, path.extname(src)) + '.png');
};

/**
 * 抽帧命令(冻结签名):ffmpeg -ss 1 -i src -frames:v 1 -vf scale=160:-2 out.png。
 * 第三个 ss 只给主进程调用侧的「1s 失败回退 0s 重试」用,缺省保持冻结命令不变。
 */
const buildThumbCmd = (srcPath, outPath, ss = '1') => [
  '-ss', String(ss), '-i', String(srcPath), '-frames:v', '1', '-vf', 'scale=160:-2', String(outPath),
];

/**
 * 生成缩略图:模板不存在/runFfmpeg 抛错/两次尝试都失败/产物没落盘 → 一律返回 null。
 * @param {{
 *   ffmpeg: string,
 *   templatePath: string,
 *   runFfmpeg: (job: { ffmpeg: string, src: string, dest: string, args: string[] }) => Promise<{ok: boolean, error?: string}>,
 * }} job
 */
const generateThumb = async ({ ffmpeg, templatePath, runFfmpeg }) => {
  try {
    const src = String(templatePath || '');
    if (!src || !fs.existsSync(src) || typeof runFfmpeg !== 'function') return null;
    const dest = thumbPathFor(src);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const attempt = async (ss) => {
      const result = await runFfmpeg({ ffmpeg, src, dest, args: buildThumbCmd(src, dest, ss) });
      return Boolean(result && result.ok === true && fs.existsSync(dest));
    };
    if (!(await attempt('1'))) await attempt('0'); // 1s 处抽不到帧(超短模板)时回退 0s 再试
    return fs.existsSync(dest) ? dest : null;
  } catch {
    return null;
  }
};

module.exports = { buildThumbCmd, thumbPathFor, generateThumb };
