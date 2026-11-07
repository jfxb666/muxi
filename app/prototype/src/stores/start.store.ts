import { create } from 'zustand';
import { readPersistedState, writePersistedState } from '../core/desktop-state';

/** 项目库一行：继续上次项目背后的列表，两个入口不合并 */
export interface ProjectRow {
  id: string;
  title: string;
  /** 最后打开时间（展示用） */
  lastOpened: string;
  /** 已生成条数 / 目标条数 */
  cuts: number;
  /** 已理解集数 / 总集数 */
  understood: number;
  totalEpisodes: number;
  status: '草稿' | '已出稿';
  /** 该项目选用的模板（复制项目时一并带过来） */
  templateId?: string | null;
  /** 该项目画幅：模板按此筛选，绝不跨画幅套用 */
  orientation?: TemplateOrientation;
  /** 当前项目基于的切点表版本 */
  cutTableVersion?: string;
  /** 历史明文草稿快照数量 */
  snapshotCount?: number;
  /** 新建 / 复制时用于一次展开动画 */
  isNew?: boolean;
}

/* ------------------------------------------------------------------ */
/* 模板 = 叠加在正片画面上的信息层预设（只读资产，剧名是唯一变量）      */
/* ------------------------------------------------------------------ */

export type TemplateMode = 'editable' | 'locked';
/** 一套模板只对应一种画幅，横竖是两套独立模板，互不通用 */
export type TemplateOrientation = 'landscape' | 'portrait';
export type TemplateAnchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export const ANCHOR_LABEL: Record<TemplateAnchor, string> = {
  'top-left': '左上',
  'top-center': '顶部居中',
  'top-right': '右上',
  'middle-left': '左侧竖排',
  center: '居中',
  'middle-right': '右侧竖排',
  'bottom-left': '左下',
  'bottom-center': '底部居中',
  'bottom-right': '右下',
};

export const ORIENTATION_LABEL: Record<TemplateOrientation, string> = {
  landscape: '横屏 16:9',
  portrait: '竖屏 9:16',
};

/** 设计基准宽度 1280；字号按容器宽度等比缩放 */
export const DESIGN_WIDTH = 1280;
/** 设计基准高度：横屏 16:9 / 竖屏 9:16（用于元素包围盒与字号换算） */
export const designCanvasHeight = (orientation: TemplateOrientation) =>
  orientation === 'landscape' ? (DESIGN_WIDTH * 9) / 16 : (DESIGN_WIDTH * 16) / 9;

export interface TemplateElement {
  id: string;
  kind: 'text' | 'image';
  /** 元素名，如「剧名」「热播短剧」「提醒语」 */
  label: string;
  /** 固定文本内容；剧名元素由变量替换 */
  content: string;
  /** 绑定剧名变量（只有文本元素可绑定） */
  bindTitle: boolean;
  /** 剧名变量的书名号属于样式，渲染时自动包上 */
  bookBrackets?: boolean;
  /** 相对画布百分比 0–100 */
  x: number;
  y: number;
  anchor: TemplateAnchor;
  /** 竖排文本（免责声明等），渲染时 writing-mode: vertical-rl */
  vertical?: boolean;
  /** 设计基准 1280 宽下的字号，渲染时按画布宽度等比缩放 */
  fontSize: number;
  weight: number;
  /** 行距倍数（多行堆叠时由模板定义） */
  lineHeight: number;
  fontFamily: 'Manrope' | 'chironHeiHK';
  color: string;
  opacity: number;
  stroke: { enabled: boolean; color: string; width: number };
  shadow: { enabled: boolean; color: string; blur: number };
  background: {
    enabled: boolean;
    color: string;
    opacity: number;
    paddingX: number;
    paddingY: number;
  };
  imageUrl?: string;
  /** 图片宽度（占画布百分比） */
  imageWidth?: number;
  /** 图片高度（占画布百分比）；导入模板为自动识别的包围盒，未填则按 object-contain 自适应 */
  imageHeight?: number;
}

/** 模板导入来源与探测结果（只读展示，不参与渲染） */
export interface TemplateSource {
  kind: 'image' | 'video' | 'builtin';
  fileName: string;
  width: number;
  height: number;
  /** 素材自带 alpha：直接用，不走抠底 */
  hasAlpha: boolean;
  /** 是否做了浏览器端抠底 */
  matted: boolean;
  matteThreshold?: number;
  durationSec?: number;
  /** 浏览器读不到的帧率记为 null，展示为「需 ffprobe」 */
  fps?: number | null;
  frameAt?: 'first' | 'middle';
}

/** 模板 = 单一画幅的画面信息层预设；不含条数、时长档、比例、片尾分配、命名规则 */
export interface TemplatePreset {
  id: string;
  name: string;
  /** 同名横竖两套模板成对，预览层切画幅时切的是「另一套模板」 */
  family: string;
  version: string;
  orientation: TemplateOrientation;
  /** 套用时不可改：可编辑版进剪映是文本层；锁定版只能换剧名 */
  mode: TemplateMode;
  refCount: number;
  elements: TemplateElement[];
  /** 合成预览图（导入时生成），没有则用样例画面渲染 */
  thumbUrl?: string;
  source: TemplateSource;
  createdAt: string;
  thumbClass: string;
}

/** 样例剧名（预览用，真实项目取项目剧名） */
export const TITLE_SAMPLE = '夜色沉溺';

export const templateElementCount = (tpl: TemplatePreset) => tpl.elements.length;

export const MODE_LABEL: Record<TemplateMode, string> = {
  editable: '可编辑版',
  locked: '锁定版',
};

const baseBg = { enabled: false, color: '#000000', opacity: 0.6, paddingX: 10, paddingY: 4 };

/** 原片自带烧录字幕占位区（底部 y78–95%），模板元素不应占用 */
export const SUBTITLE_ZONE = { top: 78, bottom: 95 };
/** 安全边距：元素包围盒距画布边缘的推荐留白（百分比） */
export const SAFE_MARGIN = 4;

export const isInSubtitleZone = (element: TemplateElement) =>
  element.y >= SUBTITLE_ZONE.top && element.y <= SUBTITLE_ZONE.bottom;

/** 红色印章「热播漫剧」：所有剧共用一枚，可上传替换 */
const SEAL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect x="8" y="8" width="184" height="184" rx="6" fill="#FFF7F2" fill-opacity="0.06" stroke="#C0392B" stroke-width="9"/><rect x="22" y="22" width="156" height="156" rx="3" fill="none" stroke="#C0392B" stroke-width="3"/><text x="100" y="88" text-anchor="middle" font-family="KaiTi,STKaiti,serif" font-size="58" font-weight="700" fill="#C0392B">热播</text><text x="100" y="158" text-anchor="middle" font-family="KaiTi,STKaiti,serif" font-size="58" font-weight="700" fill="#C0392B">漫剧</text></svg>`;
export const SEAL_IMAGE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SEAL_SVG)}`;

const txt = (partial: Partial<TemplateElement> & Pick<TemplateElement, 'id' | 'label'>): TemplateElement => ({
  kind: 'text',
  content: '',
  bindTitle: false,
  bookBrackets: false,
  x: 6,
  y: 6,
  anchor: 'top-left',
  fontSize: 28,
  weight: 700,
  lineHeight: 1.25,
  fontFamily: 'chironHeiHK',
  color: '#F5F1E8',
  opacity: 1,
  stroke: { enabled: false, color: '#000000', width: 2 },
  shadow: { enabled: false, color: '#000000', blur: 6 },
  background: { ...baseBg },
  ...partial,
});

/** 横屏 · 左上剧名：金色艺术字体 + 深色描边，书名号随样式 */
const TITLE_EL = (id: string, x: number, y: number, anchor: TemplateAnchor, size = 42, color = '#F5C26B'): TemplateElement =>
  txt({
    id,
    label: '剧名',
    bindTitle: true,
    bookBrackets: true,
    content: '',
    x,
    y,
    anchor,
    fontSize: size,
    weight: 800,
    color,
    stroke: { enabled: true, color: '#120C06', width: 3 },
    shadow: { enabled: true, color: '#000000', blur: 10 },
  });

/** 竖屏 · 顶部居中剧名（与横屏不是同一套骨架） */
const TITLE_CENTER_EL = (id: string, size = 58, color = '#F5C26B'): TemplateElement =>
  txt({
    id,
    label: '剧名',
    bindTitle: true,
    bookBrackets: true,
    content: '',
    x: 50,
    y: 6,
    anchor: 'top-center',
    fontSize: size,
    weight: 800,
    color,
    stroke: { enabled: true, color: '#120C06', width: 3 },
    shadow: { enabled: true, color: '#000000', blur: 12 },
  });

/** 右上 · 红色印章「热播漫剧」（图片元素；仅横屏模板有，竖屏不出现） */
const SEAL_EL = (id: string, x: number, y: number, anchor: TemplateAnchor, width = 9): TemplateElement => ({
  ...txt({ id, label: '热播漫剧 · 红印章', x, y, anchor, fontSize: 0 }),
  kind: 'image',
  imageUrl: SEAL_IMAGE,
  imageWidth: width,
  imageHeight: width,
  opacity: 0.95,
});

/** 横屏 · 右下横排免责：固定文案、白色小字、右对齐贴底边 */
const DISCLAIMER_EL = (id: string, x: number, y: number, anchor: TemplateAnchor): TemplateElement =>
  txt({
    id,
    label: '免责声明',
    content: 'AI生成纯属虚构，无不良引导',
    x,
    y,
    anchor,
    fontSize: 14,
    weight: 500,
    fontFamily: 'Manrope',
    color: '#FFFFFF',
    opacity: 0.9,
    shadow: { enabled: true, color: '#000000', blur: 6 },
  });

/** 竖屏 · 左侧竖排免责（横屏没有这个元素） */
const DISCLAIMER_VERTICAL_EL = (id: string): TemplateElement =>
  txt({
    id,
    label: '免责声明 · 左侧竖排',
    content: 'AI生成纯属虚构',
    x: 4,
    y: 58,
    anchor: 'middle-left',
    vertical: true,
    fontSize: 22,
    weight: 500,
    fontFamily: 'Manrope',
    color: '#FFFFFF',
    opacity: 0.85,
    lineHeight: 1.4,
    shadow: { enabled: true, color: '#000000', blur: 6 },
  });

/** 竖屏 · 底部居中「热播短剧」（横屏没有这个元素；位于字幕带下方） */
const HOT_DRAMA_EL = (id: string): TemplateElement =>
  txt({
    id,
    label: '热播短剧',
    content: '热播短剧',
    x: 50,
    y: 97,
    anchor: 'bottom-center',
    fontSize: 30,
    weight: 700,
    color: '#F5C26B',
    opacity: 0.95,
    stroke: { enabled: true, color: '#120C06', width: 2 },
  });

const builtinSource = (width: number, height: number): TemplateSource => ({
  kind: 'builtin',
  fileName: '内置版式',
  width,
  height,
  hasAlpha: false,
  matted: false,
});

const INITIAL_TEMPLATES: TemplatePreset[] = [
  {
    id: 't-001',
    name: '都市逆袭 · 横屏版',
    family: '都市逆袭',
    version: 'v2',
    orientation: 'landscape',
    mode: 'locked',
    refCount: 12,
    createdAt: '2026-09-18',
    thumbClass: 'from-[hsl(28_55%_32%)] via-[hsl(20_18%_20%)] to-[hsl(20_10%_14%)]',
    source: builtinSource(1920, 1080),
    elements: [TITLE_EL('e-1', 6, 6, 'top-left', 42), SEAL_EL('e-2', 94, 8, 'top-right', 9), DISCLAIMER_EL('e-3', 96, 96, 'bottom-right')],
  },
  {
    id: 't-002',
    name: '古装复仇 · 横屏版',
    family: '古装复仇',
    version: 'v1',
    orientation: 'landscape',
    mode: 'editable',
    refCount: 3,
    createdAt: '2026-09-02',
    thumbClass: 'from-[hsl(200_45%_28%)] via-[hsl(205_25%_18%)] to-[hsl(20_10%_14%)]',
    source: builtinSource(1920, 1080),
    elements: [TITLE_EL('e-1', 5, 6, 'top-left', 38, '#FFFFFF'), SEAL_EL('e-2', 93, 8, 'top-right', 8), DISCLAIMER_EL('e-3', 96, 96, 'bottom-right')],
  },
  {
    id: 't-003',
    name: '悬疑反转 · 横屏版',
    family: '悬疑反转',
    version: 'v1',
    orientation: 'landscape',
    mode: 'locked',
    refCount: 0,
    createdAt: '2026-10-11',
    thumbClass: 'from-[hsl(330_40%_30%)] via-[hsl(320_18%_18%)] to-[hsl(20_10%_14%)]',
    source: builtinSource(1920, 1080),
    elements: [TITLE_EL('e-1', 6, 6, 'top-left', 40, '#FFFFFF'), SEAL_EL('e-2', 94, 8, 'top-right', 8.5), DISCLAIMER_EL('e-3', 96, 96, 'bottom-right')],
  },
  {
    id: 't-p01',
    name: '都市逆袭 · 竖屏版',
    family: '都市逆袭',
    version: 'v1',
    orientation: 'portrait',
    mode: 'locked',
    refCount: 7,
    createdAt: '2026-09-20',
    thumbClass: 'from-[hsl(28_55%_32%)] via-[hsl(20_18%_20%)] to-[hsl(20_10%_14%)]',
    source: builtinSource(1080, 1920),
    elements: [TITLE_CENTER_EL('e-1', 58), DISCLAIMER_VERTICAL_EL('e-2'), HOT_DRAMA_EL('e-3')],
  },
  {
    id: 't-p02',
    name: '古装复仇 · 竖屏版',
    family: '古装复仇',
    version: 'v1',
    orientation: 'portrait',
    mode: 'editable',
    refCount: 2,
    createdAt: '2026-09-05',
    thumbClass: 'from-[hsl(200_45%_28%)] via-[hsl(205_25%_18%)] to-[hsl(20_10%_14%)]',
    source: builtinSource(1080, 1920),
    elements: [TITLE_CENTER_EL('e-1', 54, '#FFFFFF'), DISCLAIMER_VERTICAL_EL('e-2'), HOT_DRAMA_EL('e-3')],
  },
  {
    id: 't-p03',
    name: '悬疑反转 · 竖屏版',
    family: '悬疑反转',
    version: 'v1',
    orientation: 'portrait',
    mode: 'locked',
    refCount: 0,
    createdAt: '2026-10-13',
    thumbClass: 'from-[hsl(330_40%_30%)] via-[hsl(320_18%_18%)] to-[hsl(20_10%_14%)]',
    source: builtinSource(1080, 1920),
    elements: [TITLE_CENTER_EL('e-1', 56, '#FFFFFF'), DISCLAIMER_VERTICAL_EL('e-2'), HOT_DRAMA_EL('e-3')],
  },
];

const INITIAL_PROJECTS: ProjectRow[] = [
  {
    id: 'p-001',
    title: '夜色沉溺',
    lastOpened: '2 小时前',
    cuts: 15,
    understood: 12,
    totalEpisodes: 50,
    status: '草稿',
    templateId: 't-001',
    orientation: 'landscape',
    cutTableVersion: 'v3',
    snapshotCount: 2,
  },
  {
    id: 'p-002',
    title: '她比星光璀璨',
    lastOpened: '昨天 18:40',
    cuts: 15,
    understood: 50,
    totalEpisodes: 50,
    status: '已出稿',
    templateId: 't-p03',
    orientation: 'portrait',
    cutTableVersion: 'v5',
    snapshotCount: 1,
  },
  {
    id: 'p-003',
    title: '重生之我在都市当龙王',
    lastOpened: '3 天前',
    cuts: 0,
    understood: 0,
    totalEpisodes: 68,
    status: '草稿',
    orientation: 'landscape',
    cutTableVersion: 'v1',
    snapshotCount: 0,
  },
];

/** 导入模板时提交的载荷（由浏览器端抠底 + 包围盒识别产出） */
export interface ImportedTemplatePayload {
  name: string;
  orientation: TemplateOrientation;
  version: string;
  mode: TemplateMode;
  elements: TemplateElement[];
  thumbUrl?: string;
  source: TemplateSource;
  thumbClass: string;
}

export interface StartPageState {
  isHelpOpen: boolean;
  toastMessage: string;
  hasLastProject: boolean;
  newGlowKey: number;

  projects: ProjectRow[];
  templates: TemplatePreset[];
  /** 模板库抽屉（页内，不占路由） */
  isTemplateOpen: boolean;
  /** 模板预览层 */
  previewTemplateId: string | null;
  /** 模板预览层当前查看的画幅（切换 = 看另一套模板） */
  previewOrientation: TemplateOrientation;
  /** 新建项目画幅：模板列表 / 套用流程按此筛选 */
  canvasOrientation: TemplateOrientation;
  /** 模板导入弹层 */
  isTemplateImportOpen: boolean;
  /** 已套用的模板 */
  appliedTemplateId: string | null;
  /** 可编辑版：只允许改文字内容，不写回模板 */
  appliedOverrides: Record<string, string>;

  toggleHelp: (open?: boolean) => void;
  showToast: (msg: string) => void;
  triggerNewGlow: () => void;
  setHasLastProject: (v: boolean) => void;

  setTemplateOpen: (open: boolean) => void;
  setPreviewTemplate: (id: string | null) => void;
  setPreviewOrientation: (o: TemplateOrientation) => void;
  setCanvasOrientation: (o: TemplateOrientation) => void;
  setTemplateImportOpen: (open: boolean) => void;
  addImportedTemplate: (payload: ImportedTemplatePayload) => string;
  /** 只做画幅匹配检查，不匹配直接拒绝，绝不降级用另一方向 */
  applyTemplate: (id: string) => boolean;
  clearAppliedTemplate: () => void;
  setAppliedOverride: (elementId: string, content: string) => void;
  renameTemplate: (id: string, name: string) => void;
  removeTemplate: (id: string) => void;

  openProject: (id: string) => void;
  duplicateProject: (id: string) => void;
  removeProject: (id: string) => void;
  /** 重建后刷新项目行上的切点表版本与快照数 */
  markProjectRebuilt: (id: string, version: string) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 跨页 / 跨次启动续接：模板集、项目行、画幅、已套用模板。
 * 桌面端写进主进程 userData/config.json（桌面壳里六页同树，切页本身已不再依赖落盘）。
 */
const LS_KEY = 'slicebench.start.v1';

interface PersistedStart {
  templates?: TemplatePreset[];
  projects?: ProjectRow[];
  canvasOrientation?: TemplateOrientation;
  appliedTemplateId?: string | null;
  appliedOverrides?: Record<string, string>;
}

const persisted = readPersistedState<PersistedStart>('start', {}, LS_KEY);

export const useStartStore = create<StartPageState>((set, get) => ({
  isHelpOpen: false,
  toastMessage: '',
  hasLastProject: true,
  newGlowKey: 0,
  projects: persisted.projects ?? INITIAL_PROJECTS,
  templates: persisted.templates ?? INITIAL_TEMPLATES,
  isTemplateOpen: false,
  previewTemplateId: null,
  previewOrientation: 'landscape',
  canvasOrientation: persisted.canvasOrientation ?? 'landscape',
  isTemplateImportOpen: false,
  appliedTemplateId: persisted.appliedTemplateId ?? null,
  appliedOverrides: persisted.appliedOverrides ?? {},

  toggleHelp: (open) => set((s) => ({ isHelpOpen: open !== undefined ? open : !s.isHelpOpen })),

  triggerNewGlow: () => set((s) => ({ newGlowKey: s.newGlowKey + 1 })),

  setHasLastProject: (v) => set({ hasLastProject: v }),

  showToast: (msg) => {
    set({ toastMessage: msg });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      set({ toastMessage: '' });
      toastTimer = null;
    }, 3000);
  },

  setTemplateOpen: (open) => set({ isTemplateOpen: open, previewTemplateId: null }),
  setPreviewTemplate: (id) => {
    const tpl = get().templates.find((t) => t.id === id);
    set({ previewTemplateId: id, previewOrientation: tpl?.orientation ?? get().previewOrientation });
  },
  setPreviewOrientation: (o) => set({ previewOrientation: o }),
  setCanvasOrientation: (o) => set({ canvasOrientation: o }),
  setTemplateImportOpen: (open) => set({ isTemplateImportOpen: open }),

  addImportedTemplate: (payload) => {
    const id = `t-import-${Date.now()}`;
    const tpl: TemplatePreset = {
      id,
      name: payload.name,
      family: payload.name,
      version: payload.version,
      orientation: payload.orientation,
      mode: payload.mode,
      refCount: 0,
      elements: payload.elements,
      thumbUrl: payload.thumbUrl,
      source: payload.source,
      createdAt: '刚刚',
      thumbClass: payload.thumbClass,
    };
    set((s) => ({
      templates: [tpl, ...s.templates],
      isTemplateImportOpen: false,
      previewTemplateId: id,
      previewOrientation: payload.orientation,
      canvasOrientation: payload.orientation,
      toastMessage: `已导入「${payload.name}」· ${ORIENTATION_LABEL[payload.orientation]} · ${payload.elements.length} 个元素`,
    }));
    return id;
  },

  applyTemplate: (id) => {
    const tpl = get().templates.find((t) => t.id === id);
    if (!tpl) return false;
    const canvas = get().canvasOrientation;
    if (tpl.orientation !== canvas) {
      set({
        toastMessage: `「${tpl.name}」是${ORIENTATION_LABEL[tpl.orientation]}模板，当前画幅为${ORIENTATION_LABEL[canvas]}，不能套用`,
      });
      return false;
    }
    set((s) => ({
      appliedTemplateId: id,
      appliedOverrides: {},
      isTemplateOpen: false,
      previewTemplateId: null,
      templates: s.templates.map((t) => (t.id === id ? { ...t, refCount: t.refCount + 1 } : t)),
      toastMessage: `已套用模板「${tpl.name}」· ${tpl.elements.length} 个元素 · ${MODE_LABEL[tpl.mode]}`,
    }));
    return true;
  },

  clearAppliedTemplate: () => set({ appliedTemplateId: null, appliedOverrides: {} }),

  setAppliedOverride: (elementId, content) =>
    set((s) => ({ appliedOverrides: { ...s.appliedOverrides, [elementId]: content } })),

  renameTemplate: (id, name) =>
    set((s) => ({
      templates: s.templates.map((t) => (t.id === id ? { ...t, name } : t)),
      toastMessage: `模板已重命名为「${name}」`,
    })),

  removeTemplate: (id) =>
    set((s) => ({
      templates: s.templates.filter((t) => t.id !== id),
      previewTemplateId: null,
      appliedTemplateId: s.appliedTemplateId === id ? null : s.appliedTemplateId,
      toastMessage: '模板已删除，已套用的项目保留当前画面层',
    })),

  openProject: (id) =>
    set((s) => ({
      projects: s.projects.map((p) => (p.id === id ? { ...p, lastOpened: '刚刚' } : p)),
    })),

  duplicateProject: (id) =>
    set((s) => {
      const src = s.projects.find((p) => p.id === id);
      if (!src) return {};
      const copyName = `${src.title}（副本）`;
      const copy: ProjectRow = {
        ...src,
        id: `${id}-copy-${Date.now()}`,
        title: copyName,
        lastOpened: '刚刚',
        isNew: true,
        // 不复制已排好的切点：只带项目参数、素材引用与模板选择
        cuts: 0,
        status: '草稿',
        templateId: src.templateId ?? s.appliedTemplateId,
        cutTableVersion: 'v1',
        snapshotCount: 0,
      };
      return {
        projects: [copy, ...s.projects],
        toastMessage: `已复制为新项目「${copyName}」· 参数 / 素材引用 / 模板已带过来，切点未复制`,
      };
    }),

  removeProject: (id) =>
    set((s) => ({
      projects: s.projects.filter((p) => p.id !== id),
      toastMessage: '项目已删除（仅删除工作目录，未动素材）',
    })),

  markProjectRebuilt: (id, version) =>
    set((s) => ({
      projects: s.projects.map((p) =>
        p.id === id
          ? {
              ...p,
              cutTableVersion: version,
              snapshotCount: (p.snapshotCount ?? 0) + 1,
              lastOpened: '刚刚',
            }
          : p,
      ),
    })),
}));

/** 渲染用：按锚点换算 translate */
export const anchorTransform = (anchor: TemplateAnchor) => {
  const horizontal = anchor.includes('center') || anchor === 'center'
    ? '-50%'
    : anchor.endsWith('right')
      ? '-100%'
      : '0%';
  const vertical =
    anchor.startsWith('top')
      ? '0%'
      : anchor.startsWith('middle') || anchor === 'center'
        ? '-50%'
        : '-100%';
  return `translate(${horizontal}, ${vertical})`;
};

/** 按画幅筛模板（列表 / 套用 / 预览共用，绝不跨画幅） */
export const templatesByOrientation = (templates: TemplatePreset[], orientation: TemplateOrientation) =>
  templates.filter((t) => t.orientation === orientation);

/** 预览层「切画幅」= 切到同 family 的另一套模板；没有就取该画幅第一套 */
export const pairTemplate = (
  templates: TemplatePreset[],
  current: TemplatePreset,
  orientation: TemplateOrientation,
): TemplatePreset | null => {
  if (current.orientation === orientation) return current;
  return (
    templates.find((t) => t.family === current.family && t.orientation === orientation) ??
    templates.find((t) => t.orientation === orientation) ??
    null
  );
};

/** 跨页续接：模板集 / 项目行 / 画幅 / 已套用模板，变更即落盘（桌面端落到 config.json） */
useStartStore.subscribe((s) => {
  writePersistedState('start', {
    templates: s.templates,
    projects: s.projects,
    canvasOrientation: s.canvasOrientation,
    appliedTemplateId: s.appliedTemplateId,
    appliedOverrides: s.appliedOverrides,
  } satisfies PersistedStart);
});
