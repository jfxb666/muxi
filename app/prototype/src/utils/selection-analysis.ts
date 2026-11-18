import type {
  AiAnalyzeResult,
  AiPoint,
  AnalysisRunResult,
  MaterialTagsResult,
  ProjectCommandResult,
  ProjectConfigResponse,
  ProjectSummary,
} from '../desktop/bridge';
import { orderProjectsWithCurrentFirst } from './library-order';

export type ScanMode = 'deep' | 'quick';

export function filterAndOrderProjects(
  projects: ProjectSummary[],
  currentId: string | null,
  query: string,
): ProjectSummary[] {
  const keyword = query.trim().toLocaleLowerCase();
  const filtered = keyword
    ? projects.filter((item) => `${item.title}\n${item.sourceDir}\n${item.id}`.toLocaleLowerCase().includes(keyword))
    : projects;
  return orderProjectsWithCurrentFirst(filtered, currentId);
}

export function scanModeConfig(mode: ScanMode): { llmEnabled: boolean } {
  return { llmEnabled: mode === 'deep' };
}

interface CreateProjectApi {
  projectCreate(payload: { sourceDir: string; title?: string }): Promise<ProjectCommandResult>;
  setProjectConfig(patch: Record<string, unknown>): Promise<ProjectConfigResponse>;
  projectOpen(payload: { projectId: string }): Promise<ProjectCommandResult>;
}

/** Persist the scan mode before opening the project; analysis is deliberately owned by the workbench. */
export async function createProjectWithMode(
  api: CreateProjectApi,
  input: { sourceDir: string; title?: string; mode: ScanMode },
): Promise<ProjectCommandResult> {
  const created = await api.projectCreate({ sourceDir: input.sourceDir, title: input.title?.trim() || undefined });
  if (!created.ok || !created.project) return created;
  await api.setProjectConfig(scanModeConfig(input.mode));
  return api.projectOpen({ projectId: created.project.id });
}

interface AnalysisApi {
  materialTags(): Promise<MaterialTagsResult>;
  analysisRun(): Promise<AnalysisRunResult>;
  aiAnalyze(): Promise<AiAnalyzeResult>;
}

export interface AnalysisFlowResult {
  ok: boolean;
  canceled?: boolean;
  reason: string;
  points: AiPoint[];
  warnings: string[];
  ranPreparation: boolean;
  usedCloud?: boolean;
}

export async function runProjectAnalysis(api: AnalysisApi): Promise<AnalysisFlowResult> {
  const tags = await api.materialTags();
  let ranPreparation = false;
  if (!tags.ok) {
    ranPreparation = true;
    const prepared = await api.analysisRun();
    if (!prepared.ok) {
      return {
        ok: false,
        canceled: prepared.canceled,
        reason: prepared.reason || '素材预处理失败',
        points: prepared.points,
        warnings: [],
        ranPreparation,
      };
    }
  }
  const analyzed = await api.aiAnalyze();
  return {
    ok: analyzed.ok,
    canceled: 'canceled' in analyzed ? Boolean(analyzed.canceled) : undefined,
    reason: analyzed.reason,
    points: analyzed.points,
    warnings: analyzed.warnings,
    ranPreparation,
    usedCloud: analyzed.used,
  };
}
