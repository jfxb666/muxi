/**
 * Job 落盘(PRD §1.4 对象层 / §8.1 状态机 / §9.2 权重)。
 *
 * 长任务先在磁盘上有一个 Job 文件,再谈「界面显示到哪一步」:
 * - 开跑前 createJob 落一份 queued 文件 → 界面立刻能登记到「排队中」,不用等服务端回话;
 * - 跑的过程中 updateJob 推进 stage/unit/日志,退出时落盘 → 关掉再打开也知道上次跑到哪;
 * - 结束时 settle 写 done/failed/cancelled,崩溃恢复把残留 running 改写成「上次退出时中断」。
 *
 * 状态机(§8.1):queued → running(stage) → done | failed | cancelled | interrupted。
 * 进度(§9.2):total = Σ(weight × percent / 100),没到过的阶段按 0 算,不猜。
 * 不 import electron,纯 node 文件系统,便于单测。
 */

const fs = require('node:fs');
const path = require('node:path');

/** §9.2 阶段权重。分析链路只有 probe/ocr/merge;出片链路按 run_pipeline 的阶段切。 */
const STAGE_WEIGHTS = Object.freeze({
  analysis: Object.freeze({ probe: 10, ocr: 80, merge: 10 }),
  pipeline: Object.freeze({
    plan: 21,
    validate: 28,
    draft: 26,
    verify: 2,
    template: 4,
    snapshot: 2,
    render: 17,
  }),
  /** AI 分析按批推进:整条链路就是一个 llm-batch 阶段 */
  'ai-analyze': Object.freeze({ 'llm-batch': 100 }),
});

const JOB_KINDS = Object.freeze(['analysis', 'pipeline', 'ai-analyze']);
const TERMINAL_STATUS = Object.freeze(['done', 'failed', 'cancelled', 'interrupted']);
/** §7.3 面板只给最近两条日志 */
const MAX_LOG = 2;
const MAX_DETAIL = 4;

const now = () => Date.now();
const isTerminal = (status) => TERMINAL_STATUS.includes(status);

const clampPercent = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, num));
};

/** §9.2 权重合成:只算走到了的阶段,没到过的按 0;权重表里没有的阶段忽略 */
const composePercent = (kind, stagePercents) => {
  const weights = STAGE_WEIGHTS[kind];
  if (!weights) return 0;
  let sum = 0;
  for (const [stage, weight] of Object.entries(weights)) {
    sum += weight * clampPercent(stagePercents?.[stage] ?? 0);
  }
  sum /= 100;
  return Math.max(0, Math.min(100, Math.round(sum)));
};

const stageStarts = (kind) => {
  const weights = STAGE_WEIGHTS[kind] || {};
  let acc = 0;
  const table = {};
  for (const [stage, weight] of Object.entries(weights)) {
    table[stage] = acc;
    acc += weight;
  }
  return table;
};

/** 文件名:jobId 只留安全字符,避免路径穿越 */
const sanitizeJobId = (jobId, fallback = '') =>
  String(jobId ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || fallback;

const jobFileName = (jobId, fallback) => `job-${sanitizeJobId(jobId, fallback || 'job')}.json`;

/** 读整份 Job 用宽松版:queued/running 原样返回(中断归属交给 recover 判断) */
const readJobFile = (file) => {
  try {
    const raw = fs.readFileSync(file, 'utf-8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const writeJsonAtomic = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf-8');
  fs.renameSync(tmp, file);
  return file;
};

const normalizeLog = (entry) => {
  if (!entry) return null;
  if (typeof entry === 'string') {
    const text = entry.trim();
    return text ? { text, at: now() } : null;
  }
  const text = String(entry.text ?? '').trim();
  if (!text) return null;
  return { text, at: Number(entry.at) || now(), stage: entry.stage };
};

/** 新建一份 queued Job;labels 由调用方给(界面要能读懂的标题) */
const createJobSnapshot = ({
  id,
  kind,
  projectId = '',
  label = '',
  status = 'queued',
  stage = '',
  stages = [],
  stagePercents = {},
  current = 0,
  total = 0,
  unit = '',
  file = '',
  message = '',
  error = '',
  logs = [],
  result = null,
  startedAt = 0,
  finishedAt = 0,
  canceled = false,
} = {}) => {
  const createdAt = now();
  const snapshot = {
    id: String(id || `job-${createdAt}`),
    kind: JOB_KINDS.includes(kind) ? kind : 'analysis',
    projectId: String(projectId || ''),
    label: String(label || '').trim(),
    status,
    stage: String(stage || ''),
    stages: Array.isArray(stages) ? stages.map(String) : [],
    stagePercents: { ...stagePercents },
    percent: composePercent(kind, stagePercents),
    current: Number(current) || 0,
    total: Number(total) || 0,
    unit: String(unit || ''),
    file: String(file || ''),
    message: String(message || ''),
    error: String(error || ''),
    canceled: Boolean(canceled),
    logs: logs.map(normalizeLog).filter(Boolean).slice(-MAX_LOG),
    result: result && typeof result === 'object' ? result : null,
    startedAt: Number(startedAt) || 0,
    finishedAt: Number(finishedAt) || 0,
    createdAt,
    updatedAt: createdAt,
  };
  if (!snapshot.label) snapshot.label = KIND_LABEL[snapshot.kind] || '任务';
  return snapshot;
};

const KIND_LABEL = Object.freeze({
  analysis: '识别素材',
  pipeline: '出片',
  'ai-analyze': 'AI 分析',
});

const STATUS_LABEL = Object.freeze({
  queued: '排队中',
  running: '运行中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '上次退出时中断',
});

/**
 * 老文件/坏文件的收窄:字段缺失就当没有,不臆造进度。
 * 上次退出时仍 running 的 Job → interrupted,文案照 §8.1。
 */
const reviveJob = (raw, { reviveRunning = true } = {}) => {
  if (!raw || typeof raw !== 'object') return null;
  const kind = JOB_KINDS.includes(raw.kind) ? raw.kind : null;
  if (!kind) return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : null;
  if (!id) return null;
  const stagePercents = raw.stagePercents && typeof raw.stagePercents === 'object'
    ? Object.fromEntries(Object.entries(raw.stagePercents).map(([key, value]) => [key, clampPercent(value)]))
    : {};
  const revived = createJobSnapshot({
    ...raw,
    id,
    kind,
    stagePercents,
    logs: Array.isArray(raw.logs) ? raw.logs : [],
    stages: Array.isArray(raw.stages) ? raw.stages : Object.keys(STAGE_WEIGHTS[kind] || {}),
    current: raw.current,
    total: raw.total,
  });
  revived.createdAt = Number(raw.createdAt) || revived.createdAt;
  revived.updatedAt = Number(raw.updatedAt) || revived.updatedAt;
  revived.percent = Number.isFinite(Number(raw.percent)) ? clampPercent(raw.percent) : revived.percent;
  revived.message = String(raw.message || '');
  revived.error = String(raw.error || '');
  revived.canceled = Boolean(raw.canceled);
  revived.result = raw.result && typeof raw.result === 'object' ? raw.result : null;
  revived.finishedAt = Number(raw.finishedAt) || 0;
  if (reviveRunning && (revived.status === 'running' || revived.status === 'queued')) {
    revived.status = 'interrupted';
    revived.message = STATUS_LABEL.interrupted;
    revived.finishedAt = revived.finishedAt || revived.updatedAt;
  }
  return revived;
};

/**
 * Job 仓库:一个目录一份 Job 文件 + 一个 index.json 摘要(给界面快速列表)。
 * opts: {dir, logger, maxJobs?}
 */
const createJobStore = ({ dir, logger, maxJobs = 40 } = {}) => {
  const root = dir ? path.resolve(dir) : '';
  const indexPath = root ? path.join(root, 'index.json') : '';
  let seq = 0;

  const warn = (message) => {
    try {
      if (logger && typeof logger.warn === 'function') logger.warn(`[job] ${message}`);
    } catch {
      /* 日志失败不影响任务 */
    }
  };

  const jobPath = (job) => path.join(root, jobFileName(job.id, job.kind));

  const noop = () => undefined;
  if (!root) {
    // 没给目录 = 不出盘(测试/无配置时保持纯内存行为),所有写操作变空操作
    return {
      enabled: false,
      list: () => [],
      get: () => null,
      create: (input) => createJobSnapshot(input),
      update: (job) => job,
      settle: (job, patch) => ({ ...job, ...patch }),
      log: (job) => job,
      recover: () => [],
      pathOf: () => '',
    };
  }

  /** 摘要行:界面列表只要这些,不读整份 Job */
  const summarize = (job) => ({
    id: job.id,
    kind: job.kind,
    projectId: job.projectId,
    label: job.label,
    status: job.status,
    stage: job.stage,
    percent: job.percent,
    current: job.current,
    total: job.total,
    updatedAt: job.updatedAt,
  });

  const persist = (job) => {
    try {
      writeJsonAtomic(jobPath(job), job);
    } catch (error) {
      warn(`写入 ${jobFileName(job.id)} 失败:${(error && error.message) || error}`);
    }
    return job;
  };

  const readIndex = () => {
    const parsed = readJobFile(indexPath);
    if (!parsed || !Array.isArray(parsed.jobs)) return [];
    return parsed.jobs.filter((item) => item && typeof item.id === 'string').slice(0, maxJobs);
  };

  const writeIndex = (jobs) => {
    try {
      writeJsonAtomic(indexPath, { version: 1, updatedAt: now(), jobs: jobs.slice(0, maxJobs) });
    } catch (error) {
      warn(`写 index.json 失败:${(error && error.message) || error}`);
    }
  };

  const upsertIndex = (job) => {
    const jobs = readIndex().filter((item) => item.id !== job.id);
    jobs.unshift(summarize(job));
    writeIndex(jobs);
  };

  /** 落一份新 Job(queued),返回快照 */
  const create = (input) => {
    seq += 1;
    const id = sanitizeJobId(input && input.id) || `job-${now()}-${seq}`;
    const job = createJobSnapshot({ ...input, id });
    persist(job);
    upsertIndex(job);
    return job;
  };

  /** 推进 Job:传什么改什么;stage 变化时把 stage 加进 stages 并记一条日志 */
  const update = (job, patch = {}) => {
    if (!job || !job.id) return job;
    const next = { ...job };
    if (patch.stage !== undefined && patch.stage !== next.stage) {
      next.stage = String(patch.stage || '');
      if (next.stage && !next.stages.includes(next.stage)) next.stages = [...next.stages, next.stage];
    }
    if (patch.status !== undefined) next.status = STATUS_LABEL[patch.status] ? patch.status : next.status;
    if (patch.percent !== undefined) {
      // 显式 percent(如任务推进某一阶段的内部进度)落到当前阶段的 stagePercents
      const stage = patch.stage !== undefined ? String(patch.stage || '') : next.stage;
      if (stage) next.stagePercents = { ...next.stagePercents, [stage]: clampPercent(patch.percent) };
    }
    if (patch.stagePercent !== undefined) {
      const stage = patch.stage !== undefined ? String(patch.stage || '') : next.stage;
      if (stage) next.stagePercents = { ...next.stagePercents, [stage]: clampPercent(patch.stagePercent) };
    }
    if (patch.current !== undefined) next.current = Math.max(0, Number(patch.current) || 0);
    if (patch.total !== undefined) next.total = Math.max(0, Number(patch.total) || 0);
    if (patch.unit !== undefined) next.unit = String(patch.unit || '');
    if (patch.file !== undefined) next.file = String(patch.file || '');
    if (patch.message !== undefined) next.message = String(patch.message || '');
    if (patch.error !== undefined) next.error = String(patch.error || '');
    if (patch.canceled !== undefined) next.canceled = Boolean(patch.canceled);
    if (patch.result !== undefined) next.result = patch.result && typeof patch.result === 'object' ? patch.result : null;
    if (patch.log) {
      const entry = normalizeLog(patch.log);
      if (entry) next.logs = [...next.logs, entry].slice(-MAX_LOG);
    }
    if (patch.status === 'running' && !next.startedAt) next.startedAt = now();
    if (isTerminal(next.status) && !next.finishedAt) next.finishedAt = now();
    next.percent = composePercent(next.kind, next.stagePercents);
    next.updatedAt = now();
    persist(next);
    upsertIndex(next);
    return next;
  };

  const settle = (job, { status, message = '', error = '', canceled = false, result = null } = {}) => {
    if (!job || !job.id) return job;
    const finalStatus = status === 'done' ? 'done' : status === 'cancelled' ? 'cancelled' : 'failed';
    const next = update(job, {
      status: finalStatus,
      message,
      error,
      canceled,
      result,
      finishedAt: now(),
      log: message || error || '',
      // 成功就是走完了:当前阶段 100,合成 100(不靠"猜"把进度推到满)
      ...(finalStatus === 'done' && job.stage ? { stagePercent: 100 } : {}),
    });
    if (finalStatus !== 'done') return next;
    const done = { ...next, status: 'done', percent: 100, updatedAt: now() };
    persist(done);
    upsertIndex(done);
    return done;
  };

  const log = (job, text, extra = {}) => update(job, { ...extra, log: text });

  /** 读全量:index 有但文件坏了 → 摘要兜底 */
  const get = (jobId) => {
    const safe = sanitizeJobId(jobId);
    if (!safe) return null;
    const direct = readJobFile(path.join(root, `job-${safe}.json`));
    if (direct) return reviveJob(direct, { reviveRunning: false });
    const summary = readIndex().find((item) => item.id === jobId);
    return summary ? reviveJob({ ...summary, stages: [], stagePercents: {} }) : null;
  };

  const list = () => readIndex()
    .map((item) => {
      const full = readJobFile(path.join(root, `job-${sanitizeJobId(item.id)}.json`));
      return full ? reviveJob(full, { reviveRunning: false }) : reviveJob({ ...item, stages: [], stagePercents: {} }, { reviveRunning: false });
    })
    .filter(Boolean)
    .slice(0, maxJobs);

  /**
   * 崩溃恢复:上次退出时还在 running/queued 的 Job 一律改写成 interrupted。
   * 返回被改写的 Job 摘要,界面据此显示「上次退出时中断」。
   */
  const recover = () => {
    const jobs = list();
    const touched = [];
    for (const job of jobs) {
      // 只有磁盘上仍是 running/queued 的才是「上次退出时没跑完」的
      const onDisk = readJobFile(path.join(root, `job-${sanitizeJobId(job.id)}.json`));
      if (!onDisk) continue;
      if (onDisk.status !== 'running' && onDisk.status !== 'queued') continue;
      const rewritten = {
        ...reviveJob(onDisk),
        finishedAt: Number(onDisk.updatedAt) || now(),
      };
      persist(rewritten);
      upsertIndex(rewritten);
      touched.push(summarize(rewritten));
    }
    return touched;
  };

  return {
    enabled: true,
    list,
    get,
    create,
    update,
    settle,
    log,
    recover,
    pathOf: (job) => (job && job.id ? jobPath(job) : ''),
    noop,
  };
};

/** Job 快照 → 界面投影(与前端 utils/job-view.ts 同形,先落一份在主进程便于 IPC 返回) */
const projectJob = (job) => {
  if (!job) return null;
  return {
    id: job.id,
    kind: job.kind,
    projectId: job.projectId,
    label: job.label,
    status: job.status,
    statusLabel: STATUS_LABEL[job.status] || job.status,
    stage: job.stage,
    stages: job.stages,
    stagePercents: job.stagePercents,
    percent: job.percent,
    current: job.current,
    total: job.total,
    unit: job.unit,
    file: job.file,
    message: job.message,
    error: job.error,
    logs: job.logs,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    updatedAt: job.updatedAt,
  };
};

module.exports = {
  STAGE_WEIGHTS,
  KIND_LABEL,
  STATUS_LABEL,
  JOB_KINDS,
  createJobStore,
  createJobSnapshot,
  composePercent,
  stageStarts,
  reviveJob,
  projectJob,
  sanitizeJobId,
  jobFileName,
  MAX_LOG,
  MAX_DETAIL,
  isTerminal,
};