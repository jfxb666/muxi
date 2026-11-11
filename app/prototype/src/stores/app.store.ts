import { create } from 'zustand';
import { buildTimelineCuts } from '../utils/cut-mapping';
import type { TimelineCut } from '../utils/cut-mapping';
import type { OffsetsFile, SpecDraftRow } from '../desktop/bridge';
import { desktop } from '../desktop/bridge';

/** 切点行类型由换算纯函数模块定义(产线真字段 + 展示投影),此处转发保持既有导入路径 */
export type { TimelineCut };

export type DemoStateMode = 'normal' | 'loading' | 'partial' | 'error' | 'modal';

export interface EndingSlot {
  id: string;
  name: string;
  subtitle: string;
  thumb: string;
  assignedTimelineCount: number;
  assignedNotice: string;
}

export interface SubtitleLine {
  id: string;
  ep: string;
  timecode: string;
  text: string;
  isHighlight: boolean;
}

interface AppStoreState {
  // Global View Navigation
  currentStep: 1 | 2 | 3;
  demoState: DemoStateMode;
  isSettingsOpen: boolean;
  isDraftModalOpen: boolean;

  // Screen 1 State
  hasMaterialSelected: boolean;
  hasEndingSelected: boolean;
  isPartialWarningExpanded: boolean;
  endingSlots: EndingSlot[];

  // 导入页 4 步向导
  importStep: 1 | 2 | 3 | 4;
  /** 历史模板/设计基准的二元档位,仅作状态兼容;素材画布与预览比例已改为实测,不受此限制 */
  canvasSize: '1280×720' | '854×480';
  copyrightConfirmed: boolean;

  // Screen 2 State
  understandProgress: number; // 12 of 50
  isUnderstandRunning: boolean;
  isManualPickMode: boolean; // false = auto, true = manual
  isStartWaveformOpen: boolean;
  isEndWaveformOpen: boolean;
  card1SelectedState: 'selected' | 'candidate';
  card2SelectedState: 'selected' | 'candidate';
  selectedEpisodeId: string;
  activeSubtitleId: string;
  subtitleLines: SubtitleLine[];

  // Screen 3 State
  isCutManualMode: boolean;
  timelineCuts: TimelineCut[];
  /** 剪辑页数据来源:none=未接产线(空态) / artifacts=已加载 M1 产物 */
  cutsSource: 'none' | 'artifacts';
  /** 未接原因(空态文案);null 时按「尚未运行产线」显示 */
  cutsNoneReason: string | null;
  /** 产线 result 统计,缺失给 null */
  totals: { timelines: number | null; minSeconds: number | null; maxSeconds: number | null };
  /** spec_draft.json 摘要 */
  draftInfo: {
    draftName: string | null;
    canvas: { width: number; height: number } | null;
    fps: number | null;
  } | null;
  /** offsets.json 文件表(播放器换算真实片源路径用) */
  offsetsFiles: OffsetsFile[];
  /** spec_draft.json 行(片尾段 expected_s 查询用) */
  specDraftRows: SpecDraftRow[];
  isDiagnosticExpanded: boolean;
  copiedNotice: string | null;

  /** 当前需要滚动并高亮的切点行 id（点击验收失败项 / 点「结尾唯一」时设置） */
  highlightRowId: string | null;
  /** 用于驱动一次性高亮的计数（变化即触发 2s 高亮动画） */
  highlightPulseKey: number;

  // Settings State
  settingsMaterialPath: string;
  settingsDraftPath: string;
  settingsJianyingVersion: string;
  settingsLogRetentionDays: number;
  aiTestStatus: 'idle' | 'testing' | 'success' | 'fail';
  aiTestMessage: string;
  aiModelListOpen: boolean;
  rolePickModel: string;
  roleCopyModel: string;
  roleSubtitleModel: string;

  // Actions
  setCurrentStep: (step: 1 | 2 | 3) => void;
  setDemoState: (mode: DemoStateMode) => void;
  toggleSettings: (open?: boolean) => void;
  toggleDraftModal: (open?: boolean) => void;
  togglePartialWarning: () => void;
  removeEndingSlot: (id: string) => void;
  setImportStep: (step: 1 | 2 | 3 | 4) => void;
  setCanvasSize: (size: '1280×720' | '854×480') => void;
  toggleCopyright: () => void;
  
  // Screen 2 Actions
  toggleUnderstandRunning: () => void;
  toggleManualPickMode: (isManual: boolean) => void;
  toggleWaveform: (target: 'start' | 'end') => void;
  toggleCardSelection: (card: 1 | 2) => void;
  selectSubtitle: (id: string) => void;
  selectEpisode: (epId: string) => void;

  // Screen 3 Actions
  toggleCutManualMode: (isManual: boolean) => void;
  toggleLockRow: (id: string) => void;
  /**
   * 拉取 M1 产线产物(desktop.pipelineArtifacts)并换算填充 timelineCuts/totals/draftInfo。
   * 成功 → cutsSource='artifacts';未运行/失败/无桌面桥 → cutsSource='none'(页面空态)。
   * 返回值供调用方知道加载结果。
   */
  loadFromArtifacts: () => Promise<{ ok: boolean; source: 'artifacts' | 'none' }>;
  toggleDiagnostic: (force?: boolean) => void;
  copyDiagnosticCode: (code: string) => void;
  flashRow: (rowId: string) => void;
  clearHighlightRow: () => void;
  
  // Settings Actions
  testAiConnection: (simulateFailure?: boolean) => void;
  fetchAiModels: () => void;
  setRoleModel: (role: 'pick' | 'copy' | 'sub', model: string) => void;
  /**
   * 回填设置抽屉展示值(真实 config + envcheck),cut/import 页挂载时调用。
   * 拿不到就保持「未检测/空」,不造默认路径。
   */
  loadSettingsInfo: () => Promise<void>;
}

export const useAppStore = create<AppStoreState>((set) => ({
  currentStep: 1,
  demoState: 'normal',
  isSettingsOpen: false,
  isDraftModalOpen: false,

  hasMaterialSelected: true,
  hasEndingSelected: true,
  isPartialWarningExpanded: true,
  // 片尾槽:真实数据来自片尾库「按目录导入」(library.store);导入页仅展示,不造默认槽
  endingSlots: [],

  importStep: 1,
  canvasSize: '1280×720',
  copyrightConfirmed: false,

  understandProgress: 0,
  isUnderstandRunning: false,
  isManualPickMode: false,
  isStartWaveformOpen: false,
  isEndWaveformOpen: false,
  card1SelectedState: 'selected',
  card2SelectedState: 'selected',
  selectedEpisodeId: '',
  activeSubtitleId: '',
  subtitleLines: [],

  isCutManualMode: false,
  timelineCuts: [],
  cutsSource: 'none',
  cutsNoneReason: null,
  totals: { timelines: null, minSeconds: null, maxSeconds: null },
  draftInfo: null,
  offsetsFiles: [],
  specDraftRows: [],
  isDiagnosticExpanded: true,
  copiedNotice: null,

  highlightRowId: null,
  highlightPulseKey: 0,

  // 设置抽屉展示值:初始空,loadSettingsInfo 时从真实 config/envcheck 回填
  settingsMaterialPath: '',
  settingsDraftPath: '',
  settingsJianyingVersion: '未检测',
  settingsLogRetentionDays: 7,
  aiTestStatus: 'idle',
  aiTestMessage: '',
  aiModelListOpen: false,
  rolePickModel: 'model-1',
  roleCopyModel: 'model-2',
  roleSubtitleModel: 'none',

  setCurrentStep: (step) => set({ currentStep: step }),
  setDemoState: (mode) =>
    set((state) => ({
      demoState: mode,
      isDraftModalOpen: mode === 'modal' ? true : state.isDraftModalOpen,
      isPartialWarningExpanded: mode === 'partial' ? true : state.isPartialWarningExpanded,
    })),
  toggleSettings: (open) => set((s) => ({ isSettingsOpen: open !== undefined ? open : !s.isSettingsOpen })),
  toggleDraftModal: (open) => set((s) => ({ isDraftModalOpen: open !== undefined ? open : !s.isDraftModalOpen })),
  togglePartialWarning: () => set((s) => ({ isPartialWarningExpanded: !s.isPartialWarningExpanded })),
  removeEndingSlot: (id) =>
    set((state) => {
      const next = state.endingSlots.filter((slot) => slot.id !== id);
      return { endingSlots: next };
    }),
  setImportStep: (step) => set({ importStep: step }),
  setCanvasSize: (size) => set({ canvasSize: size }),
  toggleCopyright: () => set((s) => ({ copyrightConfirmed: !s.copyrightConfirmed })),

  toggleUnderstandRunning: () => set((s) => ({ isUnderstandRunning: !s.isUnderstandRunning })),
  toggleManualPickMode: (isManual) => set({ isManualPickMode: isManual }),
  toggleWaveform: (target) =>
    set((s) => ({
      isStartWaveformOpen: target === 'start' ? !s.isStartWaveformOpen : s.isStartWaveformOpen,
      isEndWaveformOpen: target === 'end' ? !s.isEndWaveformOpen : s.isEndWaveformOpen,
    })),
  toggleCardSelection: (card) =>
    set((s) => ({
      card1SelectedState: card === 1 ? (s.card1SelectedState === 'selected' ? 'candidate' : 'selected') : s.card1SelectedState,
      card2SelectedState: card === 2 ? (s.card2SelectedState === 'selected' ? 'candidate' : 'selected') : s.card2SelectedState,
    })),
  selectSubtitle: (id) => set({ activeSubtitleId: id }),
  selectEpisode: (epId) => set({ selectedEpisodeId: epId }),

  toggleCutManualMode: (isManual) => set({ isCutManualMode: isManual }),
  toggleLockRow: (id) =>
    set((s) => ({
      timelineCuts: s.timelineCuts.map((cut) => (cut.id === id ? { ...cut, locked: !cut.locked } : cut)),
    })),
  loadFromArtifacts: async () => {
    const resetToNone = (reason: string) =>
      set({
        timelineCuts: [],
        cutsSource: 'none',
        cutsNoneReason: reason,
        totals: { timelines: null, minSeconds: null, maxSeconds: null },
        draftInfo: null,
        offsetsFiles: [],
        specDraftRows: [],
      });
    const bridge = desktop;
    if (!bridge?.pipelineArtifacts) {
      resetToNone('桌面桥不可用(浏览器直开)');
      return { ok: false, source: 'none' as const };
    }
    try {
      const arts = await bridge.pipelineArtifacts();
      if (!arts.ok) {
        resetToNone(arts.error || '尚未运行分析');
        return { ok: false, source: 'none' as const };
      }
      const files = arts.offsets?.files ?? [];
      const rows = arts.plan?.rows ?? [];
      const canvas = arts.specDraft?.canvas ?? null;
      set({
        timelineCuts: buildTimelineCuts(rows, files),
        cutsSource: 'artifacts',
        cutsNoneReason: null,
        totals: {
          timelines: arts.result?.timelines ?? null,
          minSeconds: arts.result?.minSeconds ?? null,
          maxSeconds: arts.result?.maxSeconds ?? null,
        },
        draftInfo: {
          draftName: arts.specDraft?.draft_name ?? null,
          canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
          fps: arts.specDraft?.fps ?? null,
        },
        offsetsFiles: files,
        specDraftRows: arts.specDraft?.rows ?? [],
      });
      return { ok: true, source: 'artifacts' as const };
    } catch {
      resetToNone('加载分析产物失败');
      return { ok: false, source: 'none' as const };
    }
  },
  toggleDiagnostic: (force?: boolean) =>
    set((s) => ({ isDiagnosticExpanded: force === undefined ? !s.isDiagnosticExpanded : force })),
  copyDiagnosticCode: (code) => {
    set({ copiedNotice: `已复制定位: ${code}` });
    setTimeout(() => {
      set({ copiedNotice: null });
    }, 2000);
  },
  flashRow: (rowId) =>
    set((s) => ({ highlightRowId: rowId, highlightPulseKey: s.highlightPulseKey + 1 })),
  clearHighlightRow: () => set({ highlightRowId: null }),

  testAiConnection: () => {
    // M2 无 AI 后端:如实告知,不模拟 HTTP 结果(cut/import 页设置抽屉同款)
    set({ aiTestStatus: 'fail', aiTestMessage: '未接:AI 模型连接测试未实现(分析为纯本地,无外部模型调用)' });
  },
  loadSettingsInfo: async () => {
    if (!desktop) return;
    try {
      const config = await desktop.getConfig();
      set({
        settingsMaterialPath: config.paths?.materialRoot || '未设置',
        settingsDraftPath: config.paths?.draftOutput || '未设置',
      });
      const env = await desktop.envCheck({});
      const jy = env.checks?.find((c) => c.id === 'jianying');
      if (jy) set({ settingsJianyingVersion: jy.detail });
    } catch {
      // 环境信息拿不到就保持「未检测」,不造值
    }
  },
  fetchAiModels: () => {
    set({ aiModelListOpen: true });
  },
  setRoleModel: (role, model) =>
    set((s) => ({
      rolePickModel: role === 'pick' ? model : s.rolePickModel,
      roleCopyModel: role === 'copy' ? model : s.roleCopyModel,
      roleSubtitleModel: role === 'sub' ? model : s.roleSubtitleModel,
    })),
}));
