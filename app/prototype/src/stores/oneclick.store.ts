/**
 * 工作台单页局部态:三段阶段 + 当前工程标识。
 *
 * 工程作用域的局部态(切工程必须清空的全部字段)统一放在 INITIAL_PROJECT_STATE;
 * 后续任务扩展字段时只改这一处:阶段 2 的点与旁白(Task 4)、预估结果(Task 5)、
 * 阶段 3 勾选与导出态(Task 6),resetProjectState / loadProject 自动整体回填,
 * 保证选新剧 / 换演示集后旧工程的点、预览、导出态全部清空。
 */
import { create } from 'zustand';
import type { AiPoint, ComboEstimateResult, MaterialTagsResult } from '../desktop/bridge';
import { demoTagsFor, type AiAnalyzeBatches, type DemoDataset } from '../utils/oneclick-material';

/** 三段阶段:1 导入与规则 → 2 识别与打点 → 3 成片预览与导出 */
export type OneclickStage = 1 | 2 | 3;

/** 工程作用域局部态:字段加进 INITIAL_PROJECT_STATE 即被 reset/load 整体覆盖 */
interface OneclickProjectState {
  stage: OneclickStage;
  /** 分集网格数据源:真实 material-tags 聚合,或演示集渲染态;null = 未导入 / 加载中 */
  tags: MaterialTagsResult | null;
  /** 非空 = 网格为演示数据(Task 3 渲染态演示,不参与预估与真实分析) */
  demoId: string;
  /** AI 语义分析进行中(按钮转圈,防重复触发) */
  analyzing: boolean;
  /** 最近一次 ai-analyze 结果:增量三态提示与「分析剩余 M 批」的数据来源 */
  analyzeResult: AiAnalyzeBatches | null;
  /** 阶段 2 点级工作集:真实工程 = getAiPoints / 点级 IPC 回传;演示集恒空(不落盘) */
  points: AiPoint[];
  /** 时间轴当前集号(1 起;0 = 未选) */
  activeEpisode: number;
  /** 打点工具:时间轴空白点击按该类型加默认 span 点 */
  markType: AiPoint['type'];
  /** 点详情当前选中 point_id('' = 未选) */
  selectedPointId: string;
  /** F4 实时预估结果(comboEstimate + paramOverrides 防抖回传);null = 尚未预估 */
  estimate: ComboEstimateResult | null;
  /** 预估请求进行中(防抖触发后置位,回包清零) */
  estimateBusy: boolean;
  /** 右栏参数改动缓存:未落盘,仅喂给 comboEstimate({overrides});显式保存后清空 */
  paramOverrides: Record<string, unknown>;
  /** AI 识别配置模态开关(阶段 2 右栏入口) */
  aiModalOpen: boolean;
}

const INITIAL_PROJECT_STATE: OneclickProjectState = {
  stage: 1,
  tags: null,
  demoId: '',
  analyzing: false,
  analyzeResult: null,
  points: [],
  activeEpisode: 0,
  markType: 'highlight',
  selectedPointId: '',
  estimate: null,
  estimateBusy: false,
  paramOverrides: {},
  aiModalOpen: false,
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
  /** 分集网格数据到达(materialTags 返回或演示集渲染态) */
  setTags: (tags: MaterialTagsResult | null) => void;
  /** 切入演示集:剧名 / 真实示例路径 / 渲染态网格一次写入,旧工程态整体回填 */
  applyDemo: (demo: DemoDataset, materialDir: string) => void;
  setAnalyzing: (analyzing: boolean) => void;
  setAnalyzeResult: (analyzeResult: AiAnalyzeBatches | null) => void;
  /** 点级列表整体写入(getAiPoints / 点级 IPC 回传;演示集不写) */
  setPoints: (points: AiPoint[]) => void;
  /** 切集:清空选中,保留打点工具 */
  setActiveEpisode: (activeEpisode: number) => void;
  setMarkType: (markType: AiPoint['type']) => void;
  setSelectedPoint: (selectedPointId: string) => void;
  /** F4 预估结果写入(ParamPanel 防抖回传) */
  setEstimate: (estimate: ComboEstimateResult | null) => void;
  setEstimateBusy: (estimateBusy: boolean) => void;
  /** 右栏参数改动缓存整体替换(未落盘,仅喂实时预估) */
  setParamOverrides: (paramOverrides: Record<string, unknown>) => void;
  setAiModalOpen: (aiModalOpen: boolean) => void;
}

export const useOneclickStore = create<OneclickStoreState>((set) => ({
  ...INITIAL_PROJECT_STATE,
  ...INITIAL_IDENTITY,
  setStage: (stage) => set({ stage }),
  loadProject: (materialDir, projectName) =>
    set({ ...INITIAL_PROJECT_STATE, projectName, materialDir }),
  resetProjectState: () => set({ ...INITIAL_PROJECT_STATE, ...INITIAL_IDENTITY }),
  setTags: (tags) => set({ tags }),
  applyDemo: (demo, materialDir) =>
    set({
      ...INITIAL_PROJECT_STATE,
      projectName: demo.name,
      materialDir,
      demoId: demo.id,
      tags: demoTagsFor(demo),
    }),
  setAnalyzing: (analyzing) => set({ analyzing }),
  setAnalyzeResult: (analyzeResult) => set({ analyzeResult }),
  setPoints: (points) => set({ points }),
  setActiveEpisode: (activeEpisode) => set({ activeEpisode, selectedPointId: '' }),
  setMarkType: (markType) => set({ markType }),
  setSelectedPoint: (selectedPointId) => set({ selectedPointId }),
  setEstimate: (estimate) => set({ estimate }),
  setEstimateBusy: (estimateBusy) => set({ estimateBusy }),
  setParamOverrides: (paramOverrides) => set({ paramOverrides }),
  setAiModalOpen: (aiModalOpen) => set({ aiModalOpen }),
}));
