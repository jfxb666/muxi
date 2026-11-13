'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

/** 素材目录里算作「分集」的容器格式 */
const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.avi',
  '.flv',
  '.wmv',
  '.m4v',
  '.ts',
  '.mpeg',
  '.mpg',
  '.webm',
]);

const isVideoFile = (fileName) =>
  VIDEO_EXTENSIONS.has(path.extname(fileName).toLowerCase());

const findOnPath = (binary) => {
  const command = process.platform === 'win32' ? 'where' : 'which';
  const target = process.platform === 'win32' ? `${binary}.exe` : binary;
  const result = spawnSync(command, [target], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 5000,
  });
  if (result.status !== 0 || !result.stdout) return '';
  const candidates = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && fs.existsSync(line));
  return candidates[0] || '';
};

const readVersion = (exePath) => {
  if (!exePath) return '';
  const result = spawnSync(exePath, ['-version'], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 8000,
  });
  if (result.status !== 0 || !result.stdout) return '';
  const firstLine = result.stdout.split(/\r?\n/)[0] || '';
  return firstLine.trim();
};

const fileExists = (target) => {
  try {
    return Boolean(target) && fs.statSync(target).isFile();
  } catch {
    return false;
  }
};

/**
 * 启动时探测 ffmpeg / ffprobe：
 * 1) 配置里手动指定的路径优先；2) 否则走 PATH（where/which）。
 * 不写死任何安装目录。
 */
// 探测要跑 where/which + 两次 -version（spawnSync 各带 5–8s 超时），
// 过去在 probe / preflight / 每次生成里反复同步阻塞主进程。按手动路径做指纹缓存，
// 用户在设置里改了路径指纹自然变化，缓存立即失效。
let ffmpegCache = { key: '', value: null };
const clearFfmpegCache = () => { ffmpegCache = { key: '', value: null }; };

const detectFfmpeg = (config) => {
  const manualFfmpeg = (config && config.ffmpeg && config.ffmpeg.ffmpegPath) || '';
  const manualFfprobe = (config && config.ffmpeg && config.ffmpeg.ffprobePath) || '';
  const key = `${manualFfmpeg}|${manualFfprobe}`;
  if (ffmpegCache.value && ffmpegCache.key === key) return ffmpegCache.value;

  const manualFfmpegOk = fileExists(manualFfmpeg);
  const ffmpegPath = manualFfmpegOk ? manualFfmpeg : findOnPath('ffmpeg');

  let ffprobePath = fileExists(manualFfprobe) ? manualFfprobe : '';
  if (!ffprobePath && ffmpegPath) {
    const sibling = path.join(
      path.dirname(ffmpegPath),
      process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe',
    );
    if (fileExists(sibling)) ffprobePath = sibling;
  }
  if (!ffprobePath) ffprobePath = findOnPath('ffprobe');

  const ffmpegVersion = ffmpegPath ? readVersion(ffmpegPath) : '';
  const ffprobeVersion = ffprobePath ? readVersion(ffprobePath) : '';

  const result = {
    ffmpeg: {
      found: Boolean(ffmpegPath),
      path: ffmpegPath,
      version: ffmpegVersion,
    },
    ffprobe: {
      found: Boolean(ffprobePath),
      path: ffprobePath,
      version: ffprobeVersion,
    },
    ready: Boolean(ffmpegPath && ffprobePath),
    source: manualFfmpegOk ? 'manual' : ffmpegPath ? 'path' : 'missing',
  };
  ffmpegCache = { key, value: result };
  return result;
};

const toNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const parseFrameRate = (value) => {
  if (!value || typeof value !== 'string') return 0;
  const [numerator, denominator] = value.split('/').map(Number);
  if (!Number.isFinite(numerator)) return 0;
  if (!denominator || !Number.isFinite(denominator)) return numerator;
  return denominator === 0 ? 0 : numerator / denominator;
};

const formatDurationText = (seconds) => {
  const total = Math.max(0, Math.round(seconds || 0));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};

const formatSizeText = (bytes) => {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
};

/**
 * 实测宽高 → 真实比值描述。
 * 旧逻辑 `width >= height ? '16:9' : '9:16'` 会把 1882×1080 也贴成 16:9,与事实不符;
 * 这里只描述实测数值,不做任何画幅归类(横竖二分由模板层自行承担)。
 */
const describeAspect = (width, height) => {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '';
  }
  return `≈${(width / height).toFixed(2)}:1`;
};

const parseProbeResult = (payload, filePath) => {
  const streams = Array.isArray(payload.streams) ? payload.streams : [];
  const videoStream = streams.find((stream) => stream.codec_type === 'video') || null;
  const format = payload.format || {};
  const duration = toNumber(format.duration) || toNumber(videoStream && videoStream.duration);
  const fps = parseFrameRate(videoStream && videoStream.avg_frame_rate);
  const width = toNumber(videoStream && videoStream.width);
  const height = toNumber(videoStream && videoStream.height);

  return {
    ok: true,
    path: filePath,
    name: path.basename(filePath),
    duration,
    durationText: formatDurationText(duration),
    width,
    height,
    aspect: describeAspect(width, height),
    widthHeightText: width && height ? `${width}×${height}` : '—',
    fps,
    fpsText: fps ? `${fps.toFixed(2)} fps` : '—',
    codec: (videoStream && videoStream.codec_name) || '—',
    bitrate: toNumber(format.bit_rate),
    sizeBytes: toNumber(format.size),
    sizeText: formatSizeText(toNumber(format.size)),
    frameCount: toNumber(videoStream && videoStream.nb_frames),
  };
};

const probeVideo = (filePath, ffprobePath) =>
  new Promise((resolve) => {
    if (!ffprobePath) {
      resolve({ ok: false, path: filePath, error: '未找到 ffprobe，无法探测媒体信息' });
      return;
    }
    if (!fileExists(filePath)) {
      resolve({ ok: false, path: filePath, error: '文件不存在或不可读' });
      return;
    }

    const child = spawn(
      ffprobePath,
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { windowsHide: true },
    );

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      resolve({ ok: false, path: filePath, error: String(error && error.message) });
    });
    child.on('close', (code) => {
      if (code !== 0) {
        resolve({
          ok: false,
          path: filePath,
          error: stderr.trim() || `ffprobe 退出码 ${code}`,
        });
        return;
      }
      try {
        resolve(parseProbeResult(JSON.parse(stdout), filePath));
      } catch {
        resolve({ ok: false, path: filePath, error: 'ffprobe 输出不是合法 JSON' });
      }
    });
  });

const listEpisodes = (dir) => {
  const target = (dir || '').trim();
  if (!target) {
    return { ok: false, dir: target, episodes: [], error: '目录为空' };
  }
  try {
    const stat = fs.statSync(target);
    if (!stat.isDirectory()) {
      return { ok: false, dir: target, episodes: [], error: '目标不是文件夹' };
    }
    const episodes = fs
      .readdirSync(target, { withFileTypes: true })
      .filter((entry) => entry.isFile() && isVideoFile(entry.name))
      .map((entry) => {
        const absolute = path.join(target, entry.name);
        const info = fs.statSync(absolute);
        return {
          name: entry.name,
          path: absolute,
          ext: path.extname(entry.name).toLowerCase(),
          size: info.size,
          sizeText: formatSizeText(info.size),
          mtimeMs: info.mtimeMs,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }))
      .map((episode, index) => ({ ...episode, index: index + 1 }));

    return { ok: true, dir: target, episodes, error: '' };
  } catch (error) {
    return {
      ok: false,
      dir: target,
      episodes: [],
      error: String(error && error.message),
    };
  }
};

const checkDirectory = (dir, options) => {
  const target = (dir || '').trim();
  const requireWritable = Boolean(options && options.writable);
  if (!target) {
    return {
      ok: false,
      exists: false,
      readable: false,
      writable: false,
      error: '目录为空',
    };
  }

  try {
    const stat = fs.statSync(target);
    if (!stat.isDirectory()) {
      return {
        ok: false,
        exists: true,
        readable: false,
        writable: false,
        error: '目标不是文件夹',
      };
    }
  } catch {
    return {
      ok: false,
      exists: false,
      readable: false,
      writable: false,
      error: '目录不存在',
    };
  }

  let readable = true;
  try {
    fs.readdirSync(target, { withFileTypes: true }).slice(0, 1);
  } catch {
    readable = false;
  }

  let writable = false;
  let writeError = '';
  // 写探针用固定文件名:先清掉历史孤儿(老版按时间戳命名,崩溃会留下任意个
  // .slicebench-write-check-*.tmp),写完(无论成败)必清,不在用户目录里留垃圾
  const probeFile = path.join(target, '.slicebench-write-check.tmp');
  try {
    for (const name of fs.readdirSync(target)) {
      if (name.startsWith('.slicebench-write-check') && name.endsWith('.tmp')) {
        fs.rmSync(path.join(target, name), { force: true });
      }
    }
    fs.writeFileSync(probeFile, 'ok', 'utf-8');
    writable = true;
  } catch (error) {
    writeError = String(error && error.message);
  } finally {
    try {
      fs.rmSync(probeFile, { force: true });
    } catch {
      // 清理失败不影响可写性判定
    }
  }

  const ok = readable && (!requireWritable || writable);
  let error = '';
  if (!readable) {
    error = '目录不可读，请检查权限';
  } else if (requireWritable && !writable) {
    error = writeError || '目录不可写，请检查权限';
  }

  return { ok, exists: true, readable, writable, error };
};

module.exports = {
  VIDEO_EXTENSIONS,
  isVideoFile,
  detectFfmpeg,
  clearFfmpegCache,
  probeVideo,
  listEpisodes,
  checkDirectory,
  formatSizeText,
  formatDurationText,
  describeAspect,
  parseProbeResult,
};
