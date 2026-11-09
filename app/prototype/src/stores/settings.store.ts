import { create } from 'zustand';
import { desktop, type DesktopFfmpegStatus, type EpisodeEntry } from '../desktop/bridge';
import { readPersistedState, writePersistedState } from '../core/desktop-state';

export type AiProtocol =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'azure'
  | 'ollama'
  | 'lmstudio'
  | 'custom';
/** 连接测试真实调用桌面端 /models；成功/失败都带回具体原因与在线模型列表 */
export type TestOutcome = 'idle' | 'testing' | 'success' | 'fail';
export type ModelStatus = 'connected' | 'untested' | 'failed';
export type ModelPurpose = 'schedule' | 'text' | 'highlight' | 'plot' | 'none';
export type EndingsAllocation = 'auto' | 'manual';
export type SettingsSection = 'base' | 'models' | 'roles';

export interface ModelConfig {
  id: string;
  /** 显示名 / 模型名，如 GPT-4o */
  name: string;
  protocol: AiProtocol;
  /** 接口地址 */
  baseUrl: string;
  /** 只显示前 4 后 4 位，如 sk-p****9kL */
  apiKeyMasked: string;
  modelId: string;
  status: ModelStatus;
  isDefault: boolean;
  /** 排片规划 / 文本处理 / 未绑定 */
  purpose: ModelPurpose;
}

/**
 * 设置页（settings）专属 store：基础环境 / AI 模型 / 用途与输出三分区。
 * 默认值自带真实可读内容，无需任何副作用即可完整渲染（快照可逐字段注入覆盖）。
 */
export interface SettingsPageState {
  section: SettingsSection;

  materialPath: string;
  jianyingVersion: 'pro' | 'capcut';
  logRetentionDays: number;
  endingAllocation: EndingsAllocation;
  outputDir: string;
  draftNamePattern: string;

  models: ModelConfig[];
  editingModelId: string | null;
  testOutcome: TestOutcome;
  testMessage: string;
  modelListOpen: boolean;
  /** 端点 /models 真实返回的模型名，替换原写死的示例列表 */
  endpointModels: string[];

  notice: string;
  /** 输出目录可写校验（输入后去抖检查，失败给原因与下一步） */
  writeCheck: 'idle' | 'checking' | 'ok' | 'error';

  /** 主进程探测到的 ffmpeg / ffprobe；null = 尚未探测（浏览器预览） */
  ffmpeg: DesktopFfmpegStatus | null;
  ffmpegBusy: boolean;
  /** 素材目录列出的分集文件（主进程 fs 读取） */
  episodes: EpisodeEntry[];
  episodeProbe: {
    state: 'idle' | 'listing' | 'probing' | 'done' | 'error';
    message: string;
    percent: number;
    total: number;
  };

  setSection: (section: SettingsSection) => void;
  verifyOutputDir: () => void;
  refreshFfmpeg: () => Promise<void>;
  chooseFfmpegPath: () => Promise<void>;
  /** 清除手动指定的 ffmpeg 路径,回退 PATH 自动探测(desktop.setFfmpegPath('')) */
  clearFfmpegPath: () => Promise<void>;
  probeMaterial: () => Promise<void>;
  startEditModel: (id: string | null) => void;
  addModel: () => void;
  updateModel: (id: string, patch: Partial<ModelConfig>) => void;
  removeModel: (id: string) => void;
  setDefaultModel: (id: string) => void;
  fetchModelList: () => Promise<void>;
  testConnection: () => Promise<void>;
  setEndingAllocation: (value: EndingsAllocation) => void;
  setOutputDir: (value: string) => void;
  setDraftNamePattern: (value: string) => void;
  setJianyingVersion: (value: 'pro' | 'capcut') => void;
  setLogRetentionDays: (days: number) => void;
  browsePath: (label: string, current: string) => void;
  clearNotice: () => void;
}

const defaultModels: ModelConfig[] = [
  {
    id: 'model-gpt-4o',
    name: 'GPT-4o',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKeyMasked: 'sk-p****9kL',
    modelId: 'gpt-4o-2024-08-06',
    status: 'untested',
    isDefault: true,
    purpose: 'schedule',
  },
  {
    id: 'model-qwen-vl',
    name: 'Qwen-VL',
    protocol: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    apiKeyMasked: '本地免密',
    modelId: 'qwen2-vl:7b',
    status: 'untested',
    isDefault: false,
    purpose: 'text',
  },
];

interface PersistedSettings {
  materialPath?: string;
  outputDir?: string;
  jianyingVersion?: 'pro' | 'capcut';
  logRetentionDays?: number;
  endingAllocation?: EndingsAllocation;
  draftNamePattern?: string;
}

/** 桌面端：config.json 里的设置优先；浏览器预览：localStorage 降级；都没有就用演示默认值 */
const persistedSettings = readPersistedState<PersistedSettings>('settings', {});
const desktopPaths = desktop?.initialConfig?.paths;

export const useSettingsStore = create<SettingsPageState>((set, get) => ({
  section: 'base',

  materialPath: persistedSettings.materialPath || desktopPaths?.materialRoot || '',
  jianyingVersion: persistedSettings.jianyingVersion ?? 'pro',
  logRetentionDays: persistedSettings.logRetentionDays ?? 7,
  endingAllocation: persistedSettings.endingAllocation ?? 'auto',
  outputDir: persistedSettings.outputDir || desktopPaths?.draftOutput || '',
  draftNamePattern: persistedSettings.draftNamePattern ?? '短剧切片_{date}_v{n}',

  models: defaultModels,
  editingModelId: null,
  testOutcome: 'idle',
  testMessage: '',
  modelListOpen: false,
  endpointModels: [],

  notice: '',
  writeCheck: 'idle',

  ffmpeg: null,
  ffmpegBusy: false,
  episodes: [],
  episodeProbe: { state: 'idle', message: '', percent: 0, total: 0 },

  setSection: (section) => set({ section }),

  verifyOutputDir: () => {
    const dir = get().outputDir.trim();
    if (!desktop?.checkDirectory) {
      set({ writeCheck: 'checking' });
      setTimeout(() => {
        const ok = /^[A-Za-z]:\\/.test(dir) && !/[<>|?*]/.test(dir);
        set({
          writeCheck: ok ? 'ok' : 'error',
          notice: ok
            ? '输出草稿目录可写，已通过校验'
            : '该目录不可写（E-7001）。请选择本地磁盘上的已有文件夹，或检查写权限。',
        });
      }, 500);
      return;
    }
    set({ writeCheck: 'checking' });
    void desktop.checkDirectory(dir, { writable: true }).then((result) => {
      set({
        writeCheck: result.ok ? 'ok' : 'error',
        notice: result.ok
          ? '输出草稿目录可读可写，已通过校验（本轮不写入草稿）'
          : `该目录不可写：${result.error}。请选择本地磁盘上的已有文件夹，或检查写权限。`,
      });
    });
  },

  refreshFfmpeg: async () => {
    if (!desktop?.ffmpegStatus) return;
    set({ ffmpegBusy: true });
    try {
      const status = await desktop.ffmpegStatus();
      set({
        ffmpeg: status,
        ffmpegBusy: false,
        notice: status.ready
          ? `已检测到 ${status.ffmpeg.version || 'ffmpeg'} · ${status.source === 'manual' ? '手动指定' : 'PATH 探测'}`
          : '未检测到 ffmpeg / ffprobe，请安装后重试，或手动指定 ffmpeg 路径',
      });
    } catch (error) {
      set({ ffmpegBusy: false, notice: `ffmpeg 探测失败：${String(error)}` });
    }
  },

  chooseFfmpegPath: async () => {
    if (!desktop?.pickFile || !desktop.setFfmpegPath) return;
    const picked = await desktop.pickFile({
      title: '选择 ffmpeg 可执行文件',
      filters:
        desktop.platform === 'win32'
          ? [{ name: 'ffmpeg.exe', extensions: ['exe'] }]
          : [{ name: '可执行文件', extensions: ['*'] }],
    });
    if (picked.canceled || !picked.path) return;
    set({ ffmpegBusy: true });
    const result = await desktop.setFfmpegPath(picked.path);
    set({
      ffmpegBusy: false,
      ffmpeg: result.status,
      notice: result.ok
        ? `已记录 ffmpeg 路径：${picked.path}`
        : `${result.error || '该路径不可用'}（已回退到 PATH 探测）`,
    });
  },

  clearFfmpegPath: async () => {
    if (!desktop?.setFfmpegPath) return;
    set({ ffmpegBusy: true });
    // 传空串 = 清除手动路径并回退 PATH 探测;主进程立即重新探测,status 直接可用于回显
    const result = await desktop.setFfmpegPath('');
    set({
      ffmpegBusy: false,
      ffmpeg: result.status,
      notice: result.ok
        ? '已清除手动指定路径，恢复 PATH 自动探测'
        : `${result.error || '清除失败'}（仍保留原探测结果）`,
    });
  },

  probeMaterial: async () => {
    const dir = get().materialPath.trim();
    if (!desktop?.probeDirectory) {
      set({
        episodeProbe: { state: 'error', message: '浏览器预览不提供本地文件探测，请用桌面版', percent: 0, total: 0 },
      });
      return;
    }
    if (!dir) {
      set({
        episodeProbe: { state: 'error', message: '请先选择素材根目录', percent: 0, total: 0 },
        episodes: [],
      });
      return;
    }

    set({
      episodeProbe: { state: 'listing', message: '正在列出分集文件…', percent: 0, total: 0 },
    });

    const result = await desktop.probeDirectory(dir);
    if (!result.ok) {
      set({
        episodes: [],
        episodeProbe: { state: 'error', message: result.error || '目录读取失败', percent: 0, total: 0 },
      });
      return;
    }

    const failed = (result.probes || []).filter((probe) => !probe.ok).length;
    set({
      episodes: result.episodes,
      episodeProbe: {
        state: failed > 0 ? 'error' : 'done',
        message: `探测完成：${result.episodes.length} 个分集${failed > 0 ? `，${failed} 个读取失败` : ''}`,
        percent: 100,
        total: result.episodes.length,
      },
    });
  },


  startEditModel: (id) =>
    set((state) => ({
      editingModelId: id,
      modelListOpen: state.editingModelId === id ? state.modelListOpen : false,
      testOutcome: state.editingModelId === id ? state.testOutcome : 'idle',
      testMessage: state.editingModelId === id ? state.testMessage : '',
    })),

  addModel: () =>
    set((state) => {
      const seq = state.models.length + 1;
      const id = `model-custom-${seq}-${Date.now().toString(36)}`;
      const created: ModelConfig = {
        id,
        name: `新模型 ${seq}`,
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKeyMasked: '',
        modelId: '',
        status: 'untested',
        isDefault: false,
        purpose: 'none',
      };
      return {
        models: [...state.models, created],
        editingModelId: id,
        modelListOpen: false,
        testOutcome: 'idle',
        testMessage: '',
        notice: `已新增模型槽位「${created.name}」，请补全接口地址与模型名`,
      };
    }),

  updateModel: (id, patch) =>
    set((state) => ({
      models: state.models.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    })),

  removeModel: (id) =>
    set((state) => {
      const target = state.models.find((m) => m.id === id);
      const rest = state.models.filter((m) => m.id !== id);
      const needNewDefault = target?.isDefault === true && rest.length > 0;
      return {
        models: needNewDefault
          ? rest.map((m, i) => (i === 0 ? { ...m, isDefault: true } : m))
          : rest,
        editingModelId: state.editingModelId === id ? null : state.editingModelId,
        testOutcome: state.editingModelId === id ? 'idle' : state.testOutcome,
        testMessage: state.editingModelId === id ? '' : state.testMessage,
        notice: target ? `已移除模型「${target.name}」` : '已移除该模型配置',
      };
    }),

  setDefaultModel: (id) =>
    set((state) => {
      const target = state.models.find((m) => m.id === id);
      return {
        models: state.models.map((m) => ({ ...m, isDefault: m.id === id })),
        notice: target ? `已将「${target.name}」设为默认模型` : '已更新默认模型',
      };
    }),

  fetchModelList: async () => {
    set({ modelListOpen: true, notice: '正在拉取该端点的模型列表…' });
    if (!desktop?.llmTest) {
      set({ endpointModels: [], notice: '浏览器预览无法拉取模型列表，请在桌面应用内运行。' });
      return;
    }
    const state = get();
    const model = state.models.find((m) => m.id === state.editingModelId) || state.models[0];
    try {
      const res = await desktop.llmTest({ baseUrl: model?.baseUrl, modelId: model?.modelId });
      set({
        endpointModels: res.models,
        notice: res.ok ? `已拉取在线模型列表（${res.models.length} 个）` : res.message,
      });
    } catch (error) {
      set({ endpointModels: [], notice: `拉取模型列表失败：${String((error as Error)?.message || error)}` });
    }
  },

  testConnection: async () => {
    set({ testOutcome: 'testing', testMessage: '' });
    if (!desktop?.llmTest) {
      set({ testOutcome: 'fail', testMessage: '浏览器预览无法测试连接，请在桌面应用内运行。' });
      return;
    }
    const state = get();
    const model = state.models.find((m) => m.id === state.editingModelId) || state.models[0];
    try {
      const res = await desktop.llmTest({ baseUrl: model?.baseUrl, modelId: model?.modelId });
      set({
        testOutcome: res.ok ? 'success' : 'fail',
        testMessage: res.message,
        endpointModels: res.models,
        notice: res.message,
      });
    } catch (error) {
      set({ testOutcome: 'fail', testMessage: `连接测试异常：${String((error as Error)?.message || error)}` });
    }
  },

  setEndingAllocation: (value) => set({ endingAllocation: value }),
  setOutputDir: (value) => set({ outputDir: value }),
  setDraftNamePattern: (value) => set({ draftNamePattern: value }),
  setJianyingVersion: (value) => set({ jianyingVersion: value }),
  setLogRetentionDays: (days) => set({ logRetentionDays: days }),
  browsePath: (label, current) => {
    if (!desktop?.pickDirectory) {
      set({ notice: `浏览器预览不提供系统目录选择：${label} → ${current}` });
      return;
    }
    void (async () => {
      const picked = await desktop.pickDirectory({
        title: `选择${label}`,
        defaultPath: current || undefined,
      });
      if (picked.canceled || !picked.path) return;
      if (label === '素材根目录') {
        set({ materialPath: picked.path, notice: `已选择素材根目录：${picked.path}` });
        void desktop.setConfig({ paths: { materialRoot: picked.path } });
        void get().probeMaterial();
      } else {
        set({
          outputDir: picked.path,
          writeCheck: 'idle',
          notice: `已选择输出草稿目录：${picked.path}`,
        });
        void desktop.setConfig({ paths: { draftOutput: picked.path } });
        get().verifyOutputDir();
      }
    })();
  },
  clearNotice: () => set({ notice: '' }),
}));

/** 主进程推来的长任务进度（探测分集 / ffprobe）：UI 由事件驱动，不靠前端定时器假装 */
if (desktop?.onProgress) {
  desktop.onProgress((event) => {
    if (event.task !== 'probe-directory') return;
    useSettingsStore.setState((state) => {
      // 只接管「本页发起」的那次探测，避免其他调用方的事件串改这里的进度
      if (state.episodeProbe.state !== 'listing' && state.episodeProbe.state !== 'probing') {
        return state;
      }
      return {
        episodeProbe: {
          ...state.episodeProbe,
          state: event.phase === 'done' ? 'done' : event.phase === 'error' ? 'error' : 'probing',
          percent: event.percent,
          total: event.total ?? state.episodeProbe.total,
          message:
            event.phase === 'done'
              ? state.episodeProbe.message || `探测完成：${event.total ?? 0} 个分集`
              : `正在探测 ${event.current ?? 0}/${event.total ?? 0}：${event.file ?? ''}`,
        },
      };
    });
  });
}

/** 基础分区配置落盘：桌面端进 userData/config.json，浏览器预览退化为 localStorage */
useSettingsStore.subscribe((state) => {
  writePersistedState('settings', {
    materialPath: state.materialPath,
    outputDir: state.outputDir,
    jianyingVersion: state.jianyingVersion,
    logRetentionDays: state.logRetentionDays,
    endingAllocation: state.endingAllocation,
    draftNamePattern: state.draftNamePattern,
  } satisfies PersistedSettings);
});
