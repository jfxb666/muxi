'use strict';

/**
 * 任务队列（批量导入 P7/P8）：产线生成与素材分析共用同一个单例，
 * 并发度 = 配置 queue（auto 按硬件建议 / manual 1-4），其余任务按序排队。
 * - 同 kind 的 cancel：排队中直接拒绝（resolve {ok:false,canceled:true}），运行中走 AbortController；
 * - 排队期间 IPC promise 保持 pending，渲染层无需 busy 特判；
 * - 进度事件由各任务自己的 onProgress 透传，本模块不伪造进度。
 */

const createTaskQueue = ({ getConcurrency } = {}) => {
  /** @type {{kind:string, run:Function, resolve:Function, signal?:AbortSignal}[]} */
  let waiting = [];
  /** @type {Set<{kind:string, controller:AbortController}>} 运行集按任务个体计数(同 kind 可多任务并行,受并发度约束) */
  const running = new Set();
  let drained = false;
  let seq = 0;

  const concurrency = () => {
    try {
      const value = typeof getConcurrency === 'function' ? getConcurrency() : 1;
      const n = Math.floor(Number(value));
      return Number.isFinite(n) && n >= 1 ? Math.min(n, 8) : 1;
    } catch {
      return 1;
    }
  };

  const pump = () => {
    if (drained) return;
    const slots = concurrency() - running.size;
    for (let i = 0; i < slots; i += 1) {
      const next = waiting.shift();
      if (!next) break;
      const controller = new AbortController();
      const entry = { kind: next.kind, controller, id: ++seq };
      // 先占槽再启动:runFn 是异步工厂,同步段不执行时 slot 也算被占
      running.add(entry);
      Promise.resolve()
        .then(() => next.run(controller.signal))
        .then(
          (value) => next.resolve(value),
          (error) => next.resolve({ ok: false, error: String((error && error.message) || error) }),
        )
        .finally(() => {
          running.delete(entry);
          pump();
        });
    }
  };

  /**
   * 入队一个任务。runFn(signal) 返回结果对象（绝不 reject，由调用方保证）。
   * 并发位满时新任务排队等待（排队期间 IPC promise 保持 pending）；cancel(kind) 语义见下。
   */
  const enqueue = (kind, runFn) =>
    new Promise((resolve) => {
      waiting.push({ kind, run: runFn, resolve });
      pump();
    });

  /**
   * 按 kind 取消：运行中的同 kind 任务全部走 AbortController（pyrunner 会杀进程树）；
   * 排队中的同 kind 任务直接以 {ok:false,canceled:true} 结算。
   */
  const cancel = (kind) => {
    let hit = false;
    for (const entry of [...running]) {
      if (entry.kind !== kind) continue;
      entry.controller.abort();
      hit = true;
    }
    waiting = waiting.filter((task) => {
      if (task.kind !== kind) return true;
      hit = true;
      task.resolve({ ok: false, canceled: true, error: '任务已取消' });
      return false;
    });
    return hit;
  };

  const isRunning = (kind) => {
    for (const entry of running) if (!kind || entry.kind === kind) return true;
    return false;
  };

  /** 测试辅助：等待全部任务结算（避免真实定时器） */
  const idle = async () => {
    // pump 驱动是同步链，microtask 轮询到队列与运行集都空为止
    while (waiting.length > 0 || running.size > 0) {
      await Promise.resolve();
      await new Promise((resolve) => setImmediate(resolve));
    }
  };

  /** 测试辅助：清空排队任务（不结算运行中的） */
  const dispose = () => {
    drained = true;
    const pending = waiting;
    waiting = [];
    pending.forEach((task) => task.resolve({ ok: false, canceled: true, error: '队列已销毁' }));
  };

  return { enqueue, cancel, isRunning, idle, dispose };
};

module.exports = { createTaskQueue };
