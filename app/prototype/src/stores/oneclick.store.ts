/**
 * 工作台单页局部态:三段阶段 + 当前工程标识。
 *
 * 工程作用域的局部态(切工程必须清空的全部字段)统一放在 INITIAL_PROJECT_STATE;
 * 后续任务扩展字段时只改这一处:阶段 2 的点与旁白(Task 4)、预估结果(Task 5)、
 * 阶段 3 勾选与导出态(Task 6),resetProjectState / loadProject 自动整体回填,
 * 保证选新剧 / 换演示集后旧工程的点、预览、导出态全部清空。
 */
import { create } from 'zustand';
import type {
  AiPoint,
  ComboEstimateResult,
  DesktopPipelineResult,
  MaterialTagsResult,
} from '../desktop/bridge';
import { desktop } from '../desktop/bridge';
import type { OneclickRunStage } from '../utils/oneclick-compose';
import { createPointSync, pointEditGuardMessage, type PointSync } from '../utils/oneclick-points';
import { demoTagsFor, type AiAnalyzeBatches, type DemoDataset } from '../utils/oneclick-material';
import { generateVariants, pickEndings, pickOpenings } from '../utils/variant-factory';
import { pushToast } from './toast.store';

/** 五步阶段(v5):1 素材导入 → 2 AI 识别 → 3 高光预览 → 4 组合预览 → 5 导出设置 */
export type OneclickStage = 1 | 2 | 3 | 4 | 5;

/** 工程作用域局部态:字段加进 INITIAL_PROJECT_STATE 即被 reset/load 整体覆盖 */
interface OneclickProjectState {
  stage: OneclickStage;
  /** 分集网格数据源:真实 material-tags 聚合,或演示集渲染态;null = 未导入 / 加载中 */
  tags: MaterialTagsResult | null;
  /** 非空 = 网格为演示数据(Task 3 渲染态演示,不参与预估与真实分析) */
  demoId: string;
  /** AI 语义分析进行中(按钮转圈,防重复触发) */
  analyzing: boolean;
  /** AI 分析批次进度(desktop:progress task='ai-analyze' 回传;null = 未在跑) */
  analyzeProgress: { current: number; total: number; percent: number } | null;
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
  /** 阶段 3 勾选的预估组合序号(combo.no) */
  selection: number[];
  /** 作品名称模板(可含命名 token;空白时组件回落工程名) */
  exportName: string;
  /** 「自动解决命名重复」开关 */
  nameDedupe: boolean;
  /** 草稿库已占用作品名(命名去重避让来源) */
  usedDraftNames: string[];
  /** 片尾库已导入的片尾文件路径(ready 条目;导出区 hasEnding 数据源) */
  endingFiles: string[];
  /** 生成运行态:idle → running → done/error;取消回到 idle */
  runPhase: OneclickRunPhase;
  /** 运行中五阶段(探测/OCR/AI 标记/组合/建稿);null = 尚未进入 */
  runStage: OneclickRunStage | null;
  /** 生成进度(0-100)与 current/total */
  runPercent: number;
  runCurrent: number;
  runTotal: number;
  /** 最近一次产线结果(草稿路径/警告/失败阶段);取消后保留供提示 */
  runResult: DesktopPipelineResult | null;
  /** v5:组合网格搜索词(匹配序号/分集区间/旁白) */
  composeSearch: string;
  /** v5:结尾类型筛选(全部 / 钩子结尾 / 原片结尾) */
  composeFilter: ComposeFilter;
  /** v5:四种排序 */
  composeSort: ComposeSort;
  /** v5:拖拽排序后的组合序号顺序(仅记录移动过的,其余按默认) */
  composeOrder: number[];
  /** 挂起一次识别触发:跨页跳转时先落旗,②识别页挂载后消费(替代 setTimeout 事件竞速) */
  pendingAnalyze: boolean;
  /** v5:组合网格撤销栈(上限 20) */
  composeUndo: ComposeUndoEntry[];
  /** 打点撤销栈(上限 20):add/update/remove 每次成功都留一步 */
  pointUndo: PointUndoEntry[];
  /** v5:模拟播放进行中(×20 帧走完自动清) */
  composePlaying: boolean;
  composePlayIndex: number;
  /** v5:? 快捷键帮助模态 */
  helpOpen: boolean;
  /** v5:预览色相偏移,收敛 ±25 度 */
  previewHue: number;
  /** v5:快捷键命令通道(seq 自增驱动组件 effect 重放) */
  shortcutCmd: { kind: ShortcutCmdKind; seq: number };
}

/** 生成运行态 */
export type OneclickRunPhase = 'idle' | 'running' | 'done' | 'error';

/** v5:成片网格结尾类型筛选;W3.2 增「变体」(variantLabel 非空) */
export type ComposeFilter = 'all' | 'hook' | 'original' | 'variant';
/** v5:成片网格四种排序;W2.4 增梯队排序(冲量优先) */
export type ComposeSort = 'default' | 'duration-desc' | 'episode-asc' | 'episode-desc' | 'tier';
/** v5:快捷键命令(页面捕获层 emit → 时间轴组件消费) */
export type ShortcutCmdKind = 'none' | 'add-highlight' | 'add-hook' | 'delete-point';
/** v5:成片网格撤销条目(移除所选 / 拖拽排序的前一状态) */
export type ComposeUndoEntry =
  | { kind: 'order'; prev: number[] }
  | { kind: 'selection'; prev: number[] };

/** 打点撤销条目类型由纯函数层导出(本文件 re-export 保持旧引用可用) */
export type { PointUndoEntry } from '../utils/oneclick-points';
import type { PointUndoEntry } from '../utils/oneclick-points';

/** 撤销栈上限(移除所选与拖拽排序共用,溢出丢最旧) */
const COMPOSE_UNDO_LIMIT = 20;
/** 打点撤销栈上限 */
const POINT_UNDO_LIMIT = 20;

const INITIAL_PROJECT_STATE: OneclickProjectState = {
  stage: 1,
  tags: null,
  demoId: '',
  analyzing: false,
  analyzeProgress: null,
  analyzeResult: null,
  points: [],
  activeEpisode: 0,
  markType: 'highlight',
  selectedPointId: '',
  estimate: null,
  estimateBusy: false,
  paramOverrides: {},
  selection: [],
  exportName: '',
  nameDedupe: true,
  usedDraftNames: [],
  endingFiles: [],
  runPhase: 'idle',
  runStage: null,
  runPercent: 0,
  runCurrent: 0,
  runTotal: 0,
  runResult: null,
  composeSearch: '',
  composeFilter: 'all',
  composeSort: 'default',
  composeOrder: [],
  pendingAnalyze: false,
  composeUndo: [],
  pointUndo: [],
  composePlaying: false,
  composePlayIndex: 0,
  helpOpen: false,
  previewHue: 0,
  shortcutCmd: { kind: 'none', seq: 0 },
};

/** 工程标识:选中素材目录时由 loadProject 一次写入 */
const INITIAL_IDENTITY = {
  projectName: '',
  materialDir: '',
} as const;

/**
 * 撤销操作的用户提示：直接进全局 toast.store（W1.1 统一通道），
 * 由桌面壳挂载的 <Toast/> 渲染；非浏览器环境由 store 内部吞掉。
 */
const pushUndoToast = (message: string) => {
  pushToast(message);
};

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
  /** AI 分析批次进度写入(null = 清空) */
  setAnalyzeProgress: (progress: { current: number; total: number; percent: number } | null) => void;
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
  /** 阶段 3 勾选集整体写入(combo.no) */
  setSelection: (selection: number[]) => void;
  /** W3.2 变体工厂:以所选(或第一条)组合为基底,钩子点×3开头×2结尾批量生成变体并入导出队列 */
  addVariants: () => void;
  setExportName: (exportName: string) => void;
  setNameDedupe: (nameDedupe: boolean) => void;
  /** 草稿库已占用名写入(draftInspect 回传;用于命名去重) */
  setUsedDraftNames: (usedDraftNames: string[]) => void;
  setEndingFiles: (endingFiles: string[]) => void;
  setRunPhase: (runPhase: OneclickRunPhase) => void;
  /** 生成进度写入(五阶段 + 百分比 + current/total) */
  setRunProgress: (
    runStage: OneclickRunStage | null,
    runPercent: number,
    runCurrent?: number,
    runTotal?: number,
  ) => void;
  /** 产线结果写入(成功/失败/取消同一入口) */
  setRunResult: (runResult: DesktopPipelineResult | null) => void;
  /** v5:组合网格搜索/筛选/排序视图态 */
  setComposeSearch: (composeSearch: string) => void;
  setComposeFilter: (composeFilter: ComposeFilter) => void;
  setComposeSort: (composeSort: ComposeSort) => void;
  /** v5:拖拽排序结果写入;undo 非空时入撤销栈 */
  setComposeOrder: (composeOrder: number[], undo?: ComposeUndoEntry) => void;
  /** 挂起识别触发旗:置位/消费复位 */
  setPendingAnalyze: (pendingAnalyze: boolean) => void;
  /** v5:撤销栈入栈(上限 20,溢出丢最旧) */
  pushComposeUndo: (entry: ComposeUndoEntry) => void;
  /** v5:弹出栈顶恢复(移除所选 → 恢复勾选;拖拽排序 → 恢复顺序) */
  undoCompose: () => void;
  /** 打点撤销栈入栈(上限 20,溢出丢最旧) */
  pushPointUndo: (entry: PointUndoEntry) => void;
  /** 撤销最近一次打点改动(删除→恢复原点;新增→再删除;修改→回写原值);走点级 IPC 乐观提交 */
  undoPointEdit: () => void;
  setComposePlaying: (composePlaying: boolean) => void;
  setComposePlayIndex: (composePlayIndex: number) => void;
  setHelpOpen: (helpOpen: boolean) => void;
  /** v5:预览色相偏移,收敛 ±25 度 */
  setPreviewHue: (previewHue: number) => void;
  /** v5:发出快捷键命令(seq 自增驱动时间轴 effect) */
  emitShortcutCmd: (kind: ShortcutCmdKind) => void;
}

export const useOneclickStore = create<OneclickStoreState>((set, get) => ({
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
  setAnalyzeProgress: (analyzeProgress) => set({ analyzeProgress }),
  setAnalyzeResult: (analyzeResult) => set({ analyzeResult }),
  setPoints: (points) => set({ points }),
  setActiveEpisode: (activeEpisode) => set({ activeEpisode, selectedPointId: '' }),
  setMarkType: (markType) => set({ markType }),
  setSelectedPoint: (selectedPointId) => set({ selectedPointId }),
  setEstimate: (estimate) => set({ estimate }),
  setEstimateBusy: (estimateBusy) => set({ estimateBusy }),
  setParamOverrides: (paramOverrides) => set({ paramOverrides }),
  setSelection: (selection) => set({ selection }),
  addVariants: () => {
    const state = get();
    const combos = state.estimate?.combos ?? [];
    if (combos.length === 0) {
      pushToast('还没有组合,先在高光预览完成打点');
      return;
    }
    // 基底:勾选优先,否则取网格第一条(与「预览所选」同一口径)
    const base = combos.find((item) => state.selection.includes(item.no)) ?? combos[0];
    // 候选点:只从当前工程已落盘的钩子点取;不足 3×2 时按现有强度分补位
    const openings = pickOpenings(state.points);
    const endings = pickEndings(state.points);
    if (openings.length === 0 || endings.length === 0) {
      pushToast('钩子点不足:回高光预览多标几个钩子再生成变体');
      return;
    }
    const variants = generateVariants({ base, openings, endings, existing: combos });
    if (variants.length === 0) {
      pushToast('没有可新增的变体:候选时序与现有组合重复');
      return;
    }
    // 变体并入导出队列:estimate.combos 追加 + 勾选集同步(旧勾选保留,入撤销栈可撤销)
    const prevSelection = state.selection;
    set((current) => ({
      estimate: current.estimate
        ? { ...current.estimate, combos: [...current.estimate.combos, ...variants] }
        : current.estimate,
      selection: [...prevSelection, ...variants.map((item) => item.no)],
      composeUndo:
        current.composeUndo.length < COMPOSE_UNDO_LIMIT
          ? [...current.composeUndo, { kind: 'selection', prev: prevSelection }]
          : [...current.composeUndo.slice(1), { kind: 'selection', prev: prevSelection }],
    }));
    pushToast(`已生成 ${variants.length} 个变体并入导出队列`, 'success');
  },
  setExportName: (exportName) => set({ exportName }),
  setNameDedupe: (nameDedupe) => set({ nameDedupe }),
  setUsedDraftNames: (usedDraftNames) => set({ usedDraftNames }),
  setEndingFiles: (endingFiles) => set({ endingFiles }),
  setRunPhase: (runPhase) => set({ runPhase }),
  setRunProgress: (runStage, runPercent, runCurrent = 0, runTotal = 0) =>
    set({ runStage, runPercent, runCurrent, runTotal }),
  setRunResult: (runResult) => set({ runResult }),
  setComposeSearch: (composeSearch) => set({ composeSearch }),
  setComposeFilter: (composeFilter) => set({ composeFilter }),
  setComposeSort: (composeSort) => set({ composeSort }),
  setPendingAnalyze: (pendingAnalyze) => set({ pendingAnalyze }),
  setComposeOrder: (composeOrder, undo) =>
    set((state) => ({
      composeOrder,
      composeUndo:
        undo && state.composeUndo.length < COMPOSE_UNDO_LIMIT
          ? [...state.composeUndo, undo]
          : state.composeUndo,
    })),
  pushComposeUndo: (entry) =>
    set((state) => ({
      composeUndo:
        state.composeUndo.length < COMPOSE_UNDO_LIMIT
          ? [...state.composeUndo, entry]
          : [...state.composeUndo.slice(1), entry],
    })),
  undoCompose: () =>
    set((state) => {
      const top = state.composeUndo[state.composeUndo.length - 1];
      if (!top) return state;
      const composeUndo = state.composeUndo.slice(0, -1);
      return top.kind === 'order'
        ? { composeOrder: top.prev, composeUndo }
        : { selection: top.prev, composeUndo };
    }),
  pushPointUndo: (entry) =>
    set((state) => ({
      pointUndo:
        state.pointUndo.length < POINT_UNDO_LIMIT
          ? [...state.pointUndo, entry]
          : [...state.pointUndo.slice(1), entry],
    })),
  undoPointEdit: () => {
    const state = get();
    // P10:撤销同样过生成锁——演示数据/识别或合成进行中不许写穿
    const blocked = pointEditGuardMessage(state);
    if (blocked) {
      set({ helpOpen: false });
      pushUndoToast(blocked);
      return;
    }
    const top = state.pointUndo[state.pointUndo.length - 1];
    if (!top) {
      pushUndoToast('没有可撤销的打点操作');
      return;
    }
    if (!desktop?.aiPointsUpsert || !desktop.aiPointsDelete) {
      pushUndoToast('桌面端不可用,撤销需在应用内操作');
      return;
    }
    const sync: PointSync = createPointSync(desktop, {
      getPoints: () => get().points,
      setPoints: (points) => set({ points }),
      toast: (message) => pushUndoToast(message),
    });
    // 先出栈再执行:撤销期间的失败回滚由 sync 自己负责,不重复入栈
    set((prev) => ({ pointUndo: prev.pointUndo.slice(0, -1) }));
    void (async () => {
      if (top.kind === 'delete') {
        // 恢复被删的点(整点 upsert,保留原 point_id 与编号)
        const result = await desktop.aiPointsUpsert!(top.prev);
        if (result.ok && result.points) set({ points: result.points });
        else pushUndoToast(result.error ? `撤销失败:${result.error}` : '撤销失败,请刷新后重试');
        return;
      }
      if (!top.prev) {
        // 撤销一次新增 → 再删掉这个点
        const result = await desktop.aiPointsDelete!(top.pointId);
        if (result.ok && result.points) set({ points: result.points });
        else pushUndoToast(result.error ? `撤销失败:${result.error}` : '撤销失败,请刷新后重试');
        return;
      }
      // 撤销一次修改 → 回写改动前的值(乐观提交,失败回滚 + toast)
      const ok = await sync.update(top.pointId, top.prev);
      if (ok) pushUndoToast('已撤销上次打点修改');
    })();
  },
  setComposePlaying: (composePlaying) => set({ composePlaying }),
  setComposePlayIndex: (composePlayIndex) => set({ composePlayIndex }),
  setHelpOpen: (helpOpen) => set({ helpOpen }),
  setPreviewHue: (previewHue) => set({ previewHue: Math.max(-25, Math.min(25, previewHue)) }),
  emitShortcutCmd: (kind) =>
    set((state) => ({ shortcutCmd: { kind, seq: state.shortcutCmd.seq + 1 } })),
}));