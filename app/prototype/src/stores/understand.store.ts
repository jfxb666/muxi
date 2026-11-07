import { create } from 'zustand';
import { desktop } from '../desktop/bridge';
import type { PipelineArtifacts } from '../desktop/bridge';
import { episodesOf, subsOfEpisode } from '../utils/transcript-mapping';

/** 产线产物加载态:none 初始 / loading 拉取中 / ready 已就绪(含 ok:false 的「未跑产线」) / error 拉取失败 */
export type UnderstandLoadStatus = 'none' | 'loading' | 'ready' | 'error';

/**
 * Page store for the 理解与选点屏 (understand) screen.
 *
 * M2 起页面数据全部来自 M1 产线产物(desktop.pipelineArtifacts):集列表/台词表/切点候选/
 * 句分布均为纯派生(utils/transcript-mapping.ts)。原 E12 固定 9 行演示台词、demoState
 * 演示态切换、假波形、假并发进度均已删除;置信度/剧情三段/高光候选等没有真数据的字段不造数。
 *
 * Each screen of the three-step workflow compiles into its own page bundle, so this page owns its
 * interactive state here rather than in the shell store. Snapshot hydration happens through the
 * runtime query-param hydration in the zustand wrapper, so every field below is snapshot-controllable.
 */
export interface UnderstandPageState {
  // Shell / global
  currentStep: 1 | 2 | 3;
  isSettingsOpen: boolean;

  // 产线产物(M1 结果)
  artifacts: PipelineArtifacts | null;
  loadStatus: UnderstandLoadStatus;
  /** loadStatus === 'error' 时的中文文案(桌面壳未接 / IPC 抛错) */
  loadError: string;

  // 台词时间轴
  /** 选中的集 = offsets.files[].n 的十进制字符串 */
  selectedEpisodeId: string;
  activeSubtitleId: string;
  /** 集列表筛选:'all' 全部 / 'used' 已用 / 'unused' 未用 */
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
  toggleSettings: (open?: boolean) => void;
  /** 挂载/手动刷新时调 desktop.pipelineArtifacts:写入 artifacts 并校正默认选中集 */
  loadFromArtifacts: () => Promise<void>;
  selectSubtitle: (id: string) => void;
  selectEpisode: (epId: string) => void;
  setEpisodeFilter: (filter: 'all' | 'used' | 'unused') => void;
  testAiConnection: (simulateFailure?: boolean) => void;
  fetchAiModels: () => void;
  setRoleModel: (role: 'pick' | 'copy' | 'sub', model: string) => void;
}

export const useUnderstandStore = create<UnderstandPageState>((set, get) => ({
  currentStep: 2,
  isSettingsOpen: false,

  artifacts: null,
  loadStatus: 'none',
  loadError: '',

  selectedEpisodeId: '',
  activeSubtitleId: '',
  episodeFilter: 'all',

  // 设置抽屉展示值:初始为空/未检测,loadFromArtifacts 时从真实 config/envcheck 回填(不造默认路径)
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
  toggleSettings: (open) =>
    set((s) => ({ isSettingsOpen: open !== undefined ? open : !s.isSettingsOpen })),

  loadFromArtifacts: async () => {
    if (get().loadStatus === 'loading') return;
    if (!desktop) {
      // 浏览器直开:window.desktop 不存在,产物只能来自桌面壳
      set({
        artifacts: null,
        loadStatus: 'error',
        loadError: '未接:需桌面应用——理解页数据来自本机产线产物,浏览器直开无法读取',
      });
      return;
    }
    set({ loadStatus: 'loading', loadError: '' });
    try {
      const artifacts = await desktop.pipelineArtifacts();
      // 默认选中集:保留仍在集列表里的选择;否则优先第一个有字幕的集,再退回第一个集
      const episodes = episodesOf(artifacts);
      const fallback =
        episodes.find((ep) => subsOfEpisode(artifacts, ep.n).length > 0) ?? episodes[0];
      // 设置抽屉的路径/版本展示值:从真实配置与环境检测回填,拿不到就保持「未检测」
      let settingsPatch: Partial<UnderstandPageState> = {};
      try {
        const config = await desktop.getConfig();
        settingsPatch = {
          settingsMaterialPath: config.paths?.materialRoot || '未设置',
          settingsDraftPath: config.paths?.draftOutput || '未设置',
        };
        const env = await desktop.envCheck({});
        const jy = env.checks?.find((c) => c.id === 'jianying');
        if (jy) settingsPatch.settingsJianyingVersion = jy.detail;
      } catch {
        // 环境检测失败不影响产物加载,展示值保持初始
      }
      set((s) => ({
        artifacts,
        loadStatus: 'ready',
        loadError: '',
        selectedEpisodeId:
          s.selectedEpisodeId !== '' && episodes.some((ep) => String(ep.n) === s.selectedEpisodeId)
            ? s.selectedEpisodeId
            : fallback
              ? String(fallback.n)
              : '',
        activeSubtitleId: '',
        ...settingsPatch,
      }));
    } catch (err) {
      set({
        loadStatus: 'error',
        loadError: `读取产线产物失败:${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },

  selectSubtitle: (id) => set({ activeSubtitleId: id }),
  selectEpisode: (epId) => set({ selectedEpisodeId: epId, activeSubtitleId: '' }),
  setEpisodeFilter: (filter) => set({ episodeFilter: filter }),

  testAiConnection: () => {
    // M2 无 AI 后端,连接测试未实现:如实告知,不模拟 HTTP 结果
    set({ aiTestStatus: 'fail', aiTestMessage: '未接:AI 模型连接测试未实现(产线为纯本地,无外部模型调用)' });
  },
  fetchAiModels: () => set({ aiModelListOpen: true }),
  setRoleModel: (role, model) =>
    set((s) => ({
      rolePickModel: role === 'pick' ? model : s.rolePickModel,
      roleCopyModel: role === 'copy' ? model : s.roleCopyModel,
      roleSubtitleModel: role === 'sub' ? model : s.roleSubtitleModel,
    })),
}));
