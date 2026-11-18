import type {
  AiPoint,
  ComboEstimate,
  DesktopPipelineResult,
  MaterialTagsResult,
} from '../desktop/bridge';
import { create } from 'zustand';
import { readPersistedState, writePersistedState } from '../core/desktop-state';

export type CandidateDecision = 'accepted' | 'pending' | 'rejected';
export type DeskTab = 'candidates' | 'compose' | 'delivery';
export type DecisionsByProject = Record<string, Record<string, CandidateDecision>>;
export const SELECTION_STATE_KEY = 'selection.v3.1';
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
  };
}

function pruneDecisions(
  decisions: Record<string, CandidateDecision>,
  points: readonly AiPoint[],
): Record<string, CandidateDecision> {
  const pointIds = new Set(points.map((point) => point.point_id));
  return Object.fromEntries(Object.entries(decisions).filter(([pointId]) => pointIds.has(pointId)));
}

export type LoadSelectionProject = Pick<SelectionProjectState, 'projectId' | 'title' | 'materialDir' | 'workDir'>
  & Partial<Omit<SelectionProjectState, 'projectId' | 'title' | 'materialDir' | 'workDir' | 'decisions'>>;

export interface SelectionStoreState extends SelectionProjectState {
  tab: DeskTab;
  decisionsByProject: DecisionsByProject;
  persistenceError: string | null;
  setTab: (tab: DeskTab) => void;
  loadProject: (project: LoadSelectionProject) => void;
  updateProject: (patch: Partial<Omit<SelectionProjectState, 'projectId' | 'decisions'>>) => void;
  setPoints: (points: AiPoint[]) => void;
  setDecision: (pointId: string, requested: Exclude<CandidateDecision, 'pending'>) => void;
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
        const decisions = { ...(get().decisionsByProject[project.projectId] ?? {}) };
        set({ ...initialSelectionProject(project.projectId), ...project, decisions, persistenceError: null });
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
    };
  });
}
