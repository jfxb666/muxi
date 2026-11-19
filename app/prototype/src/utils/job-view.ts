/**
 * PRD v4.3 §7.3 M3:Job 视图模型(纯函数、零 React)。
 * - 阶段轨道:每行给「已过 / 当前 / 未来」三段着色与权重合成后的总进度;
 * - 当前单元:第几集/第几条 + 文件名 + 本阶段进度(没有事件就给 0,不猜);
 * - 常驻条:只答「谁在跑 / 跑到哪 / 还要多久」;
 * - 单位、阶段名、状态名都在这里集中映射,UI 不再散落 switch。
 * 颜色只产 tailwind 语义类名,不引 CSS 变量。
 */

export type JobKind = 'analysis' | 'pipeline' | 'ai-analyze';
export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted';
export type JobStageUnit = 'episode' | 'clip' | 'batch';

/** 主进程 job.cjs 投影里带的阶段名(与 PRD §9.1 stage 枚举一致) */
export type JobStageName =
  | 'probe'
  | 'ocr'
  | 'merge'
  | 'plan'
  | 'validate'
  | 'draft'
  | 'verify'
  | 'template'
  | 'snapshot'
  | 'render'
  | 'llm-batch';

export interface JobLogLine {
  text: string;
  at: number;
  stage?: string;
}

/** desktop:job-list / desktop:job-get 的投影(主进程 projectJob) */
/** PRD P0 的阶段记录(落盘形状) */
export interface JobStageRecord {
  name: string;
  status?: string;
  started_at?: string;
  ended_at?: string;
  weight?: number;
}

export interface JobView {
  id: string;
  kind: JobKind | string;
  projectId?: string;
  label: string;
  status: JobStatus | string;
  stage?: string;
  /** PRD P0:stages[]{name,status,started_at,ended_at,weight};旧文件的纯名字数组也兼容 */
  stages?: Array<string | JobStageRecord>;
  stagePercents?: Record<string, number>;
  percent: number;
  current?: number;
  total?: number;
  unit?: JobStageUnit | string;
  file?: string;
  message?: string;
  error?: string;
  logs?: JobLogLine[];
  startedAt?: number;
  finishedAt?: number;
  createdAt?: number;
  logPath?: string;
  scope?: { project?: string; episodes?: number[] } | null;
  attempt?: number;
  updatedAt: number;
}

export interface JobStageView {
  id: string;
  label: string;
  /** 0–100,该阶段自身走到哪 */
  percent: number;
  /** past = 已过 | current = 当前 | future = 将来 */
  state: 'past' | 'current' | 'future';
}

export interface JobUnitView {
  /** 「第 2/4 集」「第 3/8 条」「第 2/6 批」;没有 current/total 时为空 */
  counter: string;
  /** 文件名(只取 basename 展示,完整路径留给 title) */
  file: string;
  /** 本阶段自身进度;没有事件就是 0 */
  percent: number;
  /** 一行描述:当前单元优先,没有就退回阶段名 */
  text: string;
}

export interface JobRowView {
  id: string;
  kind: string;
  label: string;
  status: string;
  statusLabel: string;
  /** 徽章语义类名(border/bg/text) */
  statusClass: string;
  stage: string;
  stageLabel: string;
  percent: number;
  stages: JobStageView[];
  unit: JobUnitView;
  /** 最近两条日志(旧→新) */
  logs: JobLogLine[];
  message?: string;
  logPath?: string;
  attempt?: number;
  canCancel: boolean;
  /** 收起态一句话:谁在跑 + 跑到哪 + 还要多久 */
  summary: string;
  /** 运行中时按开始时间与进度估算的剩余描述;估算不出来留空(不猜) */
  eta: string;
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
}

export const JOB_STATUS_LABEL: Record<string, string> = {
  queued: '排队中',
  running: '运行中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '上次退出时中断',
};

export const JOB_STATUS_CLASS: Record<string, string> = {
  queued: 'border-border-subtle bg-surface-base text-text-muted',
  running: 'border-brand-primary/30 bg-brand-primary/10 text-brand-primary',
  done: 'border-status-success/30 bg-status-success/10 text-status-success',
  failed: 'border-status-error/30 bg-status-error/10 text-status-error',
  cancelled: 'border-border-subtle bg-surface-base text-text-muted',
  interrupted: 'border-status-warning/30 bg-status-warning/10 text-status-warning',
};

const PHASE_FALLBACK_CLASS = 'border-border-subtle bg-surface-base text-text-muted';

export const STAGE_LABEL: Record<string, string> = {
  queued: '排队中',
  probe: '探测素材',
  ocr: '识别字幕',
  merge: '合并台词',
  plan: '排条',
  validate: '校验',
  draft: '建稿',
  verify: '自检',
  template: '模板',
  snapshot: '快照',
  render: '渲染',
  'llm-batch': 'AI 分批分析',
  legacy: '旧路径切片',
};

export const UNIT_NOUN: Record<string, string> = {
  episode: '集',
  clip: '条',
  batch: '批',
};

const STAGE_ORDER: Record<string, string[]> = {
  analysis: ['probe', 'ocr', 'merge'],
  pipeline: ['plan', 'validate', 'draft', 'verify', 'template', 'snapshot', 'render'],
  'ai-analyze': ['llm-batch'],
};

/** 运行时没有任何阶段信息时的兜底轨道(排队中/刚登记) */
export function defaultStages(kind: string): string[] {
  return STAGE_ORDER[kind] ? [...STAGE_ORDER[kind]] : [];
}

export function stageLabelOf(stage: string): string {
  return STAGE_LABEL[stage] ?? (stage || '');
}

const clampPercent = (value: unknown): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
};

export function basenameOf(path: string | undefined): string {
  const raw = String(path ?? '').trim();
  if (!raw) return '';
  const parts = raw.split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : raw;
}

/**
 * 阶段轨道:当前阶段之前一律视为已过(权重合成的总进度已经越过它们),
 * 当前阶段取它自己的 percent,之后是将来。
 */
/** stages 可能是 P0 对象数组,也可能是旧文件的纯名字数组,统一取名字 */
export function stageNames(stages: JobView['stages']): string[] {
  if (!Array.isArray(stages)) return [];
  return stages
    .map((item) => (typeof item === 'string' ? item : String((item && item.name) || '')))
    .filter(Boolean);
}

export function jobStageViews(job: Pick<JobView, 'kind' | 'stage' | 'stages' | 'stagePercents' | 'status'>): JobStageView[] {
  const names = stageNames(job.stages);
  const list = (names.length > 0 ? names : defaultStages(job.kind)).filter(Boolean);
  const percents = job.stagePercents ?? {};
  const current = String(job.stage ?? '');
  const currentIndex = current ? list.indexOf(current) : -1;
  const finished = job.status === 'done' || job.status === 'failed' || job.status === 'cancelled' || job.status === 'interrupted';
  return list.map((id, index) => {
    let state: JobStageView['state'] = 'future';
    if (currentIndex >= 0) {
      if (index <= currentIndex) {
        // 当前阶段自身也可能已经走到 100(该阶段 done 之后才切下一段),那它就是已过
        state = index < currentIndex || (finished && job.status === 'done') ? 'past'
          : clampPercent(percents[id]) >= 100 ? 'past' : 'current';
      }
    } else if (finished && job.status === 'done') {
      state = 'past';
    }
    const own = percents[id];
    const percent = state === 'past' && (index < currentIndex || job.status === 'done' || !job.stage)
      ? 100
      : clampPercent(own);
    return { id, label: stageLabelOf(id), percent, state };
  });
}

/** 当前单元:序号 + 文件名 + 本阶段进度;没有事件就空着(不伪造) */
export function jobUnitView(job: Pick<JobView, 'stage' | 'stagePercents' | 'current' | 'total' | 'unit' | 'file' | 'status'>): JobUnitView {
  const current = Number(job.current) || 0;
  const total = Number(job.total) || 0;
  const noun = UNIT_NOUN[String(job.unit ?? '')] ?? '';
  const counter =
    current > 0 && total > 0 && noun ? `第 ${current}/${total} ${noun}` : current > 0 ? `第 ${current} ${noun || '项'}` : '';
  const file = basenameOf(job.file);
  const stage = String(job.stage ?? '');
  const percent = clampPercent((job.stagePercents ?? {})[stage]);
  const head = [counter, file].filter(Boolean).join(' · ');
  const text = head || (stage ? stageLabelOf(stage) : job.status === 'queued' ? '排队中' : '');
  return { counter, file, percent, text };
}

const pad2 = (value: number): string => (value < 10 ? `0${value}` : `${value}`);

/**
 * 剩余时间:只用「已用时间 / 已完成比例」线性外推,并且
 * - 进度 < 8% 不给数(早期外推误差太大);
 * - 30 秒以内向上取整到 10 秒,1 分钟以上取整到分钟;
 * - 取消/完成/失败一律为空。
 */
export function estimateRemaining(
  job: Pick<JobView, 'status' | 'percent' | 'startedAt' | 'finishedAt'>,
  now: number = Date.now(),
): string {
  if (job.status !== 'running') return '';
  const startedAt = Number(job.startedAt) || 0;
  const percent = clampPercent(job.percent);
  if (startedAt <= 0 || percent < 8) return '';
  const elapsed = Math.max(0, now - startedAt);
  const remainingMs = (elapsed / percent) * (100 - percent);
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '';
  const seconds = remainingMs / 1000;
  if (seconds < 30) return '不到半分钟';
  if (seconds < 60) return `约 ${Math.ceil(seconds / 10) * 10} 秒`;
  if (seconds < 3600) return `约 ${Math.ceil(seconds / 60)} 分钟`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.ceil((seconds - hours * 3600) / 60);
  return `约 ${hours} 小时 ${pad2(minutes)} 分`;
}

/**
 * 「谁在跑 · 跑到哪 · 还要多久」——常驻条收起态的唯一文案来源。
 * label 与阶段名经常是同一件事,相邻重复在文案里只留一个。
 */
export function jobSummary(job: JobView, now: number = Date.now()): string {
  const label = String(job.label || '');
  const unit = jobUnitView(job);
  const eta = estimateRemaining(job, now);
  const head = (rest: string[]): string =>
    [label, ...rest].filter(Boolean).filter((part, index, all) => index === 0 || part !== all[index - 1]).join(' · ');
  if (job.status === 'queued') return head(['排队中']);
  if (job.status === 'running') {
    // 事件还没到:不猜阶段,也不给百分比
    if (!job.stage) return head(['排队中']);
    const stage = stageLabelOf(job.stage);
    const where = unit.text && unit.text !== stage ? unit.text : '';
    return head([stage === label ? '' : stage, where, `${clampPercent(job.percent)}%`, eta]);
  }
  const stateLabel = JOB_STATUS_LABEL[job.status] ?? job.status;
  const detail = job.message || job.error || (job.status === 'done' ? `${clampPercent(job.percent)}%` : '');
  // 失败说「停在哪」比重复状态名有用:只有带原因时才补阶段;interrupted 的文案本身已说明一切
  const stage = job.stage && job.status === 'failed' && detail ? stageLabelOf(job.stage) : '';
  return head([stateLabel, stage !== label && stage !== detail ? stage : '', detail]);
}

/** 单条 Job → 展示行 */
export function toJobRow(job: JobView, now: number = Date.now()): JobRowView {
  const status = String(job.status ?? '');
  const statusLabel = JOB_STATUS_LABEL[status] ?? status;
  return {
    id: job.id,
    kind: String(job.kind ?? ''),
    label: job.label || '任务',
    status,
    statusLabel,
    statusClass: JOB_STATUS_CLASS[status] ?? PHASE_FALLBACK_CLASS,
    stage: String(job.stage ?? ''),
    stageLabel: job.stage ? stageLabelOf(String(job.stage)) : statusLabel,
    percent: clampPercent(job.percent),
    stages: jobStageViews(job),
    unit: jobUnitView(job),
    logs: Array.isArray(job.logs) ? job.logs.slice(-2).map((line) => ({
      text: String(line?.text ?? ''),
      at: Number(line?.at) || 0,
      stage: line?.stage,
    })) : [],
    message: job.message || job.error,
    canCancel: status === 'running' || status === 'queued',
    summary: jobSummary(job, now),
    eta: estimateRemaining(job, now),
    updatedAt: Number(job.updatedAt) || 0,
    logPath: job.logPath ? String(job.logPath) : '',
    attempt: Number(job.attempt) > 0 ? Number(job.attempt) : 1,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
  };
}

const isActive = (job: JobView): boolean => job.status === 'running' || job.status === 'queued';

/**
 * 常驻条要展示的那条:优先运行中(最新的在前),否则最近一条终态(短暂露出"已完成/失败")。
 */
export function pickStripJob(jobs: readonly JobView[], now: number = Date.now(), settleWindowMs = 0): JobView | null {
  const list = [...jobs].filter((job) => Boolean(job && job.id));
  list.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
  const active = list.find(isActive);
  if (active) return active;
  if (settleWindowMs > 0) {
    const recent = list.find((job) => now - (Number(job.updatedAt) || 0) <= settleWindowMs);
    if (recent) return recent;
  }
  return null;
}

/** 任务面板列表排序:运行中在前,同组内按更新时间新→旧 */
export function sortJobRows(jobs: readonly JobView[], now: number = Date.now()): JobRowView[] {
  const rows = jobs.filter((job) => Boolean(job && job.id)).map((job) => toJobRow(job, now));
  const rank = (status: string): number => {
    if (status === 'running') return 0;
    if (status === 'queued') return 1;
    if (status === 'failed' || status === 'interrupted') return 2;
    return 3;
  };
  rows.sort((a, b) => {
    const byStatus = rank(a.status) - rank(b.status);
    if (byStatus !== 0) return byStatus;
    return b.updatedAt - a.updatedAt;
  });
  return rows;
}

export function activeJobCount(jobs: readonly JobView[]): number {
  return jobs.filter(isActive).length;
}