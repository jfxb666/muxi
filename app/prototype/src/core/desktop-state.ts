/**
 * 页面级持久态读写：
 * - 桌面端 → 主进程 userData/config.json（window.desktop.saveState，去抖 250ms）
 * - 浏览器预览 → localStorage（仅作为降级，不再是页面间传数据的通道）
 * 桌面壳里六个页面共享同一棵 React 树与同一批 Zustand store，切页本身不再需要落盘中转。
 */
import { desktop } from '../desktop/bridge';

const LEGACY_PREFIX = 'slicebench.';

const readLegacy = (legacyKey: string): unknown => {
  if (typeof localStorage === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem(legacyKey);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
};

export const readPersistedState = <T,>(key: string, fallback: T, legacyKey?: string): T => {
  const fromMain = desktop?.initialConfig?.state?.[key];
  if (fromMain !== undefined && fromMain !== null) {
    return fromMain as T;
  }
  if (legacyKey) {
    const legacy = readLegacy(legacyKey);
    if (legacy !== undefined && legacy !== null) {
      return legacy as T;
    }
  }
  return fallback;
};

type SaveFn = (key: string, value: unknown) => Promise<boolean>;

interface PendingWrite {
  timer: ReturnType<typeof setTimeout>;
  value: unknown;
  promise: Promise<boolean>;
  resolve: (saved: boolean) => void;
}

export interface PersistQueue {
  write(key: string, value: unknown): Promise<boolean>;
  /** 立即落盘全部挂起写入,返回最后一次保存结果;整页跳转前必须调用 */
  flushAll(): Promise<boolean>;
}

/**
 * 去抖写盘队列。同一 key 的连续调用共享一次写入,避免旧请求的失败/成功回包覆盖最新状态。
 * 抽成工厂是为了让「跳转前刷盘」这条语义可测,而不必拉起真实 Electron 桥。
 */
export function createPersistQueue(save: SaveFn, delayMs = 250): PersistQueue {
  const pending = new Map<string, PendingWrite>();

  const flush = (key: string): Promise<boolean> => {
    const entry = pending.get(key);
    if (!entry) return Promise.resolve(true);
    pending.delete(key);
    return save(key, entry.value)
      .then((saved) => {
        entry.resolve(saved);
        return saved;
      })
      .catch(() => {
        entry.resolve(false);
        return false;
      });
  };

  return {
    write(key, value) {
      const previous = pending.get(key);
      if (previous) {
        clearTimeout(previous.timer);
        previous.value = value;
        previous.timer = setTimeout(() => void flush(key), delayMs);
        return previous.promise;
      }
      let resolve!: (saved: boolean) => void;
      const promise = new Promise<boolean>((done) => { resolve = done; });
      const entry = { value, promise, resolve } as PendingWrite;
      entry.timer = setTimeout(() => void flush(key), delayMs);
      pending.set(key, entry);
      return promise;
    },
    async flushAll() {
      const keys = [...pending.keys()];
      if (keys.length === 0) return true;
      let saved = true;
      for (const key of keys) {
        const entry = pending.get(key);
        if (entry) clearTimeout(entry.timer);
        if (!(await flush(key))) saved = false;
      }
      return saved;
    },
  };
}

let activeQueue: PersistQueue | null = null;

/**
 * 写盘去抖 + 返回真实保存结果。浏览器预览交给 localStorage 池,
 * 不走假 promise;桌面端的写入在跳转前必须 flushPersistedState。
 */
export const writePersistedState = (key: string, value: unknown): Promise<boolean> => {
  const bridge = desktop;
  if (bridge?.saveState) {
    activeQueue ??= createPersistQueue(bridge.saveState.bind(bridge) as SaveFn);
    return activeQueue.write(key, value);
  }
  if (typeof localStorage === 'undefined') return Promise.resolve(false);
  try {
    localStorage.setItem(`${LEGACY_PREFIX}${key}`, JSON.stringify(value));
    return Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
};

/** 立即落盘所有挂起写入:独立页面整页跳转前调用,否则最近工程/候选判断会丢 */
export const flushPersistedState = (): Promise<boolean> => activeQueue?.flushAll() ?? Promise.resolve(true);
