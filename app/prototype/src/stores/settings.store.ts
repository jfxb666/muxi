import { create } from 'zustand';
import { desktop, type DesktopFfmpegStatus, type EpisodeEntry } from '../desktop/bridge';
import { readPersistedState, writePersistedState } from '../core/desktop-state';

/** 设置页三层：新手只放「选预设 + 三个目录」，常用放会改结果的东西，高级是全部技术参数 */
export type SettingsLayer = 'novice' | 'daily' | 'expert';
export type EndingsAllocation = 'auto' | 'manual';

export interface SettingsPageState {
  layer: SettingsLayer;

  materialPath: string;
  endingPath: string;
  outputDir: string;
  jianyingVersion: 'pro' | 'capcut';
  logRetentionDays: number;
  endingAllocation: EndingsAllocation;
  draftNamePattern: string;

  notice: string;
  /** 输出目录是否可写（失败时给白话原因，不暴露错误码） */
  writeCheck: 'idle' | 'checking' | 'ok' | 'error';

  /** 主进程探测到的 ffmpeg / ffprobe；null = 尚未探测（浏览器预览） */
  ffmpeg: DesktopFfmpegStatus | null;
  ffmpegBusy: boolean;
  episodes: EpisodeEntry[];
  episodeProbe: {
    state: 'idle' | 'listing' | 'probing' | 'done' | 'error';
    message: string;
    percent: number;
    total: number;
  };

  setLayer: (layer: SettingsLayer) => void;
  setMaterialPath: (value: string) => void;
  setEndingPath: (value: string) => void;
  setOutputDir: (value: string) => void;
  setDraftNamePattern: (value: string) => void;
  setJianyingVersion: (value: 'pro' | 'capcut') => void;
  setLogRetentionDays: (days: number) => void;
  setEndingAllocation: (value: EndingsAllocation) => void;
  verifyOutputDir: () => void;
  refreshFfmpeg: () => Promise<void>;
  chooseFfmpegPath: () => Promise<void>;
  clearFfmpegPath: () => Promise<void>;
  probeMaterial: () => Promise<void>;
  /** label 用界面上的白话名：素材目录 / 片尾目录 / 草稿输出目录 */
  browsePath: (label: string, current: string) => void;
  clearNotice: () => void;
}

interface PersistedSettings {
  layer?: SettingsLayer;
  materialPath?: string;
  endingPath?: string;
  outputDir?: string;
  jianyingVersion?: 'pro' | 'capcut';
  logRetentionDays?: number;
  endingAllocation?: EndingsAllocation;
  draftNamePattern?: string;
}

/** 桌面端：config.json 里的设置优先；浏览器预览：localStorage 降级；都没有就留空让用户选 */
const persistedSettings = readPersistedState<PersistedSettings>('settings', {});
const desktopPaths = desktop?.initialConfig?.paths;

const isMaterialLabel = (label: string) => label.indexOf('素材') >= 0;

export const useSettingsStore = create<SettingsPageState>((set, get) => ({
  layer: persistedSettings.layer ?? 'novice',

  materialPath: persistedSettings.materialPath || desktopPaths?.materialRoot || '',
  endingPath: persistedSettings.endingPath || desktopPaths?.endingRoot || '',
  jianyingVersion: persistedSettings.jianyingVersion ?? 'pro',
  logRetentionDays: persistedSettings.logRetentionDays ?? 7,
  endingAllocation: persistedSettings.endingAllocation ?? 'auto',
  outputDir: persistedSettings.outputDir || desktopPaths?.draftOutput || '',
  draftNamePattern: persistedSettings.draftNamePattern ?? '短剧切片_{date}_v{n}',

  notice: '',
  writeCheck: 'idle',

  ffmpeg: null,
  ffmpegBusy: false,
  episodes: [],
  episodeProbe: { state: 'idle', message: '', percent: 0, total: 0 },

  setLayer: (layer) => set({ layer }),
  setMaterialPath: (value) => set({ materialPath: value }),
  setEndingPath: (value) => set({ endingPath: value }),
  setOutputDir: (value) => set({ outputDir: value, writeCheck: 'idle' }),
  setDraftNamePattern: (value) => set({ draftNamePattern: value }),
  setJianyingVersion: (value) => set({ jianyingVersion: value }),
  setLogRetentionDays: (days) => set({ logRetentionDays: days }),
  setEndingAllocation: (value) => set({ endingAllocation: value }),

  verifyOutputDir: () => {
    const dir = get().outputDir.trim();
    if (!dir) {
      set({ writeCheck: 'error', notice: '还没选草稿输出目录：生成的草稿需要有地方放。' });
      return;
    }
    const blockedHint =
      '这个文件夹没法写入（可能被系统保护，或没有写权限）。换一个自己建的文件夹就好，比如「文档」里的目录。';
    if (!desktop?.checkDirectory) {
      set({ writeCheck: 'checking' });
      setTimeout(() => {
        const ok = /^[A-Za-z]:\\/.test(dir) && !/[<>|?*]/.test(dir);
        set({ writeCheck: ok ? 'ok' : 'error', notice: ok ? '这个文件夹可以写入，生成的草稿会放在这里。' : blockedHint });
      }, 400);
      return;
    }
    set({ writeCheck: 'checking' });
    void desktop.checkDirectory(dir, { writable: true }).then((result) => {
      if (result.ok) {
        set({ writeCheck: 'ok', notice: '这个文件夹可以写入，生成的草稿会放在这里。' });
        return;
      }
      const detail = result.error ? '（' + result.error + '）' : '';
      set({ writeCheck: 'error', notice: '这个文件夹没法写入' + detail + '。' + blockedHint });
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
        notice: status.ready ? '视频处理组件已就绪。' : '没有找到视频处理组件，可以在高级里手动指定它的位置。',
      });
    } catch (error) {
      set({ ffmpegBusy: false, notice: '检查视频处理组件失败：' + String(error) });
    }
  },

  chooseFfmpegPath: async () => {
    if (!desktop?.pickFile || !desktop.setFfmpegPath) return;
    const picked = await desktop.pickFile({
      title: '选择视频处理组件（ffmpeg）',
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
        ? '已记住这个位置，马上生效。'
        : '这个文件用不了' + (result.error ? '：' + result.error : '') + '，已回到自动查找。',
    });
  },

  clearFfmpegPath: async () => {
    if (!desktop?.setFfmpegPath) return;
    set({ ffmpegBusy: true });
    const result = await desktop.setFfmpegPath('');
    set({
      ffmpegBusy: false,
      ffmpeg: result.status,
      notice: result.ok ? '已恢复自动查找视频处理组件。' : '没清除成功，仍沿用原来的位置。',
    });
  },

  probeMaterial: async () => {
    const dir = get().materialPath.trim();
    if (!desktop?.probeDirectory) {
      set({
        episodeProbe: {
          state: 'error',
          message: '浏览器预览里读不到本地文件，请在桌面应用内查看。',
          percent: 0,
          total: 0,
        },
      });
      return;
    }
    if (!dir) {
      set({
        episodeProbe: { state: 'error', message: '先选素材目录。', percent: 0, total: 0 },
        episodes: [],
      });
      return;
    }
    set({ episodeProbe: { state: 'listing', message: '正在数一共有几集…', percent: 0, total: 0 } });
    const result = await desktop.probeDirectory(dir);
    if (!result.ok) {
      set({
        episodes: [],
        episodeProbe: { state: 'error', message: result.error || '这个文件夹打不开。', percent: 0, total: 0 },
      });
      return;
    }
    const failed = (result.probes || []).filter((probe) => !probe.ok).length;
    set({
      episodes: result.episodes,
      episodeProbe: {
        state: failed > 0 ? 'error' : 'done',
        message:
          '看完啦：共 ' + result.episodes.length + ' 集' + (failed > 0 ? '，其中 ' + failed + ' 集读不出画面' : '') + '。',
        percent: 100,
        total: result.episodes.length,
      },
    });
  },

  browsePath: (label, current) => {
    if (!desktop?.pickDirectory) {
      set({ notice: '浏览器预览里不能打开系统的选文件夹窗口，请在桌面应用内选择。' });
      return;
    }
    void (async () => {
      const picked = await desktop.pickDirectory({
        title: '选择' + label,
        defaultPath: current || undefined,
      });
      if (picked.canceled || !picked.path) return;
      if (isMaterialLabel(label)) {
        set({ materialPath: picked.path, notice: '素材目录已更新，正在数集数…' });
        void desktop.setConfig({ paths: { materialRoot: picked.path } });
        void get().probeMaterial();
        return;
      }
      if (label.indexOf('片尾') >= 0) {
        set({ endingPath: picked.path, notice: '片尾目录已更新。' });
        void desktop.setConfig({ paths: { endingRoot: picked.path } });
        return;
      }
      set({ outputDir: picked.path, writeCheck: 'idle', notice: '草稿输出目录已更新，正在确认能不能写入…' });
      void desktop.setConfig({ paths: { draftOutput: picked.path } });
      get().verifyOutputDir();
    })();
  },

  clearNotice: () => set({ notice: '' }),
}));

/** 主进程推来的长任务进度（探测分集）：UI 由事件驱动，不靠前端定时器假装 */
if (desktop?.onProgress) {
  desktop.onProgress((event) => {
    if (event.task !== 'probe-directory') return;
    useSettingsStore.setState((state) => {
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
              ? state.episodeProbe.message || '看完啦：共 ' + (event.total ?? 0) + ' 集。'
              : '正在看第 ' + (event.current ?? 0) + '/' + (event.total ?? 0) + ' 集…',
        },
      };
    });
  });
}

/** 设置落盘：桌面端进 userData/config.json，浏览器预览退化为 localStorage */
useSettingsStore.subscribe((state) => {
  writePersistedState('settings', {
    layer: state.layer,
    materialPath: state.materialPath,
    endingPath: state.endingPath,
    outputDir: state.outputDir,
    jianyingVersion: state.jianyingVersion,
    logRetentionDays: state.logRetentionDays,
    endingAllocation: state.endingAllocation,
    draftNamePattern: state.draftNamePattern,
  } satisfies PersistedSettings);
});
