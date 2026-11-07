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
  addEndingSlot: () => void;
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
}

const defaultEndings: EndingSlot[] = [
  {
    id: 'end-1',
    name: '片尾 1',
    subtitle: '反转留钩子',
    thumb: 'https://images.unsplash.com/photo-1736262709302-63248af6b05e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
    assignedTimelineCount: 4,
    assignedNotice: '已用于第 1、2、3、4 条'
  },
  {
    id: 'end-2',
    name: '片尾 2',
    subtitle: '热血打脸高燃',
    thumb: 'https://images.unsplash.com/photo-1574027418597-ae941baf6b61?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
    assignedTimelineCount: 4,
    assignedNotice: '已用于第 5、6、7、8 条'
  },
  {
    id: 'end-3',
    name: '片尾 3',
    subtitle: '虐心情感告白',
    thumb: 'https://images.unsplash.com/photo-1622930416314-028272dc1650?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
    assignedTimelineCount: 4,
    assignedNotice: '已用于第 9、10、11、12 条'
  },
  {
    id: 'end-4',
    name: '片尾 4',
    subtitle: '全剧完结高光',
    thumb: 'https://images.unsplash.com/photo-1676427790486-9e27c941e94b?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
    assignedTimelineCount: 3,
    assignedNotice: '已用于第 13、14、15 条'
  }
];

const defaultSubtitles: SubtitleLine[] = [
  { id: 'sub-1', ep: 'E12', timecode: 'F02 @ 04.2s', text: '沈总，请自重，我们早就没有任何关系了。', isHighlight: false },
  { id: 'sub-2', ep: 'E12', timecode: 'F05 @ 08.1s', text: '当年若不是你弃我而去，又怎会有今天的局面？', isHighlight: false },
  { id: 'sub-3', ep: 'E12', timecode: 'F07 @ 12.5s', text: '你是我见过最倔强的人，但今天你走不出这扇门！', isHighlight: true },
  { id: 'sub-4', ep: 'E12', timecode: 'F11 @ 19.3s', text: '把协议签了，你名下的股份一分都不能少。', isHighlight: false },
  { id: 'sub-5', ep: 'E12', timecode: 'F18 @ 28.0s', text: '我最后再说一次，立刻把保安叫过来！', isHighlight: false },
  { id: 'sub-6', ep: 'E12', timecode: 'F24 @ 36.4s', text: '你以为顾老爷子还会像从前那样护着你吗？', isHighlight: false },
  { id: 'sub-7', ep: 'E12', timecode: 'F31 @ 44.8s', text: '今天不管谁来，这份合同都必须在这里生效！', isHighlight: false },
  { id: 'sub-8', ep: 'E12', timecode: 'F38 @ 54.1s', text: '再见了，这里本来就没有任何值得我留恋的东西。', isHighlight: true },
  { id: 'sub-9', ep: 'E12', timecode: 'F43 @ 61.2s', text: '明天九点，海城国际法庭我们不见不散。', isHighlight: false }
];

export const useAppStore = create<AppStoreState>((set) => ({
  currentStep: 1,
  demoState: 'normal',
  isSettingsOpen: false,
  isDraftModalOpen: false,

  hasMaterialSelected: true,
  hasEndingSelected: true,
  isPartialWarningExpanded: true,
  endingSlots: defaultEndings,

  importStep: 1,
  canvasSize: '1280×720',
  copyrightConfirmed: false,

  understandProgress: 12,
  isUnderstandRunning: false,
  isManualPickMode: false,
  isStartWaveformOpen: false,
  isEndWaveformOpen: false,
  card1SelectedState: 'selected',
  card2SelectedState: 'selected',
  selectedEpisodeId: 'E12',
  activeSubtitleId: 'sub-3',
  subtitleLines: defaultSubtitles,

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

  settingsMaterialPath: 'D:\\Dramas\\RawAssets\\真假千金归来',
  settingsDraftPath: 'D:\\JianYingPro\\Projects\\Drafts',
  settingsJianyingVersion: '专业版 6.2.0',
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
  addEndingSlot: () =>
    set((state) => {
      const count = state.endingSlots.length + 1;
      const newSlot: EndingSlot = {
        id: `end-${count}`,
        name: `片尾 ${count}`,
        subtitle: '新增自定片尾',
        thumb: 'https://images.unsplash.com/photo-1714201623945-0079e2150240?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
        assignedTimelineCount: 2,
        assignedNotice: `自动平衡分配`,
      };
      return { endingSlots: [...state.endingSlots, newSlot] };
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
        resetToNone(arts.error || '尚未运行产线');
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
      resetToNone('加载产线产物失败');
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

  testAiConnection: (simulateFailure = false) => {
    set({ aiTestStatus: 'testing', aiTestMessage: '正在发送心跳与鉴权验证包...' });
    setTimeout(() => {
      if (simulateFailure) {
        set({
          aiTestStatus: 'fail',
          aiTestMessage: 'HTTP 401 | 鉴权失败，请检查 API Key 权限或模型配额',
        });
      } else {
        set({
          aiTestStatus: 'success',
          aiTestMessage: 'HTTP 200 | 延迟 312ms | 返回："你好，我是智能剧目切片大模型，准备就绪"',
        });
      }
    }, 700);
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
