import { create } from 'zustand';
import { desktop } from '../desktop/bridge';

/** 目录导入阶段:pick 选目录 / list 列文件 / probe 逐文件探测 / done 完成 / error 失败 */
export type LibraryImportPhase = 'pick' | 'list' | 'probe' | 'done' | 'error';

/** 目录导入进度(驱动页面进度块);importing=false 时是终态(done/error) */
export interface LibraryImportProgress {
  importing: boolean;
  phase: LibraryImportPhase;
  current: number;
  total: number;
  message: string;
}

/** 最近一次目录导入结果 */
export interface LibraryImportResult {
  dir: string;
  imported: number;
  failed: number;
}

/**
 * 片尾素材槽位:目录导入的真探测产物,一个文件一条。
 * 没有缩略图能力(不做抽帧)→ 页面用序号占位块;
 * usage 引用计数 M2 无回写来源 → 页面显示「—」,这里不造假字段。
 */
export interface LibraryEndingSlot {
  id: string;
  /** 展示名(文件名去扩展名,可重命名) */
  name: string;
  /** 文件绝对路径(产线引用的定位凭据) */
  path: string;
  /** 文件名数字序(1.mp4 → 1),取 listEpisodes 的自然序 index */
  order: number;
  /** ffprobe 时长毫秒;null = 未探测到 */
  durationMs: number | null;
  width: number | null;
  height: number | null;
  /** 体积展示文本,如 12.4 MB;探测不到给「—」 */
  sizeText: string;
  /** ready = ffprobe 成功;error = 该文件探测失败(黄条不中断其余文件) */
  status: 'ready' | 'error';
  /** status='error' 时的失败原因 */
  error?: string;
}

/** importFromDirectory 的返回:成功 / 用户取消 / 失败(含未接桌面壳) */
export type LibraryImportOutcome =
  | { ok: true; dir: string; imported: number; failed: number }
  | { ok: false; canceled: true }
  | { ok: false; error: string };

export interface LibraryPageState {
  slots: LibraryEndingSlot[];
  toastMessage: string;
  renameTargetId: string | null;
  renameDraft: string;
  deleteTargetId: string | null;
  /** 目录导入进度;null = 不渲染进度块 */
  importProgress: LibraryImportProgress | null;
  /** 最近一次目录导入结果(done 阶段页面展示用) */
  lastImport: LibraryImportResult | null;

  removeSlot: (id: string) => void;
  showToast: (msg: string) => void;

  startRename: (id: string) => void;
  setRenameDraft: (v: string) => void;
  commitRename: () => void;
  cancelRename: () => void;

  requestDelete: (id: string) => void;
  cancelDelete: () => void;
  confirmDelete: () => void;

  /** 按目录导入:pickDirectory → listEpisodes → probeDirectory(串行探测,自带进度事件) */
  importFromDirectory: () => Promise<LibraryImportOutcome>;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

/** 防并发导入:每次 importFromDirectory 领一个序号,后启动的作废前一次的回调 */
let importSeq = 0;

export const useLibraryStore = create<LibraryPageState>((set, get) => ({
  slots: [],
  toastMessage: '',
  renameTargetId: null,
  renameDraft: '',
  deleteTargetId: null,
  importProgress: null,
  lastImport: null,

  removeSlot: (id) =>
    set((s) => {
      const target = s.slots.find((slot) => slot.id === id);
      return {
        slots: s.slots.filter((slot) => slot.id !== id),
        toastMessage: target ? `已移除「${target.name}」` : '已移除该片尾素材',
      };
    }),

  showToast: (msg) => {
    set({ toastMessage: msg });
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastTimer = setTimeout(() => {
      set({ toastMessage: '' });
      toastTimer = null;
    }, 3000);
  },

  startRename: (id) =>
    set((s) => {
      const target = s.slots.find((slot) => slot.id === id);
      return {
        renameTargetId: id,
        renameDraft: target ? target.name : '',
      };
    }),

  setRenameDraft: (v) => set({ renameDraft: v }),

  commitRename: () =>
    set((s) => {
      const id = s.renameTargetId;
      if (!id) {
        return { renameTargetId: null, renameDraft: '' };
      }
      const target = s.slots.find((slot) => slot.id === id);
      const nextName = s.renameDraft.trim() || (target ? target.name : '');
      return {
        slots: s.slots.map((slot) =>
          slot.id === id ? { ...slot, name: nextName } : slot,
        ),
        renameTargetId: null,
        renameDraft: '',
        toastMessage: `已重命名为「${nextName}」`,
      };
    }),

  cancelRename: () => set({ renameTargetId: null, renameDraft: '' }),

  requestDelete: (id) => set({ deleteTargetId: id }),

  cancelDelete: () => set({ deleteTargetId: null }),

  confirmDelete: () =>
    set((s) => {
      const id = s.deleteTargetId;
      if (!id) {
        return { deleteTargetId: null };
      }
      const target = s.slots.find((slot) => slot.id === id);
      return {
        slots: s.slots.filter((slot) => slot.id !== id),
        deleteTargetId: null,
        toastMessage: target
          ? `已删除「${target.name}」，后续项目将不再引用`
          : '已删除该片尾素材，后续项目将不再引用',
      };
    }),

  importFromDirectory: async () => {
    const seq = ++importSeq;
    const alive = () => seq === importSeq;

    if (!desktop || !desktop.pickDirectory || !desktop.listEpisodes || !desktop.probeDirectory) {
      const message = '未接桌面壳：目录导入需在桌面端（Electron）里使用';
      set({
        importProgress: { importing: false, phase: 'error', current: 0, total: 0, message },
      });
      get().showToast(message);
      return { ok: false, error: message };
    }

    // 1) 选目录;取消不打扰(清进度块即可)
    set({
      importProgress: { importing: true, phase: 'pick', current: 0, total: 0, message: '正在选择片尾目录…' },
    });
    const picked = await desktop.pickDirectory({ title: '选择片尾素材目录' });
    if (!alive()) return { ok: false, canceled: true };
    if (picked.canceled || !picked.path) {
      set({ importProgress: null });
      return { ok: false, canceled: true };
    }
    const dir = picked.path;

    // 2) 列文件:目录不可读 / 没有视频文件在这里快速失败
    set({
      importProgress: { importing: true, phase: 'list', current: 0, total: 0, message: '正在列出片尾文件…' },
    });
    const listed = await desktop.listEpisodes(dir);
    if (!alive()) return { ok: false, canceled: true };
    if (!listed.ok) {
      const message = listed.error || '目录不可访问';
      set({
        importProgress: { importing: false, phase: 'error', current: 0, total: 0, message },
      });
      get().showToast(`目录导入失败：${message}`);
      return { ok: false, error: message };
    }
    if (listed.episodes.length === 0) {
      const message = '该目录没有可导入的视频文件（mp4/mov/mkv/avi/flv/wmv/m4v/ts/mpeg/mpg/webm）';
      set({
        importProgress: { importing: false, phase: 'error', current: 0, total: 0, message },
      });
      get().showToast(message);
      return { ok: false, error: message };
    }
    const total = listed.episodes.length;

    // 3) 逐文件探测:主进程串行跑 ffprobe,desktop:progress(task='probe-directory') 推 current/total;
    //    只在本页导入进行中接管进度(照 import 页的退订模式)
    set({
      importProgress: {
        importing: true,
        phase: 'probe',
        current: 0,
        total,
        message: `准备探测 ${total} 个文件…`,
      },
    });
    const unsubscribe = desktop.onProgress((event) => {
      if (!alive() || event.task !== 'probe-directory' || event.phase !== 'probing') return;
      set((s) =>
        s.importProgress && s.importProgress.importing
          ? {
              importProgress: {
                ...s.importProgress,
                current: event.current ?? s.importProgress.current,
                total: event.total ?? s.importProgress.total,
                message: `正在探测 ${event.current ?? 0}/${event.total ?? 0} · ${event.file ?? ''}`,
              },
            }
          : s,
      );
    });

    let probed;
    try {
      probed = await desktop.probeDirectory(dir);
    } finally {
      unsubscribe();
    }
    if (!alive()) return { ok: false, canceled: true };

    const episodes = Array.isArray(probed.episodes) ? probed.episodes : [];
    const probes = Array.isArray(probed.probes) ? probed.probes : [];

    // ffprobe 缺失等全局失败:probes 为空且带 error(单文件失败不进这个分支)
    if (episodes.length === 0 && probed.error) {
      const message = probed.error;
      set({
        importProgress: { importing: false, phase: 'error', current: 0, total: 0, message },
      });
      get().showToast(`目录导入失败：${message}`);
      return { ok: false, error: message };
    }

    // 4) episodes 与 probes 按下标一一对应(probeDirectory 串行探测保证)
    const importedSlots: LibraryEndingSlot[] = episodes.map((episode, index) => {
      const probe = probes[index];
      const name = episode.name.replace(/\.[^.]+$/, '') || episode.name;
      const order = typeof episode.index === 'number' ? episode.index : index + 1;
      const id = `end-dir-${order}`;
      const sizeText = episode.sizeText || '—';
      if (!probe || !probe.ok) {
        return {
          id,
          name,
          path: episode.path,
          order,
          durationMs: null,
          width: null,
          height: null,
          sizeText,
          status: 'error',
          error: (probe && probe.error) || '探测失败',
        };
      }
      return {
        id,
        name,
        path: episode.path,
        order,
        durationMs:
          typeof probe.duration === 'number' && probe.duration > 0
            ? Math.round(probe.duration * 1000)
            : null,
        width: probe.width ? probe.width : null,
        height: probe.height ? probe.height : null,
        sizeText: probe.sizeText || sizeText,
        status: 'ready',
      };
    });

    const imported = importedSlots.filter((slot) => slot.status === 'ready').length;
    const failed = importedSlots.length - imported;
    const resultDir = probed.dir || dir;

    // 整目录语义:一次导入覆盖旧 slot
    set({
      slots: importedSlots,
      lastImport: { dir: resultDir, imported, failed },
      importProgress: {
        importing: false,
        phase: 'done',
        current: importedSlots.length,
        total: importedSlots.length,
        message: resultDir,
      },
    });
    get().showToast(
      failed > 0
        ? `已导入 ${imported} 段片尾，${failed} 段探测失败`
        : `已从目录导入 ${imported} 段片尾`,
    );
    return { ok: true, dir: resultDir, imported, failed };
  },
}));
