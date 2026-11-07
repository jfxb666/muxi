'use strict';

/**
 * 窗口尺寸/最大化记忆(T22)。纯逻辑、依赖全注入,可在 node --test 里用假 timer 验证:
 * - onResize(w, h):普通态宽高,500ms 防抖合并(连续 resize 只落一次最终值);
 *   最大化期间的 resize 是最大化边界,不当作普通态宽高记录(否则还原时窗口尺寸错)。
 * - onMaximize() / onUnmaximize():切换 maximized 标记,与 resize 共用同一个防抖,
 *   连点 maximize/unmaximize 只落最终态。
 * - shouldRestoreMaximized(config):启动时判定要不要 maximize()(main.cjs 在 show 前调用)。
 *
 * 落盘统一走注入的 patch(实际接线是 getStore().patch({ window: {...} })),
 * config.cjs 自己还有 150ms 写盘防抖,两层防抖叠加无冲突。
 */

const DEFAULT_DELAY_MS = 500;

const createWindowSaver = ({ patch, getCurrent, timer, delay = DEFAULT_DELAY_MS }) => {
  if (typeof patch !== 'function') {
    throw new Error('createWindowSaver: patch 必须是函数');
  }
  const t = timer || {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  };

  const current = (typeof getCurrent === 'function' ? getCurrent() : null) || {};
  const initialWindow =
    current.window && typeof current.window === 'object' ? current.window : {};

  let maximized = initialWindow.maximized === true;
  let width = Number(initialWindow.width);
  let height = Number(initialWindow.height);
  if (!Number.isFinite(width) || width <= 0) width = null;
  if (!Number.isFinite(height) || height <= 0) height = null;
  let handle = null;

  const flush = () => {
    handle = null;
    const windowPatch = {};
    if (width !== null) windowPatch.width = width;
    if (height !== null) windowPatch.height = height;
    windowPatch.maximized = maximized;
    patch({ window: windowPatch });
  };

  const schedule = () => {
    if (handle !== null) t.clearTimeout(handle);
    handle = t.setTimeout(flush, delay);
  };

  return {
    onResize(w, h) {
      if (maximized) return;
      const nextWidth = Number(w);
      const nextHeight = Number(h);
      if (!Number.isFinite(nextWidth) || nextWidth <= 0) return;
      if (!Number.isFinite(nextHeight) || nextHeight <= 0) return;
      width = nextWidth;
      height = nextHeight;
      schedule();
    },
    onMaximize() {
      maximized = true;
      schedule();
    },
    onUnmaximize() {
      maximized = false;
      schedule();
    },
    shouldRestoreMaximized(config) {
      return Boolean(
        config &&
          typeof config === 'object' &&
          config.window &&
          typeof config.window === 'object' &&
          config.window.maximized === true,
      );
    },
    /** 退出前强制落盘(有 pending 才写;main.cjs 在 before-quit 时可调) */
    flushNow() {
      if (handle === null) return;
      t.clearTimeout(handle);
      flush();
    },
    /** 仅供测试/诊断:当前是否有未落盘的防抖 */
    hasPending: () => handle !== null,
  };
};

module.exports = { createWindowSaver, DEFAULT_DELAY_MS };
