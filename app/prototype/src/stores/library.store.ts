import { create } from 'zustand';

export interface LibraryEndingSlot {
  id: string;
  name: string;
  subtitle: string;
  thumb: string;
  duration: string;
  /** 素材分辨率，如 1280×720 */
  resolution: string;
  /** 被各项目引用的条数 */
  usedCount: number;
  /** 素材体积，如 12.4 MB */
  fileSize: string;
  /** 目录导入时命中已有文件，标记「已存在，跳过」 */
  isDuplicate?: boolean;
  /** 上传时该条解析失败（无视频流），行内显示黄条 */
  uploadFailed?: boolean;
}

/**
 * 片尾素材库（library）专属 store：全局共用的片尾素材槽位。
 * 默认即带 4 段真实素材，页面无需副作用即可完整渲染。
 */
export interface LibraryPageState {
  slots: LibraryEndingSlot[];
  toastMessage: string;
  renameTargetId: string | null;
  renameDraft: string;
  deleteTargetId: string | null;
  uploadPanelOpen: boolean;
  /** 目录导入进度，null 表示未在导入 */
  importProgress: { done: number; total: number } | null;
  /** 最近一次目录导入跳过的重复文件数 */
  importSkippedCount: number;

  addSlot: () => void;
  removeSlot: (id: string) => void;
  showToast: (msg: string) => void;

  startRename: (id: string) => void;
  setRenameDraft: (v: string) => void;
  commitRename: () => void;
  cancelRename: () => void;

  requestDelete: (id: string) => void;
  cancelDelete: () => void;
  confirmDelete: () => void;

  openUploadPanel: () => void;
  closeUploadPanel: () => void;
  importFromDirectory: () => void;
  uploadFiles: () => void;

  startImport: () => void;
  finishImport: () => void;
  advanceImport: (done: number) => void;
}

const defaultSlots: LibraryEndingSlot[] = [
  {
    id: 'end-1',
    name: '片尾 1',
    subtitle: '反转留钩子',
    thumb:
      'https://images.unsplash.com/photo-1784663160181-1924f7b8ba67?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400',
    duration: '00:06',
    resolution: '1280×720',
    usedCount: 4,
    fileSize: '12.4 MB',
  },
  {
    id: 'end-2',
    name: '片尾 2',
    subtitle: '热血打脸高燃',
    thumb:
      'https://images.unsplash.com/photo-1599060052009-24d6d0b0161c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400',
    duration: '00:05',
    resolution: '1280×720',
    usedCount: 4,
    fileSize: '11.8 MB',
  },
  {
    id: 'end-3',
    name: '片尾 3',
    subtitle: '虐心情感告白',
    thumb:
      'https://images.unsplash.com/photo-1532170579297-281918c8ae72?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400',
    duration: '00:07',
    resolution: '854×480',
    usedCount: 4,
    fileSize: '8.9 MB',
  },
  {
    id: 'end-4',
    name: '片尾 4',
    subtitle: '全剧完结高光',
    thumb:
      'https://images.unsplash.com/photo-1771945701748-9169ffc90d90?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400',
    duration: '00:06',
    resolution: '1280×720',
    usedCount: 3,
    fileSize: '13.2 MB',
  },
];

const NEW_THUMBS = [
  'https://images.unsplash.com/photo-1648740306665-1ab5812ab56e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400',
  'https://images.unsplash.com/photo-1630026405326-f6177eaf31a4?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400',
  'https://images.unsplash.com/photo-1765445774053-c0d968bfc8c3?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400',
  'https://images.unsplash.com/photo-1680793127210-a8aef5ec7df8?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400',
  'https://images.unsplash.com/photo-1629278357549-b413116d211c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400',
];

const thumbAt = (index: number) => NEW_THUMBS[index % NEW_THUMBS.length];

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let importTimer: ReturnType<typeof setTimeout> | null = null;

export const useLibraryStore = create<LibraryPageState>((set) => ({
  slots: defaultSlots,
  toastMessage: '',
  renameTargetId: null,
  renameDraft: '',
  deleteTargetId: null,
  uploadPanelOpen: false,
  importProgress: null,
  importSkippedCount: 0,

  addSlot: () =>
    set((s) => {
      const seq = s.slots.length + 1;
      return {
        slots: [
          ...s.slots,
          {
            id: `end-${Date.now()}`,
            name: `片尾 ${seq}`,
            subtitle: '新增自定片尾',
            thumb: thumbAt(seq - 1),
            duration: '00:05',
            resolution: '1280×720',
            usedCount: 0,
            fileSize: '11.8 MB',
          },
        ],
        toastMessage: `已新增「片尾 ${seq}」，将在下个项目分配中生效`,
      };
    }),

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

  openUploadPanel: () => set({ uploadPanelOpen: true }),

  closeUploadPanel: () => set({ uploadPanelOpen: false }),

  importFromDirectory: () =>
    set((s) => {
      const base = s.slots.length;
      const created: LibraryEndingSlot[] = [
        {
          id: `end-dir-${Date.now()}-1`,
          name: '片尾 5',
          subtitle: '目录导入 · 城市夜景空镜',
          thumb: thumbAt(base),
          duration: '00:06',
          resolution: '854×480',
          usedCount: 0,
          fileSize: '9.2 MB',
        },
        {
          id: `end-dir-${Date.now()}-2`,
          name: '片尾 6',
          subtitle: '目录导入 · 主角回眸定格',
          thumb: thumbAt(base + 1),
          duration: '00:07',
          resolution: '1280×720',
          usedCount: 0,
          fileSize: '13.6 MB',
        },
      ];
      return {
        slots: [...s.slots, ...created],
        uploadPanelOpen: false,
        toastMessage: '已从目录导入 2 段片尾素材',
      };
    }),

  uploadFiles: () =>
    set((s) => {
      const seq = s.slots.length + 1;
      return {
        slots: [
          ...s.slots,
          {
            id: `end-up-${Date.now()}`,
            name: `片尾 ${seq}`,
            subtitle: '解析失败：无视频流',
            thumb: thumbAt(seq - 1),
            duration: '00:00',
            resolution: '—',
            usedCount: 0,
            fileSize: '0 B',
            uploadFailed: true,
          },
        ],
        uploadPanelOpen: false,
        toastMessage: '已上传 1 段，1 段解析失败（无视频流），已跳过该条',
      };
    }),

  startImport: () => {
    if (importTimer) {
      clearTimeout(importTimer);
      importTimer = null;
    }
    set({ importProgress: { done: 0, total: 12 } });
  },

  finishImport: () => {
    if (importTimer) {
      clearTimeout(importTimer);
      importTimer = null;
    }
    set((s) => {
      const base = s.slots.length;
      const newSlots: LibraryEndingSlot[] = [
        {
          id: `end-dir-f${Date.now()}-1`,
          name: `片尾 ${base + 1}`,
          subtitle: '目录导入 · 主角回眸定格',
          thumb: thumbAt(base),
          duration: '00:07',
          resolution: '854×480',
          usedCount: 0,
          fileSize: '9.2 MB',
        },
        {
          id: `end-dir-f${Date.now()}-2`,
          name: `片尾 ${base + 2}`,
          subtitle: '目录导入 · 城市夜景空镜',
          thumb: thumbAt(base + 1),
          duration: '00:06',
          resolution: '1280×720',
          usedCount: 0,
          fileSize: '13.6 MB',
        },
        {
          id: `end-dir-f${Date.now()}-dup`,
          name: '片尾 5',
          subtitle: '已存在，跳过',
          thumb: thumbAt(base + 2),
          duration: '00:06',
          resolution: '1280×720',
          usedCount: 0,
          fileSize: '11.2 MB',
          isDuplicate: true,
        },
      ];
      return {
        slots: [...s.slots, ...newSlots],
        importProgress: { done: 8, total: 12 },
        importSkippedCount: 4,
        toastMessage: '已导入 8/12（4 条已存在，跳过）',
        uploadPanelOpen: false,
      };
    });
    // 3 秒后自动把 importProgress 清 null
    importTimer = setTimeout(() => {
      set({ importProgress: null });
      importTimer = null;
    }, 3000);
  },

  advanceImport: (done: number) =>
    set((s) => ({
      importProgress: s.importProgress ? { ...s.importProgress, done } : null,
    })),
}));
