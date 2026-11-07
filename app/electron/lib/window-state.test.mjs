import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWindowSaver } from './window-state.cjs';

/**
 * 假 timer:onResize 的 500ms 防抖不真等——注册回调收进队列,测试里手动 flush。
 * flush 按注册顺序执行当前队列里的全部回调(执行中新注册的不执行,与真 setTimeout 一致)。
 */
const createFakeTimer = () => {
  const queue = [];
  let seq = 0;
  return {
    setTimeout(fn) {
      seq += 1;
      queue.push({ id: seq, fn });
      return seq;
    },
    clearTimeout(id) {
      const index = queue.findIndex((entry) => entry.id === id);
      if (index >= 0) queue.splice(index, 1);
    },
    flush() {
      const snapshot = queue.splice(0, queue.length);
      snapshot.forEach((entry) => entry.fn());
    },
    get size() {
      return queue.length;
    },
  };
};

/** 记录 patch 调用的收集器 */
const createRecorder = (initial = {}) => {
  const calls = [];
  return {
    calls,
    patch(p) {
      calls.push(p);
    },
    getCurrent: () => initial,
  };
};

test('onResize: 防抖期内不落盘,连续 resize 到期只落一次最终值', () => {
  const timer = createFakeTimer();
  const rec = createRecorder();
  const saver = createWindowSaver({ patch: rec.patch, getCurrent: rec.getCurrent, timer });

  saver.onResize(800, 600);
  saver.onResize(900, 650);
  saver.onResize(1000, 700);

  assert.equal(timer.size, 1, '三次 resize 应共用同一个防抖 timer');
  assert.equal(rec.calls.length, 0, '防抖期内不应落盘');

  timer.flush();

  assert.equal(rec.calls.length, 1, '到期只落一次');
  assert.deepEqual(rec.calls[0], { window: { width: 1000, height: 700, maximized: false } });
});

test('onResize: 两段独立 resize 序列各落一次,第二段取该段最终值', () => {
  const timer = createFakeTimer();
  const rec = createRecorder();
  const saver = createWindowSaver({ patch: rec.patch, getCurrent: rec.getCurrent, timer });

  saver.onResize(800, 600);
  timer.flush();
  saver.onResize(900, 650);
  saver.onResize(960, 680);
  timer.flush();

  assert.deepEqual(rec.calls, [
    { window: { width: 800, height: 600, maximized: false } },
    { window: { width: 960, height: 680, maximized: false } },
  ]);
});

test('onMaximize/onUnmaximize: maximized 标记随事件切换并落盘', () => {
  const timer = createFakeTimer();
  const rec = createRecorder();
  const saver = createWindowSaver({ patch: rec.patch, getCurrent: rec.getCurrent, timer });

  saver.onMaximize();
  timer.flush();
  assert.equal(rec.calls[0].window.maximized, true);

  saver.onUnmaximize();
  timer.flush();
  assert.equal(rec.calls[1].window.maximized, false);
});

test('maximize/unmaximize 连点: 防抖合并,只落最终态', () => {
  const timer = createFakeTimer();
  const rec = createRecorder();
  const saver = createWindowSaver({ patch: rec.patch, getCurrent: rec.getCurrent, timer });

  saver.onMaximize();
  saver.onUnmaximize();
  saver.onMaximize();

  assert.equal(timer.size, 1, '三次切换应共用同一个防抖 timer');
  timer.flush();

  assert.equal(rec.calls.length, 1);
  assert.equal(rec.calls[0].window.maximized, true);
});

test('最大化期间的 resize 不覆盖普通态宽高(还原时用得到)', () => {
  const timer = createFakeTimer();
  const rec = createRecorder();
  const saver = createWindowSaver({ patch: rec.patch, getCurrent: rec.getCurrent, timer });

  saver.onResize(1280, 800);
  timer.flush();
  saver.onMaximize();
  saver.onResize(9999, 9999);
  timer.flush();

  assert.deepEqual(rec.calls[1], { window: { width: 1280, height: 800, maximized: true } });

  saver.onUnmaximize();
  saver.onResize(1200, 760);
  timer.flush();
  assert.deepEqual(rec.calls[2], { window: { width: 1200, height: 760, maximized: false } });
});

test('构造时从 getCurrent 初始化 maximized: 配置里已最大化,resize 整体忽略(无落盘)', () => {
  const timer = createFakeTimer();
  const rec = createRecorder({ window: { width: 1440, height: 900, maximized: true } });
  const saver = createWindowSaver({ patch: rec.patch, getCurrent: rec.getCurrent, timer });

  saver.onResize(5000, 4000);
  timer.flush();

  assert.equal(timer.size, 0, '最大化期间的 resize 不安排防抖');
  assert.equal(rec.calls.length, 0, '最大化期间的 resize 不产生任何 patch');
  assert.equal(saver.hasPending(), false);
});

test('onResize: 非有限/非正尺寸直接忽略,不安排落盘', () => {
  const timer = createFakeTimer();
  const rec = createRecorder();
  const saver = createWindowSaver({ patch: rec.patch, getCurrent: rec.getCurrent, timer });

  saver.onResize(NaN, 600);
  saver.onResize(800, NaN);
  saver.onResize(0, 600);
  saver.onResize(800, -1);

  assert.equal(timer.size, 0);
  timer.flush();
  assert.equal(rec.calls.length, 0);
});

test('shouldRestoreMaximized: 仅 window.maximized === true 判真,入参安全', () => {
  const timer = createFakeTimer();
  const rec = createRecorder();
  const saver = createWindowSaver({ patch: rec.patch, getCurrent: rec.getCurrent, timer });

  assert.equal(saver.shouldRestoreMaximized({ window: { maximized: true } }), true);
  assert.equal(saver.shouldRestoreMaximized({ window: { maximized: false } }), false);
  assert.equal(saver.shouldRestoreMaximized({ window: {} }), false);
  assert.equal(saver.shouldRestoreMaximized({}), false);
  assert.equal(saver.shouldRestoreMaximized(null), false);
  assert.equal(saver.shouldRestoreMaximized(undefined), false);
  assert.equal(saver.shouldRestoreMaximized({ window: { maximized: 'yes' } }), false);
});
