/**
 * 项目库行式状态（W1.3 E1 / v5 五步）：ProjectSummary + task.store 切片 → 迷你五节点 + 语境化按钮。
 * 复用 pipeline-stage 的节点语义；项目库没有实时 store 切片，
 * 用工程 stage / 任务中心状态近似推导，并给出下一步动作。
 */
import type { PipelineNodeState } from './pipeline-stage';

/** 语境化动作：未识别→识别；识别中→查看队列；已识别→继续(高光)；可导出→出片 */
export type ProjectRowAction = 'analyze' | 'queue' | 'continue' | 'export';

export interface ProjectRowStatus {
  /** 迷你五节点：素材/识别/高光/组合/导出 */
  nodes: { key: 'import' | 'analyze' | 'mark' | 'compose' | 'export'; state: PipelineNodeState }[];
  /** 语境化主按钮 */
  action: ProjectRowAction;
  actionLabel: string;
  /** 该按钮点击后进入的工作台阶段 */
  targetStage: 1 | 2 | 3 | 4 | 5;
  /** 分析任务运行中（按钮与徽标共用） */
  analyzing: boolean;
}

export interface ProjectRowInput {
  /** 工程进度：v5 五步 1 素材 / 2 识别 / 3 高光 / 4 组合 / 5 导出（兼容旧 1..3 值） */
  stage: number;
  /** 与该工程标题匹配的运行中分析任务（task.store 切片） */
  analysisRunning: boolean;
}

export const PROJECT_ACTION_LABEL: Record<ProjectRowAction, string> = {
  analyze: '识别',
  queue: '查看队列',
  continue: '继续',
  export: '出片',
};

const node = (key: ProjectRowStatus['nodes'][number]['key'], state: PipelineNodeState) => ({
  key,
  state,
});

/**
 * 旧持久值(1..3 三段)按语义映射到五步:{1→1 素材, 2→3 高光, 3→4 组合}。
 * 注:registry.stage 当前只可能收到旧三段值(渲染层暂无 stage 回写),
 * 五步值经 store 内存流转,不落 registry,因此 1..3 恒按旧值解释。
 */
const LEGACY_STAGE_MAP: Record<number, number> = { 1: 1, 2: 3, 3: 4 };

export function deriveProjectRowStatus(input: ProjectRowInput): ProjectRowStatus {
  const raw = Math.round(Number(input.stage) || 1);
  const stage = LEGACY_STAGE_MAP[raw] ?? Math.min(5, Math.max(1, raw));
  const analyzed = stage >= 3;

  const nodes: ProjectRowStatus['nodes'] = [
    node('import', 'done'),
    node('analyze', input.analysisRunning ? 'active' : analyzed ? 'done' : 'blocked'),
    node('mark', stage >= 4 ? 'done' : analyzed ? 'blocked' : 'blocked'),
    node('compose', stage >= 5 ? 'done' : analyzed ? 'blocked' : 'blocked'),
    node('export', stage >= 5 ? 'blocked' : 'blocked'),
  ];

  let action: ProjectRowAction;
  if (input.analysisRunning) action = 'queue';
  else if (!analyzed) action = 'analyze';
  else if (stage >= 5) action = 'export';
  else action = 'continue';

  const targetStage: 1 | 2 | 3 | 4 | 5 =
    action === 'queue' ? 2 : action === 'analyze' ? 2 : action === 'continue' ? 3 : 5;

  return {
    nodes,
    action,
    actionLabel: PROJECT_ACTION_LABEL[action],
    targetStage,
    analyzing: input.analysisRunning,
  };
}
