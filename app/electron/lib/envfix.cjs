'use strict';

/**
 * 环境自愈:把 envcheck 给出的 fix 落成动作。
 * 只做「一定安全」的事(建目录 / 改回应用自带路径 / 清掉坏的手动路径);
 * 装剪映、降剪映版本这类只能给指引,不替用户动手。
 * 不 import electron。
 */

const fs = require('node:fs');
const path = require('node:path');

const TARGET_OF = (target, opts) => {
  const options = opts && typeof opts === 'object' ? opts : {};
  const map = {
    materialDir: options.materialDir,
    endingDir: options.endingDir,
    draftDir: options.draftDir,
  };
  const value = map[target];
  return typeof value === 'string' ? value.trim() : '';
};

const patchStore = (store, partial) => {
  if (!store || typeof store.patch !== 'function') {
    return { ok: false, message: '配置不可写' };
  }
  try {
    store.patch(partial);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: String((error && error.message) || error) };
  }
};

/**
 * @param {{checkId: string, check?: object, opts?: object, store?: object, repoRoot?: string}} input
 * @returns {{ok: boolean, kind?: 'auto'|'guide', message: string, fix?: object, target?: string}}
 */
const applyFix = ({ checkId, check, opts, store, repoRoot } = {}) => {
  if (!check || typeof check !== 'object') {
    return { ok: false, message: '没有这项检测结果,先点「重新检测」' };
  }
  if (check.status === 'pass') {
    return { ok: true, message: '这项已经没问题了' };
  }
  const fix = check.fix && typeof check.fix === 'object' ? check.fix : null;
  if (!fix) {
    return { ok: false, message: '这项没有自动修复办法' };
  }
  if (fix.kind !== 'auto') {
    return { ok: false, kind: 'guide', fix, message: '这项需要手动处理,按指引来' };
  }

  if (fix.action === 'create-dir') {
    const target = TARGET_OF(fix.target, opts);
    if (!target) {
      return { ok: false, kind: 'auto', fix, target: fix.target, message: '还没选文件夹,先选一个' };
    }
    try {
      fs.mkdirSync(target, { recursive: true });
    } catch (error) {
      return { ok: false, kind: 'auto', fix, target: fix.target, message: `建目录失败: ${(error && error.message) || error}` };
    }
    return { ok: true, kind: 'auto', fix, target: fix.target, message: `已创建 ${target}` };
  }

  if (fix.action === 'reset-python-path') {
    const result = patchStore(store, { pipeline: { pythonPath: '' } });
    return result.ok
      ? { ok: true, kind: 'auto', fix, message: '已改回内置运行环境,重新检测即可' }
      : { ok: false, kind: 'auto', fix, message: `改配置失败: ${result.message}` };
  }

  if (fix.action === 'use-bundled-ffmpeg') {
    const bin = path.join(String(repoRoot || ''), 'tools', 'ffmpeg', 'bin');
    const ffmpegPath = path.join(bin, 'ffmpeg.exe');
    const ffprobePath = path.join(bin, 'ffprobe.exe');
    if (!fs.existsSync(ffmpegPath)) {
      return { ok: false, kind: 'auto', fix, message: '应用自带的 ffmpeg 不在这台机器上' };
    }
    const result = patchStore(store, { ffmpeg: { ffmpegPath, ffprobePath } });
    return result.ok
      ? { ok: true, kind: 'auto', fix, message: '已改用应用自带版本,重新检测即可' }
      : { ok: false, kind: 'auto', fix, message: `改配置失败: ${result.message}` };
  }

  if (fix.action === 'reinstall-packages') {
    return {
      ok: false,
      kind: 'auto',
      fix,
      message: '运行组件损坏只能重装应用修复(安装版重装后组件会一起补齐)',
    };
  }

  return { ok: false, kind: 'auto', fix, message: `未知修复动作: ${fix.action || checkId}` };
};

module.exports = { applyFix };
