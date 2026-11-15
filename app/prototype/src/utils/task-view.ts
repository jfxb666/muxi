/**
 * W3.5 任务中心增强:任务列表 → 展示行的纯视图模型。
 * - 队列四态:运行中(含排队中——phase=queued 且无进度)/失败/已取消/已完成;
 * - 子任务树:同一 label(一部剧)的多条任务聚合成一行,children 保留原始时序,
 *   行的阶段/进度取「最新运行中」子任务,让批量导入 3 部剧一屏可判读;
 * - 动作:失败行 canRetry(一键重试),运行中/排队中行 canCancel(单个/全部取消)。
 * 纯函数、零 React 依赖;颜色只产 tailwind 语义类名。
 */

export interface TaskRowInput {
  id: string;
  kind: 'analysis' | 'pipeline' | string;
  label: string;
  phase: string;
  percent: number;
  current: number;
  total: number;
  status: 'running' | 'done' | 'failed' | 'cancelled' | string;
  updatedAt: number;
  message?: string;
}

export interface TaskViewRow {
  /** 原始任务(单任务行);聚合行 = 最新子任务 */
  id: string;
  kind: TaskRowInput['kind'];
  label: string;
  phase: string;
  percent: number;
  current: number;
  total: number;
  status: TaskRowInput['status'];
  /** 四态展示:running+queued → 排队中 */
  statusLabel: string;
  /** 徽章语义类名(border/bg/text) */
  statusClass: string;
  updatedAt: number;
  message?: string;
  /** 子任务树:单任务行 = 空数组;聚合行 = 同剧全部任务(新→旧) */
  children: TaskRowInput[];
  childCount: number;
  /** 一键重试(失败行) */
  canRetry: boolean;
  /** 可取消(运行中,含排队中) */
  canCancel: boolean;
  /** 聚合行引用的最新子任务(渲染进度/阶段用) */
  head: TaskRowInput;
}

/** 四态文案:queued 归入运行态,由 statusLabel 细分「排队中」 */
export const TASK_STATUS_LABEL: Record<string, string> = {
  running: '运行中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

export const TASK_STATUS_CLASS: Record<string, string> = {
  running: 'border-brand-primary/30 bg-brand-primary/10 text-brand-primary',
  done: 'border-status-success/30 bg-status-success/10 text-status-success',
  failed: 'border-status-error/30 bg-status-error/10 text-status-error',
  cancelled: 'border-border-subtle bg-surface-base text-text-muted',
};

/** 单任务 → 展示行 */
export function toRowInput(task: TaskRowInput): TaskViewRow {
  const queued = task.status === 'running' && (!task.phase || task.phase === 'queued');
  const statusLabel = queued ? '排队中' : TASK_STATUS_LABEL[task.status] ?? task.status;
  const statusClass = queued ? TASK_STATUS_CLASS.running : TASK_STATUS_CLASS[task.status] ?? TASK_STATUS_CLASS.cancelled;
  return {
    id: task.id,
    kind: task.kind,
    label: task.label,
    phase: task.phase,
    percent: task.percent,
    current: task.current,
    total: task.total,
    status: task.status,
    statusLabel,
    statusClass,
    updatedAt: task.updatedAt,
    message: task.message,
    children: [],
    childCount: 1,
    canRetry: task.status === 'failed',
    canCancel: task.status === 'running',
    head: task,
  };
}

/**
 * 任务列表 → 子任务树行。
 * - 同 label 聚合(一部剧一行;批量导入 3 部剧 = 3 行,各自带阶段/进度);
 * - 行内按 updatedAt 新→旧;行间也按最新子任务的新→旧;
 * - 行的阶段/进度取最新「运行中非排队」子任务(没有则取最新子任务);
 * - 聚合行 canRetry = 任一子任务失败;canCancel = 任一子任务运行中。
 */
export function deriveTaskRows(tasks: readonly TaskRowInput[]): TaskViewRow[] {
  const groups = new Map<string, TaskRowInput[]>();
  for (const task of tasks) {
    const key = task.label || task.id;
    const bucket = groups.get(key);
    if (bucket) bucket.push(task);
    else groups.set(key, [task]);
  }
  const rows: TaskViewRow[] = [];
  for (const [key, bucket] of groups) {
    const children = [...bucket].sort((a, b) => b.updatedAt - a.updatedAt);
    const head =
      children.find((task) => task.status === 'running' && task.phase && task.phase !== 'queued')
      ?? children[0];
    const single = children.length === 1;
    const base = toRowInput(head);
    rows.push({
      ...base,
      label: key,
      children,
      childCount: children.length,
      canRetry: children.some((task) => task.status === 'failed'),
      canCancel: children.some((task) => task.status === 'running'),
      head,
      // 单任务行不重复展示 childCount 语义;聚合行由 UI 展示「N 个子任务」
      ...(single ? {} : {}),
    });
  }
  rows.sort((a, b) => b.head.updatedAt - a.head.updatedAt);
  return rows;
}

/** 全部取消目标:所有运行中(含排队)子任务的 id,按行序展开 */
export function cancelTargets(rows: readonly TaskViewRow[]): string[] {
  return rows.flatMap((row) => (row.canCancel ? row.children.filter((task) => task.status === 'running').map((task) => task.id) : []));
}
