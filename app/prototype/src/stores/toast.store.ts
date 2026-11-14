import { create } from 'zustand';

/** Toast 语气：info 中性提示 / success 成功 / error 失败（红色边框强调） */
export type ToastTone = 'info' | 'success' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastState {
  toasts: ToastItem[];
  /** 入队一条 toast，返回 id；默认 3s 自动消失，超上限挤掉最旧的；同消息短窗口内去重 */
  push: (message: string, tone?: ToastTone) => number;
  /** 手动移除一条 */
  dismiss: (id: number) => void;
}

const TOAST_DURATION_MS = 3000;
const TOAST_MAX = 3;
/** 同一消息在此窗口内重复 push 视为去重 */
const TOAST_DEDUPE_MS = 800;

let nextId = 1;
/** message -> 最近一次 push 的时间戳，用于短窗口去重 */
const recentByMessage = new Map<string, number>();

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],

  push: (message, tone = 'info') => {
    const now = Date.now();
    const lastAt = recentByMessage.get(message);
    if (lastAt !== undefined && now - lastAt < TOAST_DEDUPE_MS) {
      // 同消息短窗口内连发只保留一条：刷新既有条目的自动消失计时
      const existing = useToastStore.getState().toasts.find((item) => item.message === message);
      if (existing) {
        setTimeout(() => useToastStore.getState().dismiss(existing.id), TOAST_DURATION_MS);
        return existing.id;
      }
    }
    recentByMessage.set(message, now);
    const item: ToastItem = { id: nextId++, message, tone };
    set((state) => {
      const merged = [...state.toasts, item];
      return { toasts: merged.length > TOAST_MAX ? merged.slice(merged.length - TOAST_MAX) : merged };
    });
    setTimeout(() => useToastStore.getState().dismiss(item.id), TOAST_DURATION_MS);
    return item.id;
  },

  dismiss: (id) =>
    set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) })),
}));

/** 供任意上下文（store/工具函数/组件）发 toast 的统一入口 */
export const pushToast = (message: string, tone: ToastTone = 'info') =>
  useToastStore.getState().push(message, tone);
