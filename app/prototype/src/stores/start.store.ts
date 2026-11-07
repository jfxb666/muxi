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
  source: TemplateSource;
  createdAt: string;
}

/** 样例剧名（预览用，真实项目取项目剧名） */
export const TITLE_SAMPLE = '夜色沉溺';

export const templateElementCount = (tpl: TemplatePreset) => tpl.elements.length;

/** 原片自带烧录字幕占位区（底部 y78–95%），模板元素不应占用 */
export const SUBTITLE_ZONE = { top: 78, bottom: 95 };
/** 安全边距：元素包围盒距画布边缘的推荐留白（百分比） */
export const SAFE_MARGIN = 4;

export const isInSubtitleZone = (element: TemplateElement) =>
  element.y >= SUBTITLE_ZONE.top && element.y <= SUBTITLE_ZONE.bottom;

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

export interface StartPageState {
  isHelpOpen: boolean;
  toastMessage: string;
  hasLastProject: boolean;
  newGlowKey: number;

  projects: ProjectRow[];
  /** 演示期模板预设已清空；真实模板 = config.template.video（desktop.getConfig 读取），抠图与注入在产线运行时执行 */
  templates: TemplatePreset[];
  /** 模板抽屉（页内，不占路由） */
  isTemplateOpen: boolean;
  /** 模板导入弹层 */
  isTemplateImportOpen: boolean;
  /** 兼容保留（历史消费点仍引用）：演示套用流程已删，恒为 null / 空 */
  appliedTemplateId: string | null;
  appliedOverrides: Record<string, string>;

  toggleHelp: (open?: boolean) => void;
  showToast: (msg: string) => void;
  triggerNewGlow: () => void;
  setHasLastProject: (v: boolean) => void;

  setTemplateOpen: (open: boolean) => void;
  setTemplateImportOpen: (open: boolean) => void;
  clearAppliedTemplate: () => void;
  setAppliedOverride: (elementId: string, content: string) => void;

  openProject: (id: string) => void;
  duplicateProject: (id: string) => void;
  removeProject: (id: string) => void;
  /** 重建后刷新项目行上的切点表版本与快照数 */
  markProjectRebuilt: (id: string, version: string) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 跨页 / 跨次启动续接：项目行。
 * 桌面端写进主进程 userData/config.json（桌面壳里六页同树，切页本身已不再依赖落盘）。
 * 模板不再走页面级持久化：真实模板视频 = config.template.video，读写走 desktop.getConfig / setConfig。
 */
const LS_KEY = 'slicebench.start.v1';

interface PersistedStart {
  projects?: ProjectRow[];
}

const persisted = readPersistedState<PersistedStart>('start', {}, LS_KEY);

export const useStartStore = create<StartPageState>((set) => ({
  isHelpOpen: false,
  toastMessage: '',
  hasLastProject: true,
  newGlowKey: 0,
  projects: persisted.projects ?? INITIAL_PROJECTS,
  templates: [],
  isTemplateOpen: false,
  isTemplateImportOpen: false,
  appliedTemplateId: null,
  appliedOverrides: {},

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

  setTemplateOpen: (open) => set({ isTemplateOpen: open }),
  setTemplateImportOpen: (open) => set({ isTemplateImportOpen: open }),

  clearAppliedTemplate: () => set({ appliedTemplateId: null, appliedOverrides: {} }),

  setAppliedOverride: (elementId, content) =>
    set((s) => ({ appliedOverrides: { ...s.appliedOverrides, [elementId]: content } })),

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

/** 跨页续接：项目行，变更即落盘（桌面端落到 config.json）；模板真实状态走 config.template.video，不在这里持久化 */
useStartStore.subscribe((s) => {
  writePersistedState('start', {
    projects: s.projects,
  } satisfies PersistedStart);
});
