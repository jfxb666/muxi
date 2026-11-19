/**
 * PRD v4.3 §9.1 事件契约的纯函数侧:phase 归一、stage 归一、事件→本地 Job 行。
 * 与主进程 job-events.cjs 同一套规则,前端在「快照未到」时用它兜底,保证不猜阶段。
 * 纯函数、零 React、零副作用。
 */
import type { JobViewPayload, TaskProgressEvent } from '../desktop/bridge';

const LEGACY_PHASE: Record<string, string> = {
  run: 'running',
  running: 'running',
  start: 'start',
  probing: 'running',
  done: 'done',
  error: 'error',
};

const LEGACY_STAGE: Record<string, string> = {
  ai: 'llm-batch',
  batch: 'llm-batch',
  'llm-batch': 'llm-batch',
  legacy: 'snapshot',
};

const STAGE_NAMES = new Set([
  'probe', 'ocr', 'merge', 'plan', 'validate', 'draft', 'verify',
  'template', 'snapshot', 'render', 'llm-batch',
]);

export function normalizePhase(phase: unknown): 'start' | 'running' | 'done' | 'error' {
  const raw = String(phase ?? '').trim().toLowerCase();
  return (LEGACY_PHASE[raw] as 'start' | 'running' | 'done' | 'error') ?? 'running';
}

export function normalizeStage(stage: unknown): string {
  const raw = String(stage ?? '').trim().toLowerCase();
  if (!raw) return '';
  if (STAGE_NAMES.has(raw)) return raw;
  return LEGACY_STAGE[raw] ?? '';
}

export function kindOfTask(task: unknown): 'pipeline' | 'ai-analyze' | 'analysis' {
  if (task === 'pipeline') return 'pipeline';
  if (task === 'ai-analyze') return 'ai-analyze';
  return 'analysis';
}

/**
 * 一条事件里「阶段」的唯一来源:stage 优先,其次 pipelineTask,最后才可能是 phase
 * (老脚本把阶段写进 phase)。task 是链路名,永远不作为阶段。
 */
export function stageFromEvent(event: TaskProgressEvent): string {
  return normalizeStage(event.stage) || normalizeStage(event.pipelineTask) || normalizeStage(event.phase);
}