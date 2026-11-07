import { create } from 'zustand';
import type { DemoStateMode, SubtitleLine } from './app.store';

export type { DemoStateMode };

/**
 * Page store for the 理解与选点屏 (understand) screen.
 *
 * Each screen of the three-step workflow compiles into its own page bundle, so this page owns its
 * interactive state here rather than in the shell store: shell state (step / demo view / settings
 * drawer / draft modal), the 理解 progress state, the auto-vs-manual pick mode, both candidate
 * cards and the subtitle timeline. Snapshot hydration happens through the runtime query-param
 * hydration in the zustand wrapper, so every visual branch below is snapshot-controllable.
 */
export interface UnderstandPageState {
  // Shell / global
  currentStep: 1 | 2 | 3;
  demoState: DemoStateMode;
  isSettingsOpen: boolean;
  isDraftModalOpen: boolean;

  // 理解进度
  understandProgress: number; // 12 / 50 集
  isUnderstandRunning: boolean;
  /** 本地停止标记：让「停止」在快照注入态的加载视图下也立即产生可见结果。 */
  isUnderstandStopped: boolean;
  /** 操作反馈提示（停止 / 重新挑选后展示，可手动关闭）。 */
  understandNotice: string;

  // 选点模式与双栏卡片
  isManualPickMode: boolean; // false = 自动挑选, true = 手动挑选
  isStartWaveformOpen: boolean;
  isEndWaveformOpen: boolean;
  card1SelectedState: 'selected' | 'candidate';
  card2SelectedState: 'selected' | 'candidate';

  // 台词时间轴
  selectedEpisodeId: string;
  activeSubtitleId: string;
  subtitleLines: SubtitleLine[];

  /** 未进入最终排片的集号（左侧集列表灰显） */
  unusedEpisodes: string[];
  /** 集列表筛选：'all' 全部 / 'used' 已用 / 'unused' 未用 */
  episodeFilter: 'all' | 'used' | 'unused';

  // 设置抽屉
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
  stopUnderstand: () => void;
  reunderstand: () => void;
  clearNotice: () => void;
  toggleManualPickMode: (isManual: boolean) => void;
  toggleWaveform: (target: 'start' | 'end') => void;
  toggleCardSelection: (card: 1 | 2) => void;
  selectSubtitle: (id: string) => void;
  selectEpisode: (epId: string) => void;
  setEpisodeFilter: (filter: 'all' | 'used' | 'unused') => void;
  resetPicks: () => void;
  testAiConnection: (simulateFailure?: boolean) => void;
  fetchAiModels: () => void;
  setRoleModel: (role: 'pick' | 'copy' | 'sub', model: string) => void;
}

const defaultSubtitleLines: SubtitleLine[] = [
  { id: 'sub-1', ep: 'E12', timecode: 'F02 @ 04.2s', text: '沈总，请自重，我们早就没有任何关系了。', isHighlight: false },
  { id: 'sub-2', ep: 'E12', timecode: 'F05 @ 08.1s', text: '当年若不是你弃我而去，又怎会有今天的局面？', isHighlight: false },
  { id: 'sub-3', ep: 'E12', timecode: 'F07 @ 12.5s', text: '你是我见过最倔强的人，但今天你走不出这扇门！', isHighlight: true },
  { id: 'sub-4', ep: 'E12', timecode: 'F11 @ 19.3s', text: '把协议签了，你名下的股份一分都不能少。', isHighlight: false },
  { id: 'sub-5', ep: 'E12', timecode: 'F18 @ 28.0s', text: '我最后再说一次，立刻把保安叫过来！', isHighlight: false },
  { id: 'sub-6', ep: 'E12', timecode: 'F24 @ 36.4s', text: '你以为顾老爷子还会像从前那样护着你吗？', isHighlight: false },
  { id: 'sub-7', ep: 'E12', timecode: 'F31 @ 44.8s', text: '今天不管谁来，这份合同都必须在这里生效！', isHighlight: false },
  { id: 'sub-8', ep: 'E12', timecode: 'F38 @ 54.1s', text: '再见了，这里本来就没有任何值得我留恋的东西。', isHighlight: true },
  { id: 'sub-9', ep: 'E12', timecode: 'F43 @ 61.2s', text: '明天九点，海城国际法庭我们不见不散。', isHighlight: false },
];

export const useUnderstandStore = create<UnderstandPageState>((set) => ({
  currentStep: 2,
  demoState: 'normal',
  isSettingsOpen: false,
  isDraftModalOpen: false,

  understandProgress: 12,
  isUnderstandRunning: false,
  isUnderstandStopped: false,
  understandNotice: '',

  isManualPickMode: false,
  isStartWaveformOpen: false,
  isEndWaveformOpen: false,
  card1SelectedState: 'selected',
  card2SelectedState: 'selected',

  selectedEpisodeId: 'E12',
  activeSubtitleId: 'sub-3',
  subtitleLines: defaultSubtitleLines,

  unusedEpisodes: ['E02', 'E07', 'E44'],
  episodeFilter: 'all',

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
      // 重新进入任一 demo 视图都清掉上一轮的本地停止标记，保证视图与开关一致
      isUnderstandStopped: mode === 'loading' ? false : state.isUnderstandStopped,
      understandNotice: '',
    })),
  toggleSettings: (open) =>
    set((s) => ({ isSettingsOpen: open !== undefined ? open : !s.isSettingsOpen })),
  toggleDraftModal: (open) =>
    set((s) => ({ isDraftModalOpen: open !== undefined ? open : !s.isDraftModalOpen })),

  /** 停止当前并发理解：退出加载视图、保留已完成集数并给出可见反馈。 */
  stopUnderstand: () =>
    set((s) => ({
      isUnderstandRunning: false,
      isUnderstandStopped: true,
      demoState: s.demoState === 'loading' ? 'normal' : s.demoState,
      understandNotice: `已停止并发理解，第 ${s.understandProgress}/50 集结果已保留`,
    })),
  reunderstand: () =>
    set({
      demoState: 'loading',
      isUnderstandRunning: true,
      isUnderstandStopped: false,
      understandNotice: '',
      understandProgress: 12,
    }),
  clearNotice: () => set({ understandNotice: '' }),

  toggleManualPickMode: (isManual) =>
    set({
      isManualPickMode: isManual,
      understandNotice: isManual
        ? '已切到手动挑选：可为精彩开头 / 最佳结尾指定「已选 / 候选」'
        : '已切回自动挑选：采用模型推荐结果',
    }),
  toggleWaveform: (target) =>
    set((s) => ({
      isStartWaveformOpen: target === 'start' ? !s.isStartWaveformOpen : s.isStartWaveformOpen,
      isEndWaveformOpen: target === 'end' ? !s.isEndWaveformOpen : s.isEndWaveformOpen,
    })),
  toggleCardSelection: (card) =>
    set((s) => {
      const nextCard1 =
        card === 1 ? (s.card1SelectedState === 'selected' ? 'candidate' : 'selected') : s.card1SelectedState;
      const nextCard2 =
        card === 2 ? (s.card2SelectedState === 'selected' ? 'candidate' : 'selected') : s.card2SelectedState;
      return {
        card1SelectedState: nextCard1,
        card2SelectedState: nextCard2,
        understandNotice:
          card === 1
            ? `精彩开头已标记为「${nextCard1 === 'selected' ? '已选' : '候选'}」`
            : `最佳结尾已标记为「${nextCard2 === 'selected' ? '已选' : '候选'}」`,
      };
    }),
  selectSubtitle: (id) => set({ activeSubtitleId: id }),
  selectEpisode: (epId) => set({ selectedEpisodeId: epId }),
  setEpisodeFilter: (filter) => set({ episodeFilter: filter }),

  /** 重新挑选：退出手动挑选、收起波形、两张卡片恢复自动推荐（已选）状态。 */
  resetPicks: () =>
    set((s) => ({
      isManualPickMode: false,
      isStartWaveformOpen: false,
      isEndWaveformOpen: false,
      card1SelectedState: 'selected',
      card2SelectedState: 'selected',
      activeSubtitleId: 'sub-3',
      demoState: s.demoState === 'loading' ? 'normal' : s.demoState,
      isUnderstandRunning: false,
      isUnderstandStopped: false,
      understandNotice: '已重新挑选：手动标记已清空，两台卡片回到模型推荐（已选）状态',
    })),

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
  fetchAiModels: () => set({ aiModelListOpen: true }),
  setRoleModel: (role, model) =>
    set((s) => ({
      rolePickModel: role === 'pick' ? model : s.rolePickModel,
      roleCopyModel: role === 'copy' ? model : s.roleCopyModel,
      roleSubtitleModel: role === 'sub' ? model : s.roleSubtitleModel,
    })),
}));
