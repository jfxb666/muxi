/**
 * 项目库行式状态（W1.3 E1）：ProjectSummary + task.store 切片 → 迷你四节点 + 语境化按钮。
 * 复用 pipeline-stage 的节点语义；项目库没有实时 store 切片，
 * 用工程 stage / 任务中心状态近似推导，并给出下一步动作。
 */
import type { PipelineNodeState } from './pipeline-stage';

/** 语境化动作：未分析→分析；分析中→查看队列；已分析→继续(stage2)；可成片→出片(stage3) */
export type ProjectRowAction = 'analyze' | 'queue' | 'continue' | 'export';

export interface ProjectRowStatus {
  /** 迷你四节点：素材/分析/打点/成片 */
  nodes: { key: 'import' | 'analyze' | 'mark' | 'compose'; state: PipelineNodeState }[];
  /** 语境化主按钮 */
  action: ProjectRowAction;
  actionLabel: string;
  /** 该按钮点击后进入的工作台阶段 */
  targetStage: 1 | 2 | 3;
  /** 分析任务运行中（按钮与徽标共用） */
  analyzing: boolean;
}

export interface ProjectRowInput {
  /** 工程进度：1 素材 / 2 打点 / 3 成片 */
  stage: number;
  /** 与该工程标题匹配的运行中分析任务（task.store 切片） */
  analysisRunning: boolean;
}

export const PROJECT_ACTION_LABEL: Record<ProjectRowAction, string> = {
  analyze: '分析',
  queue: '查看队列',
  continue: '继续',
  export: '出片',
};

const node = (key: ProjectRowStatus['nodes'][number]['key'], state: PipelineNodeState) => ({
  key,
  state,
});

export function deriveProjectRowStatus(input: ProjectRowInput): ProjectRowStatus {
  const stage = Math.min(3, Math.max(1, Number(input.stage) || 1));
  const analyzed = stage >= 2;

  const nodes: ProjectRowStatus['nodes'] = [
    node('import', 'done'),
    node('analyze', input.analysisRunning ? 'active' : analyzed ? 'done' : 'blocked'),
    node('mark', analyzed ? 'done' : 'blocked'),
    node('compose', stage >= 3 ? 'done' : analyzed ? 'blocked' : 'blocked'),
  ];

  let action: ProjectRowAction;
  if (input.analysisRunning) action = 'queue';
  else if (!analyzed) action = 'analyze';
  else if (stage >= 3) action = 'export';
  else action = 'continue';

  const targetStage: 1 | 2 | 3 =
    action === 'queue' ? 1 : action === 'analyze' ? 1 : action === 'continue' ? 2 : 3;

  return {
    nodes,
    action,
    actionLabel: PROJECT_ACTION_LABEL[action],
    targetStage,
    analyzing: input.analysisRunning,
  };
}
