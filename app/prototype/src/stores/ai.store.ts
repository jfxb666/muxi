import { create } from 'zustand';
import { desktop } from '../desktop/bridge';
import type { AiAnalyzeResult, AiPoint, ComboEstimate } from '../desktop/bridge';

/**
 * AI 工作台 store：标记点全部来自桌面桥接（aiAnalyze / getAiPoints / setAiPoints /
 * comboEstimate），浏览器直开（无 window.desktop）时降级为空态，不造任何演示点。
 *
 * batchRunning 由 analyzing 派生并同步维护，剪辑页 cut.page.tsx 现有读取保持不变。
 */
export interface AiWorkbenchState {
  open: boolean;
  /** 兼容剪辑页读取：由 analyzing 派生并同步，表示 AI 识别在跑 */
  batchRunning: boolean;

  points: AiPoint[];
  /** 首次/手动刷新读取标记点与组合预估中 */
  loading: boolean;
  /** AI 识别进行中 */
  analyzing: boolean;
  /** 保存标记点进行中 */
  saving: boolean;
  /** 持久化错误（带可执行下一步），clearError 可关闭 */
  error: string;
  /** 组合器实时预估 */
  estimate: ComboEstimate | null;

  /** 最近一次 aiAnalyze 结果元信息，用于如实展示 LLM 使用情况 */
  used: boolean;
  cacheHit: boolean;
  reason: string;
  warnings: string[];
  /** 运行/保存中的进度文案 */
  statusText: string;

  setOpen: (open: boolean) => void;
  /** 读取 getAiPoints + comboEstimate */
  refresh: () => Promise<void>;
  /** aiAnalyze 后刷新标记点与预估 */
  analyze: () => Promise<void>;
  updatePoint: (pointId: string, patch: Partial<AiPoint>) => void;
  removePoint: (pointId: string) => void;
  addPoint: (point: AiPoint) => void;
  /** 在 narration_candidates 里轮换并写 assigned_narration */
  cycleNarration: (pointId: string) => void;
  /** 直接编辑 assigned_narration */
  editNarration: (pointId: string, text: string) => void;
  /** setAiPoints 落盘 */
  persist: () => Promise<void>;
  clearError: () => void;
}

const errText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

export const useAiStore = create<AiWorkbenchState>((set, get) => ({
  open: false,
  batchRunning: false,

  points: [],
  loading: false,
  analyzing: false,
  saving: false,
  error: '',
  estimate: null,

  used: false,
  cacheHit: false,
  reason: '',
  warnings: [],
  statusText: '',

  setOpen: (open) => set({ open }),

  refresh: async () => {
    if (!desktop?.getAiPoints || !desktop?.comboEstimate) {
      // 浏览器直开：没有桌面桥，保持空态，不构造任何数据
      set({
        points: [],
        estimate: null,
        loading: false,
        statusText: '浏览器预览：标记点需桌面应用读取',
      });
      return;
    }
    if (get().loading) return;
    set({ loading: true });
    try {
      const [points, estimate] = await Promise.all([
        desktop.getAiPoints(),
        desktop.comboEstimate(),
      ]);
      set({
        points: Array.isArray(points) ? points : [],
        estimate,
        loading: false,
      });
    } catch (err) {
      set({
        loading: false,
        error: `读取标记点失败：${errText(err)}。请确认已运行分析，或点击「刷新」重试。`,
        statusText: '',
      });
    }
  },

  analyze: async () => {
    if (!desktop?.aiAnalyze) {
      set({ error: '浏览器预览：AI 识别需在桌面应用内运行' });
      return;
    }
    if (get().analyzing) return;
    set({
      analyzing: true,
      batchRunning: true,
      error: '',
      statusText: '正在识别高光 / 钩子 / 旁白，读取台词表并生成标记点…',
    });
    try {
      const result: AiAnalyzeResult = await desktop.aiAnalyze();
      set({
        analyzing: false,
        batchRunning: false,
        used: Boolean(result.used),
        cacheHit: Boolean(result.cacheHit),
        reason: String(result.reason || ''),
        warnings: Array.isArray(result.warnings) ? result.warnings : [],
        statusText: '',
        error: result.ok
          ? ''
          : `${result.reason || 'AI 识别未完成'}。请先完成「理解」步骤运行分析，再重试识别。`,
      });
      // aiAnalyze 后统一刷新：标记点以主进程落盘为准，并联动组合预估
      await get().refresh();
    } catch (err) {
      set({
        analyzing: false,
        batchRunning: false,
        statusText: '',
        error: `AI 识别失败：${errText(err)}。请检查 API Key 与分析产物后重试。`,
      });
    }
  },

  updatePoint: (pointId, patch) =>
    set((state) => ({
      points: state.points.map((p) =>
        p.point_id === pointId ? { ...p, ...patch } : p,
      ),
    })),

  removePoint: (pointId) =>
    set((state) => ({
      points: state.points.filter((p) => p.point_id !== pointId),
    })),

  addPoint: (point) =>
    set((state) => ({ points: [...state.points, point] })),

  cycleNarration: (pointId) =>
    set((state) => ({
      points: state.points.map((p) => {
        if (p.point_id !== pointId) return p;
        const candidates = p.narration_candidates ?? [];
        if (candidates.length === 0) return p;
        const current = candidates.indexOf(p.assigned_narration ?? '');
        const next = candidates[(current + 1) % candidates.length];
        return { ...p, assigned_narration: next };
      }),
    })),

  editNarration: (pointId, text) =>
    set((state) => ({
      points: state.points.map((p) =>
        p.point_id === pointId ? { ...p, assigned_narration: text } : p,
      ),
    })),

  persist: async () => {
    if (!desktop?.setAiPoints) {
      set({ error: '浏览器预览：标记点不可保存，请在桌面应用内操作' });
      return;
    }
    if (get().saving) return;
    set({ saving: true, statusText: '正在保存标记点…' });
    try {
      const ok = await desktop.setAiPoints(get().points);
      set({
        saving: false,
        statusText: ok ? '已保存标记点' : '',
        error: ok
          ? ''
          : '保存标记点失败：主进程未写入。请检查工作目录权限与磁盘空间后重试。',
      });
      if (ok) await get().refresh();
    } catch (err) {
      set({
        saving: false,
        statusText: '',
        error: `保存标记点失败：${errText(err)}。请重试或检查桌面应用是否在运行。`,
      });
    }
  },

  clearError: () => set({ error: '' }),
}));
