/**
 * PRD v4.3 §7.3 M3:Job 是任务的唯一事实来源(主进程落盘),界面只是投影。
 * - 挂载时从 desktop:job-list 读一次(关机重启后仍能看到上次断在哪);
 * - 之后每条 desktop:progress 就到 job-list 拉主进程权威快照(150ms 合并,
 *   落盘进度由主进程合成权重,前端不自己算总进度);
 * - 事件先于拉取到达、或主进程 Job 还没登记时,按 §9.1 契约把事件并进本地行,
 *   保证「事件一到就动」,但 total 未知绝不补百分比。
 */
import { create } from 'zustand';
import { desktop, type JobViewPayload, type TaskProgressEvent } from '../desktop/bridge';
import { kindOfTask, normalizePhase, stageFromEvent } from '../utils/job-event';

interface JobState {
  jobs: JobViewPayload[];
  /** 主进程是否开启 Job 落盘(浏览器预览为 false) */
  enabled: boolean;
  /** 最近一次刷新时间(常驻条 eta 每秒重算用) */
  refreshedAt: number;
  /** 当前工程 id:进度事件只往本工程挂 */
  /** 当前工程(只用于给没有 projectId 的老事件找归属),任务列表本身跨工程可见 */
  projectId: string;
  setProjectId: (projectId: string) => void;
  refresh: () => Promise<void>;
  applyEvent: (event: TaskProgressEvent) => void;
  cancel: (id: string) => Promise<boolean>;
  clear: () => void;
}

const FLUSH_MS = 150;
const MAX_JOBS = 40;

const upsert = (jobs: JobViewPayload[], next: JobViewPayload): JobViewPayload[] => {
  const rest = jobs.filter((job) => job.id !== next.id);
  const merged = [next, ...rest];
  merged.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
  return merged.slice(0, MAX_JOBS);
};

const clamp = (value: unknown): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
};

/**
 * 事件兜底合并:主进程快照还没到(或 Job 尚未登记)时,把这一条事件并到内存行里。
 * 只更新事件真有的字段;stage 优先 stage / pipelineTask,不使用 task(task 是链路名)。
 * §9.1「taskId 缺省回落该 kind 第一条 running」的前提是工程对得上 —— 两个工程同时在跑
 * 同类任务时,不带 taskId 的事件只能落到 projectId 相同的那条,否则宁可不挂(等刷新)。
 * 事件里的 percent 按主进程约定是**整条线**的百分比,所以这里直接写 percent;
 * stagePercents 只在事件确实给了阶段内百分比时才更新。
 */
export const mergeEventIntoJobs = (
  jobs: readonly JobViewPayload[],
  event: TaskProgressEvent,
  now: number = Date.now(),
): JobViewPayload[] => {
  if (!event || typeof event !== 'object') return [...jobs];
  const kind = kindOfTask(event.task);
  const stage = stageFromEvent(event);
  const id = String(event.taskId ?? '');
  // 老事件可能不带 projectId:那就只比对 kind + 运行中;带了就必须工程相同,避免串台
  const projectId = String(event.projectId ?? '');
  const index = id
    ? jobs.findIndex((job) => job.id === id)
    : jobs.findIndex((job) => job.kind === kind && job.status === 'running'
        && (!projectId || job.projectId === projectId));
  const phase = normalizePhase(event.phase);
  if (!id && index < 0) return [...jobs];   // 没有 taskId 也没有同工程运行行:等刷新,不在前端造假行
  const base: JobViewPayload = index >= 0
    ? { ...jobs[index] }
    : {
        id,
        kind,
        projectId,
        label: kind === 'pipeline' ? '出片' : kind === 'ai-analyze' ? 'AI 分析' : '识别素材',
        status: 'running',
        percent: 0,
        updatedAt: now,
      };
  const stagePercents = { ...(base.stagePercents ?? {}) };
  if (stage && Number.isFinite(Number(event.stagePercent))) {
    stagePercents[stage] = phase === 'done' ? 100 : clamp(event.stagePercent);
  } else if (stage && phase === 'done') {
    stagePercents[stage] = 100;
  }
  const count = (value: number | undefined): number | undefined =>
    value === undefined || value === null || !Number.isFinite(Number(value)) ? undefined : Number(value);
  const percent = count(event.percent);
  const next: JobViewPayload = {
    ...base,
    status: 'running',
    stage: stage || base.stage,
    stages: base.stages && base.stages.length > 0 ? base.stages : stage ? [{ name: stage, status: 'running' as const }] : base.stages,
    stagePercents,
    // 总进度只按事件给的percent;没给就保留原来的,绝不自己按阶段拼一个假数
    percent: percent === undefined ? base.percent : clamp(percent),
    current: count(event.current) ?? base.current,
    total: count(event.total) ?? base.total,
    unit: event.unit ?? base.unit,
    file: event.file ?? base.file,
    updatedAt: now,
    startedAt: base.startedAt ?? now,
  };
  const list = [...jobs];
  if (index >= 0) list[index] = next;
  else list.unshift(next);
  return list;
};

let flushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingRefresh = false;

const scheduleRefresh = (refresh: () => Promise<void>) => {
  pendingRefresh = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (!pendingRefresh) return;
    pendingRefresh = false;
    void refresh();
  }, FLUSH_MS);
};

export const useJobStore = create<JobState>((set, get) => ({
  jobs: [],
  enabled: false,
  refreshedAt: 0,
  projectId: '',
  setProjectId: (projectId) => set({ projectId: String(projectId || '') }),
  refresh: async () => {
    const api = desktop;
    if (!api?.jobList) return;
    try {
      const result = await api.jobList();
      if (!result?.ok || !Array.isArray(result.jobs)) return;
      set({ jobs: result.jobs.slice(0, MAX_JOBS), enabled: result.enabled !== false, refreshedAt: Date.now() });
    } catch {
      // 读盘失败不阻塞界面:保留上一次的列表
    }
  },
  applyEvent: (event) => {
    const incoming = mergeEventIntoJobs(get().jobs, event);
    set({ jobs: incoming });
    scheduleRefresh(() => get().refresh());
  },
  cancel: async (id) => {
    const api = desktop;
    if (!api?.jobCancel) return false;
    try {
      const result = await api.jobCancel(id);
      return Boolean(result?.ok && result.fired !== false);
    } catch {
      return false;
    }
  },
  clear: () => set({ jobs: [], refreshedAt: 0 }),
}));