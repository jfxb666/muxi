/**
 * W5.3 多剧批量工厂(编排层纯函数)：
 * 选中多部剧 → 跨工程任务 DAG(批量分析 → 批量出片, 先分析后出片依赖)。
 * 只负责“排什么、按什么顺序、依赖谁”; 真正执行由页面编排
 * (projectOpen → analysisRun → aiAnalyze → pipelineRun) + 主进程 task-queue 完成。
 * 纯函数、零 React 依赖。
 */

/** 批量工厂的单部剧输入(来自项目库行) */
export interface BatchProjectInput {
  /** 项目库 id(用于 projectOpen 切换 current) */
  projectId: string;
  /** 剧名(任务中心聚合 label) */
  title: string;
  /** 素材目录(= sourceDir, 出片 materialDir) */
  sourceDir: string;
  /** 项目阶段(1=待分析; >=2 已出过片/跳过分析) */
  stage: number;
}

export type BatchStepKind = 'analysis' | 'pipeline';

/** DAG 单步: 一部剧的一次分析或一次出片 */
export interface BatchStep {
  /** 全局唯一: batch-<序号>-<analysis|pipeline> */
  id: string;
  kind: BatchStepKind;
  projectId: string;
  title: string;
  sourceDir: string;
  /** 依赖的前置步骤 id(出片 → [同剧分析]; 分析 → []) */
  dependsOn: string[];
}

/** 一部剧的编排结果 */
export interface BatchProjectPlan {
  projectId: string;
  title: string;
  sourceDir: string;
  /** 该剧的步骤(顺序: 分析在前) */
  steps: BatchStep[];
  /** 跳过分析(已到出片阶段) */
  skippedAnalysis: boolean;
}

export interface BatchPlan {
  /** 按选择顺序排列的剧 */
  projects: BatchProjectPlan[];
  /** 展平后的全部步骤(按剧顺序, 剧内分析→出片) */
  steps: BatchStep[];
}

/** 步数上限: 防御性上限, 正常一次批量 ≤ 20 剧 */
export const BATCH_MAX_PROJECTS = 20;

/**
 * 构建批量工厂计划：
 * - stage >= 2 的剧跳过分析, 只排出片;
 * - 出片步骤依赖同剧分析步骤(先分析后出片);
 * - 步骤按剧分组, 保持勾选顺序。
 */
export function buildBatchPlan(projects: ReadonlyArray<BatchProjectInput>): BatchPlan {
  const outProjects: BatchProjectPlan[] = [];
  const outSteps: BatchStep[] = [];
  let seq = 0;

  for (const item of projects ?? []) {
    if (!item || !item.projectId) continue;
    seq += 1;
    const base = `batch-${String(seq).padStart(3, '0')}`;
    const skippedAnalysis = Number(item.stage) >= 2;
    const steps: BatchStep[] = [];

    if (!skippedAnalysis) {
      steps.push({
        id: `${base}-analysis`,
        kind: 'analysis',
        projectId: item.projectId,
        title: item.title,
        sourceDir: item.sourceDir,
        dependsOn: [],
      });
    }
    steps.push({
      id: `${base}-pipeline`,
      kind: 'pipeline',
      projectId: item.projectId,
      title: item.title,
      sourceDir: item.sourceDir,
      dependsOn: skippedAnalysis ? [] : [`${base}-analysis`],
    });

    outProjects.push({
      projectId: item.projectId,
      title: item.title,
      sourceDir: item.sourceDir,
      steps,
      skippedAnalysis,
    });
    outSteps.push(...steps);
  }

  return { projects: outProjects, steps: outSteps };
}

/** 队列模拟事件(用于测试/预估) */
export interface BatchQueueEvent {
  time: number;
  stepId: string;
  kind: BatchStepKind;
  projectId: string;
  event: 'start' | 'finish';
}

export interface SimulateOptions {
  /** 分析单步耗时(抽象时间片); 默认 4 */
  analysis?: number;
  /** 出片单步耗时(抽象时间片); 默认 6 */
  pipeline?: number;
}

/**
 * 按主进程 task-queue 语义模拟执行：
 * - analysis 与 pipeline 共享同一并发池(容量 = concurrency);
 * - 就绪(依赖全部完成)的步骤按计划顺序入队, 池有空位即启动;
 * - 返回按时间排序的 start/finish 事件流。
 * 用于验证“N 部剧自动排满分析→出片队列”与 DAG 依赖不被违反。
 */
export function simulateBatchQueue(
  plan: BatchPlan,
  concurrency: number,
  durations: SimulateOptions = {},
): BatchQueueEvent[] {
  const analysisCost = Math.max(1, durations.analysis ?? 4);
  const pipelineCost = Math.max(1, durations.pipeline ?? 6);
  const limit = Math.max(1, Math.floor(concurrency));

  const events: BatchQueueEvent[] = [];
  const pending = [...plan.steps];
  const done = new Set<string>();
  /** 运行中步骤的结束时间(用于推进时钟) */
  const runningEnds: Array<{ id: string; end: number }> = [];
  let time = 0;
  let guard = 0;

  while (pending.length > 0 || runningEnds.length > 0) {
    guard += 1;
    if (guard > 10000) throw new Error('simulateBatchQueue: 疑似死锁(依赖成环?)');

    // 回收已完成步骤
    for (let i = runningEnds.length - 1; i >= 0; i -= 1) {
      if (runningEnds[i].end <= time) {
        done.add(runningEnds[i].id);
        runningEnds.splice(i, 1);
      }
    }

    // 启动所有就绪且池有空位的步骤(按计划顺序)
    for (let i = 0; i < pending.length && runningEnds.length < limit; ) {
      const step = pending[i];
      if (!step.dependsOn.every((dep) => done.has(dep))) {
        i += 1;
        continue;
      }
      pending.splice(i, 1);
      const cost = step.kind === 'analysis' ? analysisCost : pipelineCost;
      const end = time + cost;
      runningEnds.push({ id: step.id, end });
      events.push({ time, stepId: step.id, kind: step.kind, projectId: step.projectId, event: 'start' });
      events.push({ time: end, stepId: step.id, kind: step.kind, projectId: step.projectId, event: 'finish' });
    }

    // 推进时间到最早的运行结束; 无可推进且无就绪 → 依赖成环
    const next = runningEnds.reduce((acc, r) => (r.end > time ? Math.min(acc, r.end) : acc), Infinity);
    if (!Number.isFinite(next)) {
      if (pending.length > 0) throw new Error('simulateBatchQueue: 依赖无法满足');
      break;
    }
    time = next;
  }

  return events.sort((a, b) => a.time - b.time || (a.event === 'start' ? -1 : 1));
}
