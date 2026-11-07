import { create } from 'zustand';

export type DemoStateMode = 'normal' | 'loading' | 'partial' | 'error' | 'modal';

export interface EndingSlot {
  id: string;
  name: string;
  subtitle: string;
  thumb: string;
  assignedTimelineCount: number;
  assignedNotice: string;
}

export interface TimelineCut {
  id: string;
  index: string;
  epRange: string;
  duration: string;
  startLine: string;
  endLine: string;
  endingId: string;
  endingName: string;
  status: 'ok' | 'warning';
  statusText?: string;
  locked: boolean;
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
  expandedAuditionRowId: string | null;
  activeEndingPopoverRowId: string | null;
  fineTuneOffsetSec: number;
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
  toggleAuditionRow: (id: string | null) => void;
  adjustOffset: (delta: number) => void;
  saveAudition: () => void;
  openEndingPopover: (rowId: string | null) => void;
  changeRowEnding: (rowId: string, endingId: string, endingName: string) => void;
  distributeEndingsEvenly: () => void;
  restoreEndingDistribution: () => void;
  toggleDiagnostic: (force?: boolean) => void;
  copyDiagnosticCode: (code: string) => void;
  swapRowHead: (id: string) => void;
  swapRowTail: (id: string) => void;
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

const defaultTimelineCuts: TimelineCut[] = [
  { id: 'T01', index: '01', epRange: 'F1–F4', duration: '04:23', startLine: '你是我见过最倔强的人，但今天你走不出这扇门。', endLine: '再见了，这里本来就没有任何值得我留恋的东西。', endingId: 'end-1', endingName: '片尾 1', status: 'ok', locked: false },
  { id: 'T02', index: '02', epRange: 'F5–F8', duration: '03:58', startLine: '我知道了，所有真相原来从一开始就是个谎言。', endLine: '等我回来，我要让所有人付出十倍代价。', endingId: 'end-2', endingName: '片尾 2', status: 'ok', locked: false },
  { id: 'T03', index: '03', epRange: 'F9–F11', duration: '03:45', startLine: '沈总，请自重，我们早就没有任何关系了。', endLine: '那就拭目以待，看明天到底是谁跪在地上求饶。', endingId: 'end-3', endingName: '片尾 3', status: 'ok', locked: true },
  { id: 'T04', index: '04', epRange: 'F12–F13', duration: '04:02', startLine: '这份亲子鉴定，你到底还要隐瞒全家族多久？', endLine: '把门锁死，今晚谁都不准离开大厅半步！', endingId: 'end-4', endingName: '片尾 4', status: 'ok', locked: false },
  { id: 'T05', index: '05', epRange: 'F14–F16', duration: '03:30', startLine: '别以为签了协议就能翻案，你还太嫩了。', endLine: '我手里的账本，足够让整个董事会连夜换人。', endingId: 'end-1', endingName: '片尾 1', status: 'ok', locked: false },
  { id: 'T06', index: '06', epRange: 'F17', duration: '03:11', startLine: '三年牢狱之灾，今天终于到了结清的日子。', endLine: '你根本不知道我背后站着的是何方神圣...', endingId: 'end-2', endingName: '片尾 2', status: 'warning', statusText: '结尾将切半句', locked: false },
  { id: 'T07', index: '07', epRange: 'F18–F20', duration: '04:15', startLine: '把婚戒摘下来，她不配戴我母亲传下的遗物。', endLine: '从今往后，海城再无顾氏集团立足之地！', endingId: 'end-3', endingName: '片尾 3', status: 'ok', locked: false },
  { id: 'T08', index: '08', epRange: 'F21–F24', duration: '03:50', startLine: '爸，您睁开眼看看，到底谁才是您的亲生骨肉！', endLine: '太迟了，救护车已经在楼下鸣笛了。', endingId: 'end-4', endingName: '片尾 4', status: 'ok', locked: false },
  { id: 'T09', index: '09', epRange: 'F25–F28', duration: '04:30', startLine: '谁敢动她一根手指，我让整座城陪葬。', endLine: '明天上午九点，民政局门口见。', endingId: 'end-1', endingName: '片尾 1', status: 'ok', locked: false },
  { id: 'T10', index: '10', epRange: 'F29–F32', duration: '03:40', startLine: '当年车祸的刹车线，明明是你亲手剪断的！', endLine: '证据早就烧光了，你拿什么告我？', endingId: 'end-2', endingName: '片尾 2', status: 'ok', locked: false },
  { id: 'T11', index: '11', epRange: 'F33–F36', duration: '04:05', startLine: '我给你最后三秒钟，交出公章或者跳下去。', endLine: '我认输，但你永远也别想得到她的真心。', endingId: 'end-3', endingName: '片尾 3', status: 'ok', locked: false },
  { id: 'T12', index: '12', epRange: 'F37–F40', duration: '03:52', startLine: '真千金回国第一天，所有财产全部冻结。', endLine: '好戏才刚刚开场，各位叔伯请坐稳了。', endingId: 'end-4', endingName: '片尾 4', status: 'ok', locked: false },
  { id: 'T13', index: '13', epRange: 'F41–F43', duration: '03:22', startLine: '原来你一直在演戏，骗了我整整十年！', endLine: '既然被你看穿了，那就没必要留活口了。', endingId: 'end-1', endingName: '片尾 1', status: 'warning', statusText: '声画轻微失步', locked: false },
  { id: 'T14', index: '14', epRange: 'F44–F47', duration: '04:10', startLine: '顾总，实验室样本匹配率是百分之九十九点九！', endLine: '立刻备车，封锁机场所有国际航线！', endingId: 'end-2', endingName: '片尾 2', status: 'ok', locked: false },
  { id: 'T15', index: '15', epRange: 'F48–F50', duration: '03:44', startLine: '只要你肯回头，顾家少夫人的位置永远是你的。', endLine: '覆水难收，今天我们就在这里做个彻底了断吧。', endingId: 'end-3', endingName: '片尾 3', status: 'warning', statusText: '转场黑帧0.2s', locked: false }
];

// Candidate pools used by the in-row 换头 / 换尾 quick-swap actions (Screen 3)
const altStartLines: string[] = [
  '你是我见过最倔强的人，但今天你走不出这扇门。',
  '当年若不是你弃我而去，又怎会有今天的局面？',
  '把协议签了，你名下的股份一分都不能少。',
  '我最后再说一次，立刻把保安叫过来！',
  '你以为顾老爷子还会像从前那样护着你吗？',
  '今天不管谁来，这份合同都必须在这里生效！',
];

const altEndLines: string[] = [
  '再见了，这里本来就没有任何值得我留恋的东西。',
  '等我回来，我要让所有人付出十倍代价。',
  '那就拭目以待，看明天到底是谁跪在地上求饶。',
  '把门锁死，今晚谁都不准离开大厅半步！',
  '我手里的账本，足够让整个董事会连夜换人。',
  '证据早就烧光了，你拿什么告我？',
];

const nextFromPool = (pool: string[], current: string): string => {
  const idx = pool.indexOf(current);
  return pool[(idx + 1) % pool.length] ?? pool[0];
};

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
  timelineCuts: defaultTimelineCuts,
  expandedAuditionRowId: null,
  activeEndingPopoverRowId: null,
  fineTuneOffsetSec: 0,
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
  toggleAuditionRow: (id) =>
    set((s) => ({
      expandedAuditionRowId: s.expandedAuditionRowId === id ? null : id,
      fineTuneOffsetSec: 0,
    })),
  adjustOffset: (delta) => set((s) => ({ fineTuneOffsetSec: Math.round((s.fineTuneOffsetSec + delta) * 10) / 10 })),
  saveAudition: () => set({ expandedAuditionRowId: null }),
  openEndingPopover: (rowId) => set({ activeEndingPopoverRowId: rowId }),
  changeRowEnding: (rowId, endingId, endingName) =>
    set((s) => ({
      timelineCuts: s.timelineCuts.map((cut) => (cut.id === rowId ? { ...cut, endingId, endingName } : cut)),
      activeEndingPopoverRowId: null,
    })),
  distributeEndingsEvenly: () =>
    set((s) => {
      const endings = s.endingSlots;
      if (endings.length === 0) return s;
      const updated = s.timelineCuts.map((cut, idx) => {
        const slot = endings[idx % endings.length];
        return { ...cut, endingId: slot.id, endingName: slot.name };
      });
      return { timelineCuts: updated, activeEndingPopoverRowId: null };
    }),
  restoreEndingDistribution: () =>
    set({
      timelineCuts: defaultTimelineCuts,
      activeEndingPopoverRowId: null,
    }),
  toggleDiagnostic: (force?: boolean) =>
    set((s) => ({ isDiagnosticExpanded: force === undefined ? !s.isDiagnosticExpanded : force })),
  copyDiagnosticCode: (code) => {
    set({ copiedNotice: `已复制定位: ${code}` });
    setTimeout(() => {
      set({ copiedNotice: null });
    }, 2000);
  },
  swapRowHead: (id) =>
    set((s) => ({
      timelineCuts: s.timelineCuts.map((cut) =>
        cut.id === id ? { ...cut, startLine: nextFromPool(altStartLines, cut.startLine) } : cut
      ),
      activeEndingPopoverRowId: null,
    })),
  swapRowTail: (id) =>
    set((s) => ({
      timelineCuts: s.timelineCuts.map((cut) =>
        cut.id === id ? { ...cut, endLine: nextFromPool(altEndLines, cut.endLine) } : cut
      ),
      activeEndingPopoverRowId: null,
    })),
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
