import { create } from 'zustand';

/**
 * AI 工作台 store。
 *
 * M1/M2 产线只输出机制级排条(plan.tsv),内容级 AI——高光候选 / 剧情三段 / 高光旁白——
 * 均未实现:原演示用的固定候选(DEFAULT_CANDIDATES)、剧情三段示例(PLOT_STAGES)、
 * 旁白句式模板与假批次进度已全部删除,没有真数据的字段不造数。
 * 占位文案「未接:内容级分析未做(M3/M4 视需求)」由 ai-workbench.tsx 渲染。
 */
export interface AiWorkbenchState {
  open: boolean;
  /** 兼容剪辑页读取:内容级批次未接,恒为 false */
  batchRunning: boolean;
  setOpen: (open: boolean) => void;
}

export const useAiStore = create<AiWorkbenchState>((set) => ({
  open: false,
  batchRunning: false,
  setOpen: (open) => set({ open }),
}));
