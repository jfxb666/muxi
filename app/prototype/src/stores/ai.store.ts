import { create } from 'zustand';
import { useAppStore } from './app.store';

export type AiBlockState = 'idle' | 'running' | 'done' | 'failed';

export interface HighlightCandidate {
  id: string;
  episode: string;
  line: string;
  timecode: string;
  reason: string;
  score: number;
  /** 对应切点表行 index（01–15），用于「回填到切点表」定位 */
  rowIndex: string;
  applied: boolean;
  /** 已提升到素材级，下次同一素材可直接复用 */
  materialLevel: boolean;
}

export interface NarrationLine {
  id: string;
  candidateId: string;
  episode: string;
  /** 对应切点表行 index（01–15），旁白挂在每条成片开头的高光段 */
  rowIndex: string;
  timecode: string;
  /** 当前选中句 */
  text: string;
  /** 同一条高光的候选句（切换用） */
  options: string[];
  optionIndex: number;
}

export interface NarrationStyle {
  id: string;
  name: string;
  hint: string;
  /** 自定义风格复用悬念版句式，仅换名称，不改结构 */
  custom?: boolean;
}

/** 旁白文本层落点：画面中部偏下，避开模板角标（一般在上方/右上） */
export const NARRATION_OVERLAY = {
  x: 50,
  y: 68,
  anchor: 'center' as const,
  durationSec: 5,
  fontSize: 30,
  weight: 700,
  color: '#FFFFFF',
  stroke: { color: '#0B0906', width: 3 },
  shadow: { color: '#000000', blur: 10 },
  background: { color: '#000000', opacity: 0.38, paddingX: 14, paddingY: 6 },
};

const stripTail = (text: string) => text.replace(/[。！？，、；：“”]/g, '').slice(0, 12);

const STYLE_SENTENCES: Record<string, (c: HighlightCandidate) => string[]> = {
  suspense: (c) => [
    `${c.episode} 这一幕先别划走，真正的反转在后头`,
    `他最后那句「${stripTail(c.line)}」，其实藏着答案`,
    `看到这里停一下，下一集的真相更狠`,
  ],
  impact: () => [
    `一句话当场翻盘，全场没有一个人敢出声`,
    `忍了三年的这口气，今天一次全部还清`,
    `当众撕破脸，这一巴掌等得实在太久`,
  ],
  snark: () => [
    `好家伙，这台词一出口我直接笑不活了`,
    `这波操作，编剧是真敢往下写啊`,
    `先别眨眼，下一秒剧情就开始离谱了`,
  ],
};

export const DEFAULT_NARRATION_STYLES: NarrationStyle[] = [
  { id: 'suspense', name: '悬念版', hint: '短句、留钩子' },
  { id: 'impact', name: '爽感版', hint: '直给冲突、一句话点爆点' },
  { id: 'snark', name: '吐槽版', hint: '口语化、带点俏皮' },
];

export const narrationSentences = (styleId: string, candidate: HighlightCandidate) => {
  const make = STYLE_SENTENCES[styleId] ?? STYLE_SENTENCES.suspense;
  return make(candidate);
};

export interface AiBlockMeta {
  state: AiBlockState;
  doneAt: string;
  cached: boolean;
  error: string;
  retryCount: number;
}

const nowHHMM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const DEFAULT_CANDIDATES: HighlightCandidate[] = [
  {
    id: 'hc-1',
    episode: 'E12',
    line: '你是我见过最倔强的人，但今天你走不出这扇门。',
    timecode: '04.2s',
    reason: '冲突直给 + 强压迫感，适合当开头钩子',
    score: 96,
    rowIndex: '01',
    applied: false,
    materialLevel: false,
  },
  {
    id: 'hc-2',
    episode: 'E18',
    line: '把婚戒摘下来，她不配戴我母亲传下的遗物。',
    timecode: '11.6s',
    reason: '羞辱式反转，打脸落点清晰',
    score: 93,
    rowIndex: '07',
    applied: false,
    materialLevel: false,
  },
  {
    id: 'hc-3',
    episode: 'E23',
    line: '当年车祸的刹车线，明明是你亲手剪断的！',
    timecode: '22.8s',
    reason: '信息量爆发，冲突双方直接对质',
    score: 91,
    rowIndex: '10',
    applied: false,
    materialLevel: false,
  },
  {
    id: 'hc-4',
    episode: 'E31',
    line: '我给你最后三秒钟，交出公章或者跳下去。',
    timecode: '31.4s',
    reason: '极限二选一，天然悬念点',
    score: 89,
    rowIndex: '11',
    applied: false,
    materialLevel: false,
  },
  {
    id: 'hc-5',
    episode: 'E37',
    line: '真千金回国第一天，所有财产全部冻结。',
    timecode: '18.0s',
    reason: '身份反差，开局即爆点',
    score: 87,
    rowIndex: '12',
    applied: false,
    materialLevel: false,
  },
  {
    id: 'hc-6',
    episode: 'E44',
    line: '顾总，实验室样本匹配率是百分之九十九点九！',
    timecode: '36.6s',
    reason: '数据型反转，适合做结尾悬念',
    score: 85,
    rowIndex: '14',
    applied: false,
    materialLevel: false,
  },
  {
    id: 'hc-7',
    episode: 'E48',
    line: '只要你肯回头，顾家少夫人的位置永远是你的。',
    timecode: '09.3s',
    reason: '情感拉扯，补足虐点',
    score: 82,
    rowIndex: '15',
    applied: false,
    materialLevel: false,
  },
];

const emptyMeta = (): AiBlockMeta => ({
  state: 'idle',
  doneAt: '',
  cached: false,
  error: '',
  retryCount: 0,
});

export interface AiWorkbenchState {
  open: boolean;
  /** 作用域：本项目未移除的集数与批次数 */
  scopeEpisodes: number;
  batchesTotal: number;
  batchDone: number;
  batchRunning: boolean;

  highlight: AiBlockMeta;
  plot: AiBlockMeta;
  narration: AiBlockMeta;

  candidates: HighlightCandidate[];
  narrationLines: NarrationLine[];
  narrationCopied: boolean;
  narrationStyles: NarrationStyle[];
  narrationStyleId: string;
  /** 已写入剪映草稿（前 5 秒文本层） */
  narrationApplied: boolean;

  setOpen: (open: boolean) => void;
  runHighlight: () => void;
  retryBatch: () => void;
  skipBatch: () => void;
  applyCandidate: (id: string) => void;
  applyAllCandidates: () => void;
  promoteCandidate: (id: string) => void;

  runPlot: () => void;
  rerunPlot: () => void;

  runNarration: () => void;
  editNarrationText: (id: string, text: string) => void;
  copyAllNarration: () => void;
  setNarrationStyle: (id: string) => void;
  addNarrationStyle: (name: string) => void;
  cycleNarrationOption: (id: string) => void;
  applyNarrationToDraft: () => void;
}

let batchTimer: ReturnType<typeof setInterval> | null = null;
let plotTimer: ReturnType<typeof setTimeout> | null = null;
let narrationTimer: ReturnType<typeof setTimeout> | null = null;
let copyTimer: ReturnType<typeof setTimeout> | null = null;

const clearBatchTimer = () => {
  if (batchTimer) {
    clearInterval(batchTimer);
    batchTimer = null;
  }
};

/** 剧情三段固定示例（含 ASR 原文与摘要） */
export const PLOT_STAGES = [
  {
    id: 'asr',
    label: 'ASR 提取',
    detail: 'E01–E50 · 本地识别 · 12,480 行台词',
    episode: 'E12',
    lines: ['当年若不是你弃我而去，又怎会有今天的局面？', '沈总，请自重，我们早就没有任何关系了。'],
  },
  {
    id: 'summary',
    label: '剧集摘要',
    detail: '每 3 集一段 · 共 17 段',
    episode: 'E23',
    lines: ['顾氏集团股权争夺升级，真千金身份在第 23 集当众揭开。'],
  },
  {
    id: 'episodes',
    label: '分集剧情',
    detail: '逐集 120–180 字 · 已生成 50/50 集',
    episode: 'E44',
    lines: ['亲子鉴定结果公布，匹配率 99.9%，董事会当场倒戈。'],
  },
  {
    id: 'titles',
    label: '成片标题 + 推荐理由',
    detail: '15 条 · 每条 1 标题 + 1 句理由',
    episode: 'E12',
    lines: [
      '第 01 条《门后的最后一句话》 · 开场高压对峙，3 秒立钩子',
      '第 07 条《婚戒落地的声音》 · 12 秒打脸，适合投流',
      '第 15 条《刹车线真相》 · 信息反转收尾，天然追更动机',
    ],
  },
];

export const useAiStore = create<AiWorkbenchState>((set, get) => ({
  open: false,
  scopeEpisodes: 47,
  batchesTotal: 6,
  batchDone: 0,
  batchRunning: false,

  // 高光默认已有一次结果，进入抽屉即可回填；点「重新运行」仍可切出四态
  highlight: {
    state: 'done',
    doneAt: '12:08',
    cached: false,
    error: '',
    retryCount: 0,
  },
  // 剧情分析默认命中缓存，进入抽屉即可看到「已完成（12:31）· 复用缓存」
  plot: {
    state: 'done',
    doneAt: '12:31',
    cached: true,
    error: '',
    retryCount: 0,
  },
  narration: emptyMeta(),

  candidates: DEFAULT_CANDIDATES,
  narrationLines: [],
  narrationCopied: false,
  narrationStyles: DEFAULT_NARRATION_STYLES,
  narrationStyleId: 'suspense',
  narrationApplied: false,

  setOpen: (open) => set({ open }),

  runHighlight: () => {
    clearBatchTimer();
    set((s) => ({
      batchDone: 0,
      batchRunning: true,
      highlight: { ...s.highlight, state: 'running', error: '' },
    }));
    let n = 0;
    batchTimer = setInterval(() => {
      n += 1;
      if (n === 4 && get().highlight.retryCount === 0) {
        clearBatchTimer();
        set((s) => ({
          batchDone: 3,
          batchRunning: false,
          highlight: {
            ...s.highlight,
            state: 'failed',
            retryCount: 1,
            error: '第 4/6 批：E18–E20 的 ASR 文本为空，模型未返回高光候选',
          },
        }));
        return;
      }
      if (n >= get().batchesTotal) {
        clearBatchTimer();
        set((s) => ({
          batchDone: s.batchesTotal,
          batchRunning: false,
          highlight: { ...s.highlight, state: 'done', doneAt: nowHHMM(), cached: false },
        }));
        return;
      }
      set({ batchDone: n });
    }, 360);
  },

  retryBatch: () => {
    clearBatchTimer();
    set((s) => ({
      batchRunning: true,
      highlight: { ...s.highlight, state: 'running', error: '' },
    }));
    let n = get().batchDone;
    batchTimer = setInterval(() => {
      n += 1;
      if (n >= get().batchesTotal) {
        clearBatchTimer();
        set((s) => ({
          batchDone: s.batchesTotal,
          batchRunning: false,
          highlight: { ...s.highlight, state: 'done', doneAt: nowHHMM() },
        }));
        return;
      }
      set({ batchDone: n });
    }, 360);
  },

  skipBatch: () => {
    clearBatchTimer();
    set((s) => ({
      batchDone: s.batchesTotal,
      batchRunning: false,
      highlight: { ...s.highlight, state: 'done', doneAt: nowHHMM() },
    }));
  },

  applyCandidate: (id) => {
    const candidate = get().candidates.find((c) => c.id === id);
    if (!candidate) return;
    set((s) => ({
      candidates: s.candidates.map((c) => (c.id === id ? { ...c, applied: true } : c)),
    }));
    // 真实回填：写入切点表对应行的结尾句，并触发 1 秒琥珀底渐隐高亮
    const app = useAppStore.getState();
    useAppStore.setState({
      timelineCuts: app.timelineCuts.map((cut) =>
        cut.index === candidate.rowIndex
          ? { ...cut, endLine: candidate.line, status: 'ok', statusText: undefined }
          : cut,
      ),
    });
    const row = app.timelineCuts.find((cut) => cut.index === candidate.rowIndex);
    if (row) app.flashRow(row.id);
  },

  applyAllCandidates: () => {
    const pending = get().candidates.filter((c) => !c.applied);
    if (pending.length === 0) return;
    set((s) => ({ candidates: s.candidates.map((c) => ({ ...c, applied: true })) }));
    const app = useAppStore.getState();
    useAppStore.setState({
      timelineCuts: app.timelineCuts.map((cut) => {
        const hit = pending.find((c) => c.rowIndex === cut.index);
        return hit ? { ...cut, endLine: hit.line, status: 'ok', statusText: undefined } : cut;
      }),
    });
    if (pending[0]) {
      const row = app.timelineCuts.find((cut) => cut.index === pending[0].rowIndex);
      if (row) app.flashRow(row.id);
    }
  },

  promoteCandidate: (id) =>
    set((s) => ({
      candidates: s.candidates.map((c) => (c.id === id ? { ...c, materialLevel: true } : c)),
    })),

  runPlot: () => {
    if (plotTimer) clearTimeout(plotTimer);
    set((s) => ({ plot: { ...s.plot, state: 'running', error: '' } }));
    plotTimer = setTimeout(() => {
      set((s) => ({ plot: { ...s.plot, state: 'done', doneAt: nowHHMM(), cached: false } }));
      plotTimer = null;
    }, 1600);
  },

  rerunPlot: () => {
    get().runPlot();
  },

  runNarration: () => {
    if (narrationTimer) clearTimeout(narrationTimer);
    const applied = get().candidates.filter((c) => c.applied);
    if (applied.length === 0) {
      set((s) => ({
        narration: {
          ...s.narration,
          state: 'failed',
          error: '未回填高光候选：请先在高光区块回填至少 1 条，再生成旁白',
        },
      }));
      return;
    }
    set((s) => ({ narration: { ...s.narration, state: 'running', error: '' }, narrationApplied: false }));
    narrationTimer = setTimeout(() => {
      const styleId = get().narrationStyleId;
      set((s) => ({
        narration: { ...s.narration, state: 'done', doneAt: nowHHMM() },
        narrationLines: applied.map((c) => {
          const options = narrationSentences(styleId, c);
          return {
            id: `narr-${c.id}`,
            candidateId: c.id,
            episode: c.episode,
            rowIndex: c.rowIndex,
            timecode: c.timecode,
            text: options[0],
            options,
            optionIndex: 0,
          };
        }),
        narrationApplied: false,
      }));
      narrationTimer = null;
    }, 1200);
  },

  editNarrationText: (id, text) =>
    set((s) => ({
      narrationApplied: false,
      narrationLines: s.narrationLines.map((line) =>
        line.id === id
          ? {
              ...line,
              text,
              options: line.options.map((option, i) => (i === line.optionIndex ? text : option)),
            }
          : line,
      ),
    })),

  copyAllNarration: () => {
    const all = get().narrationLines.map((line) => line.text).join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(all).catch(() => undefined);
    }
    set({ narrationCopied: true });
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      set({ narrationCopied: false });
      copyTimer = null;
    }, 1200);
  },

  setNarrationStyle: (id) =>
    set((s) => ({
      narrationStyleId: id,
      narrationApplied: false,
      narrationLines: s.narrationLines.map((line) => {
        const candidate = s.candidates.find((c) => c.id === line.candidateId);
        if (!candidate) return line;
        const options = narrationSentences(id, candidate);
        return { ...line, options, optionIndex: 0, text: options[0] };
      }),
    })),

  addNarrationStyle: (name) =>
    set((s) => {
      const id = `custom-${Date.now()}`;
      const style: NarrationStyle = {
        id,
        name: name.trim() || '自定义风格',
        hint: '自定义 · 复用悬念版句式',
        custom: true,
      };
      return {
        narrationStyles: [...s.narrationStyles, style],
        narrationStyleId: id,
        narrationApplied: false,
        narrationLines: s.narrationLines.map((line) => {
          const candidate = s.candidates.find((c) => c.id === line.candidateId);
          if (!candidate) return line;
          const options = narrationSentences(id, candidate);
          return { ...line, options, optionIndex: 0, text: options[0] };
        }),
      };
    }),

  cycleNarrationOption: (id) =>
    set((s) => ({
      narrationApplied: false,
      narrationLines: s.narrationLines.map((line) => {
        if (line.id !== id || line.options.length === 0) return line;
        const next = (line.optionIndex + 1) % line.options.length;
        return { ...line, optionIndex: next, text: line.options[next] };
      }),
    })),

  applyNarrationToDraft: () => {
    if (get().narrationLines.length === 0) return;
    set({ narrationApplied: true });
  },
}));
