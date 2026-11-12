/**
 * 工作台单页局部态:三段阶段 + 当前工程标识。
 *
 * 工程作用域的局部态(切工程必须清空的全部字段)统一放在 INITIAL_PROJECT_STATE;
 * 后续任务扩展字段时只改这一处:阶段 2 的点与旁白(Task 4)、预估结果(Task 5)、
 * 阶段 3 勾选与导出态(Task 6),resetProjectState / loadProject 自动整体回填,
 * 保证选新剧 / 换演示集后旧工程的点、预览、导出态全部清空。
 */
import { create } from 'zustand';

/** 三段阶段:1 导入与规则 → 2 识别与打点 → 3 成片预览与导出 */
export type OneclickStage = 1 | 2 | 3;

/** 工程作用域局部态:字段加进 INITIAL_PROJECT_STATE 即被 reset/load 整体覆盖 */
interface OneclickProjectState {
  stage: OneclickStage;
}

const INITIAL_PROJECT_STATE: OneclickProjectState = {
  stage: 1,
};

/** 工程标识:选中素材目录时由 loadProject 一次写入 */
const INITIAL_IDENTITY = {
  projectName: '',
  materialDir: '',
} as const;

export interface OneclickStoreState extends OneclickProjectState {
  projectName: string;
  materialDir: string;
  setStage: (stage: OneclickStage) => void;
  /** 选定工程:记录素材目录与剧名,并回填工程作用域全部局部态 */
  loadProject: (materialDir: string, projectName: string) => void;
  /** 清空工程作用域全部局部态(点/预估/勾选/导出):切工程或换演示集前调用 */
  resetProjectState: () => void;
}

export const useOneclickStore = create<OneclickStoreState>((set) => ({
  ...INITIAL_PROJECT_STATE,
  ...INITIAL_IDENTITY,
  setStage: (stage) => set({ stage }),
  loadProject: (materialDir, projectName) =>
    set({ ...INITIAL_PROJECT_STATE, projectName, materialDir }),
  resetProjectState: () => set({ ...INITIAL_PROJECT_STATE, ...INITIAL_IDENTITY }),
}));
