/**
 * 动效预设（W1 基建，供六页 W2 统一取用）
 * 全部走 framer-motion；时长对齐全站四档（反馈 ≤250ms）。
 * 组件里用 `useUiMotionPresets()` 取预设，`prefers-reduced-motion` 时自动降级为 opacity-only。
 */
import { useMemo } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { Transition, Variants } from 'framer-motion';

/* ---- 页面切换：opacity 0→1 + y 4→0，200ms easeOut（出场 120ms easeIn） ---- */
export const pageVariants: Variants = {
  hidden: { opacity: 0, y: 4, transition: { duration: 0.12, ease: 'easeIn' } },
  visible: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } },
};

export const pageVariantsReduced: Variants = {
  hidden: { opacity: 0, transition: { duration: 0.12 } },
  visible: { opacity: 1, transition: { duration: 0.15 } },
};

/* ---- 列表错峰：子项依次入场，间隔 30ms（自身无位移，降级不变） ---- */
export const listStagger: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.03 } },
};

/* ---- 进度插值：spring(stiffness 120 / damping 20)，降级为 150ms 线性小步 ---- */
export const progressSpring: Transition = { type: 'spring', stiffness: 120, damping: 20 };
export const progressTweenReduced: Transition = { duration: 0.15, ease: 'linear' };

/* ---- 弹层浮现：scale 0.96→1 + opacity，160ms easeOut ---- */
export const popOverlay: Variants = {
  hidden: { opacity: 0, scale: 0.96, transition: { duration: 0.12, ease: 'easeIn' } },
  visible: { opacity: 1, scale: 1, transition: { duration: 0.16, ease: 'easeOut' } },
};

export const popOverlayReduced: Variants = {
  hidden: { opacity: 0, transition: { duration: 0.12 } },
  visible: { opacity: 1, transition: { duration: 0.15 } },
};

export interface UiMotionPresets {
  pageVariants: Variants;
  listStagger: Variants;
  progressSpring: Transition;
  popOverlay: Variants;
}

/**
 * 运行时取预设：监听系统「减弱动态效果」，降级后的预设只剩 opacity。
 * 静态常量（上方四个导出）供纯数据场景使用；组件一律走这个 hook。
 */
export function useUiMotionPresets(): UiMotionPresets {
  const reduced = useReducedMotion() ?? false;
  return useMemo<UiMotionPresets>(
    () =>
      reduced
        ? {
            pageVariants: pageVariantsReduced,
            listStagger,
            progressSpring: progressTweenReduced,
            popOverlay: popOverlayReduced,
          }
        : { pageVariants, listStagger, progressSpring, popOverlay },
    [reduced]
  );
}
