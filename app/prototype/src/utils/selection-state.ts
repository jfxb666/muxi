import type {
  AiPoint,
  ComboEstimate,
  DesktopPipelineResult,
  MaterialTagsResult,
} from '../desktop/bridge';
import { create } from 'zustand';
import { readPersistedState, writePersistedState } from '../core/desktop-state';
import {
  DEFAULT_COMPOSE_PREFS,
  applyComposeInput,
  applyStartEngine,
  moveCombo,
  toggleComboSelection,
  type ComboState,
  type ComposeInput,
  type ComposePrefs,
  type StartEngine,
} from './selection-compose';

export type CandidateDecision = 'accepted' | 'pending' | 'rejected';
export type DeskTab = 'candidates' | 'compose' | 'delivery';
export type DecisionsByProject = Record<string, Record<string, CandidateDecision>>;
export const SELECTION_STATE_KEY = 'selection.v3.1';
/** 最近打开的工程:独立页面跳转后 store 是内存态,靠这条记录回填当前工程 */
export const RECENT_PROJECT_KEY = 'selection.v3.1.recent';

/** 只接受真实工程 id;脏数据返回 null,不猜工程 */
export function parseRecentProject(value: unknown): { projectId: string } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.projectId !== 'string' || record.projectId.trim() === '') return null;
  return { projectId: record.projectId };
}
export type AcceptanceStatus = 'need-more' | 'ready' | 'over-limit';

export interface AcceptedSummary {
  count: number;
  durationSec: number;
  averageScore: number | null;
  status: AcceptanceStatus;
  remaining: number;
}

export function summarizeAccepted(
  points: readonly AiPoint[],
  decisions: Readonly<Record<string, CandidateDecision | undefined>>,
): AcceptedSummary {
  const accepted = points.filter((point) => decisions[point.point_id] === 'accepted');
  const count = accepted.length;
  const durationSec = accepted.reduce(
    (total, point) => total + (point.end_ms - point.start_ms) / 1000,
    0,
  );
  const averageScore = count === 0
    ? null
    : accepted.reduce((total, point) => total + point.score, 0) / count;
  const status: AcceptanceStatus = count < 8 ? 'need-more' : count > 20 ? 'over-limit' : 'ready';

  return {
    count,
    durationSec,
    averageScore,
    status,
    remaining: Math.max(0, 8 - count),
  };
}

export interface SelectionProjectState {
  projectId: string;
  title: string;
  materialDir: string;
  workDir: string;
  points: AiPoint[];
  tags: MaterialTagsResult | null;
  estimate: ComboEstimate | null;
  paramOverrides: Record<string, unknown>;
  selection: number[];
  order: number[];
  runResult: DesktopPipelineResult | null;
  analyzing: boolean;
  generating: boolean;
  analysisMode: 'deep' | 'quick' | null;
  decisions: Record<string, CandidateDecision>;
  /** 组合网格偏好(排序/状态优先/智能挑条数),随工程隔离,不持久化到磁盘 */
  composePrefs: ComposePrefs;
  /** 是否由「全部选上」得到,用于按钮高亮;不是新的勾选语义 */
  pickedAll: boolean;
}

export interface SelectionPersistedV1 {
  version: 1;
  decisionsByProject: DecisionsByProject;
}

export function cycleDecision(current: CandidateDecision | undefined): CandidateDecision {
  if (!current || current === 'rejected') return 'accepted';
  return current === 'accepted' ? 'pending' : 'rejected';
}

export function toggleDecision(
  current: CandidateDecision | undefined,
  requested: Exclude<CandidateDecision, 'pending'>,
): CandidateDecision {
  return current === requested ? 'pending' : requested;
}

const DECISIONS = new Set<CandidateDecision>(['accepted', 'pending', 'rejected']);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function sanitizeDecisions(value: unknown): Record<string, CandidateDecision> {
  if (!isRecord(value)) return {};
  const result: Record<string, CandidateDecision> = {};
  for (const [pointId, decision] of Object.entries(value)) {
    if (typeof decision === 'string' && DECISIONS.has(decision as CandidateDecision)) {
      result[pointId] = decision as CandidateDecision;
    }
  }
  return result;
}

export function parseSelectionPersisted(raw: unknown): SelectionPersistedV1 {
  const empty: SelectionPersistedV1 = { version: 1, decisionsByProject: {} };
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.decisionsByProject)) return empty;
    const decisionsByProject: DecisionsByProject = {};
    for (const [projectId, decisions] of Object.entries(parsed.decisionsByProject)) {
      if (projectId === '__proto__' || projectId === 'prototype' || projectId === 'constructor') continue;
      if (!isRecord(decisions)) continue;
      decisionsByProject[projectId] = sanitizeDecisions(decisions);
    }
    return { version: 1, decisionsByProject };
  } catch {
    return empty;
  }
}

export function serializeSelectionPersisted(decisionsByProject: DecisionsByProject): SelectionPersistedV1 {
  return {
    version: 1,
    decisionsByProject: Object.fromEntries(
      Object.entries(decisionsByProject).map(([projectId, decisions]) => [projectId, sanitizeDecisions(decisions)]),
    ),
  };
}

export function initialSelectionProject(projectId: string): SelectionProjectState {
  return {
    projectId,
    title: '',
    materialDir: '',
    workDir: '',
    points: [],
    tags: null,
    estimate: null,
    paramOverrides: {},
    selection: [],
    order: [],
    runResult: null,
    analyzing: false,
    generating: false,
    analysisMode: null,
    decisions: {},
    composePrefs: { ...DEFAULT_COMPOSE_PREFS },
    pickedAll: false,
  };
}

function pruneDecisions(
  decisions: Record<string, CandidateDecision>,
  points: readonly AiPoint[],
): Record<string, CandidateDecision> {
  const pointIds = new Set(points.map((point) => point.point_id));
  return Object.fromEntries(Object.entries(decisions).filter(([pointId]) => pointIds.has(pointId)));
}

/** 桥返回的工程摘要(projectCurrent / projectOpen) */
export interface OpenedProjectLike {
  id: string;
  title: string;
  sourceDir: string;
  workDir: string;
}

/**
 * 重新打开最近工程,拿到真实工程信息。
 * 桌面壳内 projectCurrent 优先;独立页整页跳转后主进程无内存态 → 退回最近工程记录再 projectOpen。
 * 拿不到工程返回 null,不凭记忆猜工程。
 */
export async function openCurrentProject(api: {
  projectCurrent?: () => Promise<OpenedProjectLike | null>;
  loadState?: (key: string) => Promise<unknown>;
  projectOpen?: (input: { projectId: string }) => Promise<{ ok: boolean; project: OpenedProjectLike | null } | null>;
} | null | undefined): Promise<OpenedProjectLike | null> {
  const current = await api?.projectCurrent?.().catch(() => null);
  if (current?.id) return current;
  const recent = parseRecentProject(await api?.loadState?.(RECENT_PROJECT_KEY).catch(() => null));
  if (!recent) return null;
  const opened = await api?.projectOpen?.({ projectId: recent.projectId }).catch(() => null);
  if (!opened?.ok || !opened.project?.id) return null;
  return opened.project;
}
export type LoadSelectionProject = Pick<SelectionProjectState, 'projectId' | 'title' | 'materialDir' | 'workDir'>
  & Partial<Omit<SelectionProjectState, 'projectId' | 'title' | 'materialDir' | 'workDir' | 'decisions'>>;

export interface SelectionStoreState extends SelectionProjectState {
  tab: DeskTab;
  decisionsByProject: DecisionsByProject;
  persistenceError: string | null;
  setTab: (tab: DeskTab) => void;
  loadProject: (project: LoadSelectionProject) => void;
  /** 记住最近工程(独立页跳转后回填用);真实工程 id 才写 */
  /** 记住最近工程;返回写入 promise,整页跳转前需 await 刷盘 */
  rememberProject: (projectId: string) => Promise<boolean>;
  updateProject: (patch: Partial<Omit<SelectionProjectState, 'projectId' | 'decisions'>>) => void;
  setPoints: (points: AiPoint[]) => void;
  setDecision: (pointId: string, requested: Exclude<CandidateDecision, 'pending'>) => void;
  /** 预估回包落地:保留仍存在的勾选/顺序,不替我全选 */
  applyEstimate: (estimate: ComboEstimate | null, input?: ComposeInput) => void;
  setComposePrefs: (prefs: Partial<ComposePrefs>) => void;
  toggleCombo: (no: number) => void;
  pickAllCombos: () => void;
  clearComboSelection: () => void;
  applyStartEngineToCombos: (engine: StartEngine) => void;
  moveComboOrder: (index: number, delta: number) => void;
  setSelection: (selection: number[], order?: number[]) => void;
}

function comboStateOf(state: SelectionProjectState): ComboState {
  return {
    estimate: state.estimate,
    selection: state.selection,
    order: state.order,
    pickedAll: state.pickedAll,
    prefs: state.composePrefs,
  };
}

const persisted = parseSelectionPersisted(readPersistedState<unknown>(SELECTION_STATE_KEY, undefined));

/** Independent factory supports project-isolation tests; production uses the singleton below. */
export function createSelectionStore() {
  return create<SelectionStoreState>((set, get) => {
    const persist = (decisionsByProject: DecisionsByProject) => {
      void writePersistedState(SELECTION_STATE_KEY, serializeSelectionPersisted(decisionsByProject)).then((saved) => {
        set({ persistenceError: saved ? null : '候选判断保存失败，请重试；当前页面内的选择仍保留。' });
      });
    };

    return {
      ...initialSelectionProject(''),
      tab: 'candidates',
      decisionsByProject: structuredClone(persisted.decisionsByProject),
      persistenceError: null,
      setTab: (tab) => set({ tab }),
      loadProject: (project) => {
        void get().rememberProject(project.projectId);
        const decisions = { ...(get().decisionsByProject[project.projectId] ?? {}) };
        set({ ...initialSelectionProject(project.projectId), ...project, decisions, persistenceError: null });
      },
      rememberProject: (projectId) => {
        const id = String(projectId ?? '').trim();
        if (id === '') return Promise.resolve(false);
        return writePersistedState(RECENT_PROJECT_KEY, { projectId: id });
      },
      updateProject: (patch) => set(patch),
      setPoints: (points) => {
        const state = get();
        const decisions = pruneDecisions(state.decisions, points);
        const decisionsByProject = { ...state.decisionsByProject, [state.projectId]: decisions };
        set({ points, decisions, decisionsByProject });
        persist(decisionsByProject);
      },
      setDecision: (pointId, requested) => {
        const state = get();
        if (!state.projectId || !state.points.some((point) => point.point_id === pointId)) return;
        const next = toggleDecision(state.decisions[pointId], requested);
        const decisions = { ...state.decisions };
        if (next === 'pending') delete decisions[pointId];
        else decisions[pointId] = next;
        const decisionsByProject = { ...state.decisionsByProject, [state.projectId]: decisions };
        set({ decisions, decisionsByProject, persistenceError: null });
        persist(decisionsByProject);
      },
      applyEstimate: (estimate, input) => {
        const next = applyComposeInput(comboStateOf(get()), estimate, input ?? null);
        set({
          estimate: next.estimate,
          selection: next.selection,
          order: next.order,
          pickedAll: next.pickedAll,
          composePrefs: next.prefs,
        });
      },
      setComposePrefs: (prefs) => {
        const state = get();
        set({ composePrefs: { ...state.composePrefs, ...prefs } });
      },
      toggleCombo: (no) => {
        const next = toggleComboSelection(comboStateOf(get()), no);
        set({ selection: next.selection, order: next.order, pickedAll: next.pickedAll });
      },
      pickAllCombos: () => {
        const next = applyStartEngine(comboStateOf(get()), 'all');
        set({ selection: next.selection, order: next.order, pickedAll: next.pickedAll });
      },
      clearComboSelection: () => {
        const next = applyStartEngine(comboStateOf(get()), 'none');
        set({ selection: next.selection, order: next.order, pickedAll: next.pickedAll });
      },
      applyStartEngineToCombos: (engine) => {
        const next = applyStartEngine(comboStateOf(get()), engine);
        set({ selection: next.selection, order: next.order, pickedAll: next.pickedAll });
      },
      moveComboOrder: (index, delta) => {
        const state = get();
        set({ order: moveCombo(state.order, index, delta), pickedAll: false });
      },
      setSelection: (selection, order) => {
        const state = get();
        const live = new Set((state.estimate?.combos ?? []).map((row) => row.no));
        const kept = [...new Set(selection)].filter((no) => live.has(no));
        const nextOrder = (order ?? state.order).filter((no) => kept.includes(no));
        for (const no of kept) if (!nextOrder.includes(no)) nextOrder.push(no);
        set({ selection: kept, order: nextOrder, pickedAll: false });
      },
    };
  });
}
