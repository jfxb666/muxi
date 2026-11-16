/**
 * 产线状态带 selector（W1.2）：把 store 切片归纳为四节点状态，纯函数、零 React 依赖。
 * 规则（计划 W1.2）：
 * - 导入：materialDir 非空或 tags 非空 = done
 * - 分析：analyzing = active；tags 已到达 = done；分析任务失败 = blocked
 * - 打点：points > 0 = done，否则 blocked（上游就绪时）
 * - 成片：runPhase === 'done' = done；已勾选组合 = active；否则 blocked
 * - 任意节点对应任务失败 → 该节点 blocked + failed 标记（警示色数据源）
 */

/** 节点状态：done 已完成 / active 进行中 / blocked 不可用或失败 */
export type PipelineNodeState = 'done' | 'active' | 'blocked';

export interface PipelineNode {
  key: 'import' | 'analyze' | 'mark' | 'compose' | 'export';
  label: string;
  state: PipelineNodeState;
  /** active 节点呼吸点；done 节点 ✓；blocked 节点警示色 */
  active: boolean;
  /** 对应任务失败（blocked 且需要醒目提示） */
  failed: boolean;
}

/** selector 输入：只认需要的 store 切片，调用方从 oneclick/task store 摘取 */
export interface PipelineStageInput {
  materialDir: string;
  /** 分集网格数据（分析产出）；null = 尚未分析完成 */
  tags: unknown | null;
  analyzing: boolean;
  points: unknown[];
  /** 阶段 3 已勾选的组合序号 */
  selection: number[];
  runPhase: 'idle' | 'running' | 'done' | 'error';
  /** 任务中心切片：用于失败标记（任意 running 失败任务按 kind 归属节点） */
  tasks?: { kind?: string; status?: string }[];
}

const hasTags = (tags: unknown): boolean =>
  Boolean(tags) && typeof tags === 'object' && Array.isArray((tags as { episodes?: unknown[] }).episodes);

const failedKind = (tasks: PipelineStageInput['tasks'], kind: string): boolean =>
  Boolean(tasks?.some((task) => task?.kind === kind && task?.status === 'failed'));

export function derivePipelineStages(
  input: PipelineStageInput,
  /** 当前工作台阶段（1/2/3），用于把当前节点标成 active 行进态 */
  targetStage?: 1 | 2 | 3,
): PipelineNode[] {
  const {
    materialDir,
    tags,
    analyzing,
    points,
    selection,
    runPhase,
    tasks = [],
  } = input;

  const imported = materialDir !== '' || hasTags(tags);
  const analysisFailed = failedKind(tasks, 'analysis');
  const pipelineFailed = failedKind(tasks, 'pipeline');

  // 当前行进节点：阶段 1 在「分析」节点，阶段 2 在「打点」节点，阶段 3 在「成片」节点
  const focusIndex =
    targetStage === 1 ? 1 : targetStage === 2 ? 2 : targetStage === 3 ? 3 : -1;

  const mk = (
    key: PipelineNode['key'],
    label: string,
    state: PipelineNodeState,
    failed = false,
  ): PipelineNode => ({
    key,
    label,
    state,
    active: state === 'active',
    failed,
  });

  const importNode = mk('import', '素材', imported ? 'done' : 'blocked');

  let analyzeState: PipelineNodeState = 'blocked';
  if (analyzing) analyzeState = 'active';
  else if (hasTags(tags)) analyzeState = 'done';
  const analyzeNode = mk('analyze', '分析', analyzeState, analysisFailed);

  const markNode = mk(
    'mark',
    '打点',
    points.length > 0 ? 'done' : imported ? 'blocked' : 'blocked',
  );

  let composeState: PipelineNodeState = 'blocked';
  if (runPhase === 'done') composeState = 'done';
  else if (selection.length > 0) composeState = 'active';
  const composeNode = mk('compose', '成片', composeState, pipelineFailed);

  const nodes = [importNode, analyzeNode, markNode, composeNode];

  // W7 驾驶舱:导出节点 = runPhase 直接映射;勾选了组合但未跑 = blocked(引导去生成)
  let exportState: PipelineNodeState = 'blocked';
  if (runPhase === 'done') exportState = 'done';
  else if (runPhase === 'running') exportState = 'active';
  else if (selection.length > 0) exportState = 'active';
  const exportNode: PipelineNode = {
    key: 'export',
    label: '导出',
    state: exportState,
    active: exportState === 'active',
    failed: pipelineFailed,
  };
  nodes.push(exportNode);

  // 行进语义：焦点节点若不是 done，则视为 active（工作台正停在哪个阶段，哪个节点呼吸）
  if (focusIndex >= 0 && nodes[focusIndex].state !== 'done') {
    nodes[focusIndex] = { ...nodes[focusIndex], state: 'active', active: true };
  }
  return nodes;
}
