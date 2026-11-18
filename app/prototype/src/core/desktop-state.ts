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

interface PendingWrite {
  timer: ReturnType<typeof setTimeout>;
  value: unknown;
  promise: Promise<boolean>;
  resolve: (saved: boolean) => void;
}

const pending = new Map<string, PendingWrite>();

/**
 * 去抖写入并返回真实保存结果。同一 key 的连续调用共享一次写入，
 * 避免旧请求的失败/成功回包覆盖最新状态。
 */
export const writePersistedState = (key: string, value: unknown): Promise<boolean> => {
  const bridge = desktop;
  if (bridge?.saveState) {
    const previous = pending.get(key);
    if (previous) {
      clearTimeout(previous.timer);
      previous.value = value;
      previous.timer = setTimeout(() => flushPendingWrite(key, bridge.saveState.bind(bridge)), 250);
      return previous.promise;
    }

    let resolve!: (saved: boolean) => void;
    const promise = new Promise<boolean>((done) => { resolve = done; });
    const entry = { value, promise, resolve } as PendingWrite;
    entry.timer = setTimeout(() => flushPendingWrite(key, bridge.saveState.bind(bridge)), 250);
    pending.set(key, entry);
    return promise;
  }
  if (typeof localStorage === 'undefined') return Promise.resolve(false);
  try {
    localStorage.setItem(`${LEGACY_PREFIX}${key}`, JSON.stringify(value));
    return Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
};

function flushPendingWrite(key: string, save: (key: string, value: unknown) => Promise<boolean>) {
  const entry = pending.get(key);
  if (!entry) return;
  pending.delete(key);
  void save(key, entry.value).then(entry.resolve).catch(() => entry.resolve(false));
}
