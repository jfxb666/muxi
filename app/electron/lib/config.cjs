'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * 桌面端本地配置：落在 app.getPath('userData')/config.json。
 * 只保存「需要跨次启动保留」的东西：路径、ffmpeg 位置、页面级持久态。
 * 渲染进程不再用 localStorage 作为主存储（localStorage 仅作浏览器预览时的降级）。
 */
const DEFAULT_CONFIG = {
  // 批量并发队列(P7/P8):auto = 按硬件建议,manual = 用户指定 1-4
  queue: { concurrencyMode: 'auto', manualConcurrency: 1 },
  schemaVersion: 1,
  ffmpeg: {
    /** 手动指定的 ffmpeg.exe；空串表示用 PATH 自动探测 */
    ffmpegPath: '',
    ffprobePath: '',
  },
  paths: {
    materialRoot: '',
    endingRoot: '',
    draftOutput: '',
  },
  /** 设置页基础分区的字段（素材/输出/剪映版本/命名规则等） */
  settings: {},
  /** 页面级持久态（目前是开始页的模板与项目行） */
  state: {},
};

const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const deepMerge = (base, patch) => {
  if (!isPlainObject(patch)) {
    return patch === undefined ? base : patch;
  }
  const output = isPlainObject(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    output[key] = isPlainObject(value) ? deepMerge(output[key], value) : value;
  }
  return output;
};

class ConfigStore {
  constructor(userDataDir) {
    this.dir = userDataDir;
    this.file = path.join(userDataDir, 'config.json');
    this.timer = null;
    this.data = deepMerge(DEFAULT_CONFIG, this.readFromDisk());
  }

  readFromDisk() {
    try {
      const raw = fs.readFileSync(this.file, 'utf-8');
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  get() {
    return this.data;
  }

  patch(patch) {
    this.data = deepMerge(this.data, patch);
    this.scheduleSave();
    return this.data;
  }

  getState(key) {
    return this.data.state ? this.data.state[key] : undefined;
  }

  setState(key, value) {
    this.data.state = { ...(this.data.state || {}), [key]: value };
    this.scheduleSave();
    return true;
  }

  scheduleSave() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, 150);
  }

  flush() {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tmp, this.file);
    } catch (error) {
      console.error('[config] 写入配置失败:', error);
    }
  }
}

module.exports = { ConfigStore, DEFAULT_CONFIG, deepMerge };
