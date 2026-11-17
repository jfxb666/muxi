/**
 * 产线状态带 selector（W1.2）：把 store 切片归纳为四节点状态，纯函数、零 React 依赖。
 * 规则（计划 W1.2）：
 * - 导入：materialDir 非空或 tags 非空 = done
 * - 分析：analyzing = active；tags 已到达 = done；分析任务失败 = blocked
 * - 打点：points > 0 = done，否则 blocked（上游就绪时）
 * - 成片：runPhase === 'done' = done；已勾选组合 = active；否则 blocked
 * - 任意节点对应任务失败 → 该节点 blocked + failed 标记（警示色数据源）
 * 可达性（W7.1 流程卡修复）：节点是否「现在就能进入」由上游完成度决定——
 * 素材未导入时只能进素材；已导入后打点/成片/导出都可随时进入（打点与成片
 * 是用户随时可开始的工作区，不以 points/selection 为门禁）。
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
  /** 现在就能进入该阶段（点击有效）；blocked 且不可达的节点才置灰 */
  reachable: boolean;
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
  /** 当前工作台阶段（1..5 五步），用于把当前节点标成 active 行进态 */
  targetStage?: 1 | 2 | 3 | 4 | 5,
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

  // 当前行进节点（v5 五步）：1→素材 2→分析 3→打点 4→成片 5→导出
  const focusIndex =
    targetStage === 1 ? 0 : targetStage === 2 ? 1 : targetStage === 3 ? 2 : targetStage === 4 ? 3 : targetStage === 5 ? 4 : -1;

  const mk = (
    key: PipelineNode['key'],
    label: string,
    state: PipelineNodeState,
    failed = false,
    reachable = true,
  ): PipelineNode => ({
    key,
    label,
    state,
    active: state === 'active',
    failed,
    reachable,
  });

  // 打点/成片/导出是否现在就能进入:已导入(素材就绪)即可进,不以产出为门禁;
  // 分析中仍可去时间轴打点(人工打点不等 AI)
  const workbenchOpen = imported && !analysisFailed;

  const importNode = mk('import', '素材', imported ? 'done' : 'blocked');

  let analyzeState: PipelineNodeState = 'blocked';
  if (analyzing) analyzeState = 'active';
  else if (hasTags(tags)) analyzeState = 'done';
  const analyzeNode = mk('analyze', 'AI 识别', analyzeState, analysisFailed, imported && !analysisFailed);

  const markNode = mk(
    'mark',
    '高光',
    points.length > 0 ? 'done' : 'blocked',
    false,
    workbenchOpen,
  );

  let composeState: PipelineNodeState = 'blocked';
  if (runPhase === 'done') composeState = 'done';
  else if (selection.length > 0) composeState = 'active';
  const composeNode = mk('compose', '组合', composeState, pipelineFailed, workbenchOpen);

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
    reachable: workbenchOpen,
  };
  nodes.push(exportNode);

  // 行进语义（W7.1 修正）：当前阶段节点永远保持「当前步」标识（active 行进态 +
  // aria-current），即使它本身已完成——否则分析做完后流程卡上没有任何「现在在哪」。
  if (focusIndex >= 0) {
    const focusNode = nodes[focusIndex];
    nodes[focusIndex] =
      focusNode.state === 'done'
        ? { ...focusNode, active: true }
        : { ...focusNode, state: 'active', active: true };
  }
  return nodes;
}
