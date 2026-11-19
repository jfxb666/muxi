/**
 * 进度事件归一 + Job 推进(PRD §9.1 事件契约 / §9.2 权重 / §7.3 两层界面)。
 *
 * 一条来自 Python 产线、字幕脚本或主进程的进度 payload,要先后喂给:
 * - Job 文件(落盘,崩溃后还能说清跑到哪);
 * - 界面(desktop:progress 事件,带 taskId/stage/unit 几个增量字段)。
 *
 * 这里只做纯映射,不碰 IPC、不碰 React:
 * projectProgressEvent(payload, ctx) 给出一条契约字段齐全的事件与 Job 的更新补丁。
 */

const { STAGE_WEIGHTS, projectJob } = require('./job.cjs');

/** 契约里的 phase;probing 是旧事件(分集探测)的阶段语义,原样透传 */
const PHASES = Object.freeze(['start', 'running', 'done', 'error', 'probing']);
const LEGACY_PHASE_ALIAS = Object.freeze({ run: 'running' });
const UNITS = Object.freeze(['episode', 'clip', 'batch']);

/** python 的 task 名 → 契约 stage 名(analysis 链里 probe/ocr/merge 同名,不映射) */
const STAGE_ALIAS = Object.freeze({
  'llm-batch': 'llm-batch',
  ai: 'llm-batch',
  batch: 'llm-batch',
});

/** task 名 → Job kind(主进程内部使用) */
const PIPELINE_STAGE_ALIAS = Object.freeze({
  probe: 'probe',
});

const normalizePhase = (raw, fallback = 'running') => {
  const value = String(raw ?? '').trim().toLowerCase();
  const phase = LEGACY_PHASE_ALIAS[value] || value;
  return PHASES.includes(phase) ? phase : fallback;
};

const normalizeStage = (raw) => {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return '';
  return STAGE_ALIAS[value] || value;
};

const normalizeUnit = (raw) => {
  const value = String(raw ?? '').trim().toLowerCase();
  return UNITS.includes(value) ? value : '';
};

/**
 * 某阶段在权重表里的起点百分比:用来给「只有一条 running、没有 stagePercents」
 * 的旧式事件兜一个不自洽的进度?——不兜。这里只回答「这个 stage 属于哪个权重表」。
 */
const weightTableOf = (kind) => STAGE_WEIGHTS[kind] || null;

/**
 * 一条 payload → 契约事件 + Job 补丁。
 *
 * ctx:
 * - kind: 'pipeline' | 'analysis' | 'ai-analyze'(决定权重表与 taskId 归属);
 * - taskId: 本次运行的主键(界面按它匹配,不再按 kind 猜);
 * - projectId: 工程 id(界面据此只认本工程的事件);
 *
 * 兼容约定(§9.1「缺省回落」):
 * - stage 缺省 → 回落 phase(分析链就靠这个:probe/ocr/merge 既是 task 也是 stage);
 * - phase 'run' → 'running';未知 phase → 'running';
 * - pipelined 事件在 pipeline-service 里已被压平(原 task 落到 pipelineTask),这里优先读 stage。
 */
const projectProgressEvent = (payload, ctx = {}) => {
  const source = payload && typeof payload === 'object' ? payload : {};
  const kind = ctx.kind || (source.task === 'pipeline' ? 'pipeline' : 'analysis');
  const origin = String(source.stage || source.pipelineTask || '').trim();
  // task 只是「哪条链路」;真正的阶段先看 stage/pipelineTask,再回落该链路的 phase
  const stage = normalizeStage(origin) || normalizeStage(source.phase);
  const phase = normalizePhase(source.phase);
  const percent = Math.max(0, Math.min(100, Number(source.percent) || 0));
  const current = Math.max(0, Number(source.current) || 0);
  const total = Math.max(0, Number(source.total) || 0);
  const event = {
    task: kind,
    ...(ctx.taskId ? { taskId: String(ctx.taskId) } : {}),
    ...(ctx.projectId ? { projectId: String(ctx.projectId) } : {}),
    stage,
    phase,
    percent,
    current,
    total,
  };
  if (source.unit) {
    const unit = normalizeUnit(source.unit);
    if (unit) event.unit = unit;
  }
  if (typeof source.file === 'string' && source.file) event.file = source.file;
  // 契约里 percent 一直是「整条线」的进度(界面按它算总条),阶段自身百分比另开字段,
  // 这样面板的「本阶段 x%」不会拿总进度去冒充。
  if (typeof source.stagePercent === 'number' && Number.isFinite(source.stagePercent)) {
    event.stagePercent = Math.max(0, Math.min(100, Number(source.stagePercent)));
  }
  return event;
};

/**
 * 契约事件 → Job 更新补丁。
 * - start:进入该阶段(0 或给定 percent),状态 running;
 * - running:推进该阶段百分比 + 当前单元;
 * - done:该阶段 100%,后面还有阶段就继续 next stage,没有就保持;
 * - error:交给调用方 settle failed(这里只给 patch,由调用方带错误文案)。
 */
const jobPatchFromEvent = (event, { nextStage = '' } = {}) => {
  const patch = {};
  if (!event) return patch;
  if (event.stage) patch.stage = event.stage;
  // stagePercent 是本阶段自己的 0–100;老事件没有这个字段时才回落到 percent
  const stagePercentOf = () => (typeof event.stagePercent === 'number' ? event.stagePercent : event.percent);
  if (event.phase === 'start') {
    patch.status = 'running';
    patch.stagePercent = stagePercentOf();
  } else if (event.phase === 'running') {
    patch.status = 'running';
    patch.stagePercent = stagePercentOf();
  } else if (event.phase === 'done') {
    patch.status = 'running';
    patch.stagePercent = 100;
  }
  if (event.current) patch.current = event.current;
  if (event.total) patch.total = event.total;
  if (event.unit) patch.unit = event.unit;
  if (event.file) patch.file = event.file;
  if (event.phase === 'done' && nextStage && nextStage !== event.stage) {
    // 阶段做完就预置下一阶段的起点,让「还要多久」在下一步事件到来前不失真
    patch.stage = event.stage;
    patch.next = nextStage;
  }
  return patch;
};

/** 主进程用:Job 快照 → 界面投影(单一入口,IPC 与测试共用) */
const toJobView = (job) => projectJob(job);

module.exports = {
  PHASES,
  UNITS,
  STAGE_ALIAS,
  PIPELINE_STAGE_ALIAS,
  normalizePhase,
  normalizeStage,
  projectProgressEvent,
  jobPatchFromEvent,
  weightTableOf,
  toJobView,
};