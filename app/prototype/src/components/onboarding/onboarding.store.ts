/**
 * 首启向导的开关状态。是否自动弹由 OnboardingPanel 读持久化标记决定，
 * store 只负责「当前要不要显示」，所以开始页也能用 open() 重新打开。
 */
import { create } from 'zustand';

interface OnboardingState {
  isOpen: boolean;
  open: () => void;
  close: () => void;
}

export const useOnboardingStore = create<OnboardingState>((set) => ({
  isOpen: false,
  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
}));
