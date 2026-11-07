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

const pending = new Map<string, ReturnType<typeof setTimeout>>();

export const writePersistedState = (key: string, value: unknown) => {
  const bridge = desktop;
  if (bridge?.saveState) {
    const previous = pending.get(key);
    if (previous) clearTimeout(previous);
    pending.set(
      key,
      setTimeout(() => {
        pending.delete(key);
        void bridge.saveState(key, value);
      }, 250),
    );
    return;
  }
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${LEGACY_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // 配额满（模板缩略图是 data URL）时静默放弃，不影响页面交互
  }
};
