/**
 * W6.3 错误边界与自愈:渲染层崩溃报告纯逻辑(无 React 依赖)。
 * - errorKind:按证据(错误对象上的 stage/runStage)+ 关键词把错误归到产线/渲染/未知;
 * - recentErrors 环形缓冲:同指纹(message+stack 摘要)归并计数,供诊断包与恢复页展示;
 * - buildErrorReport:ErrorBoundary 捕获后生成统一形状报告,stack 截断防爆内存。
 */

/** 错误类别:产线(pipeline)崩溃 / 渲染层(renderer)崩溃 / 未知 */
export const ERROR_KIND_PIPELINE = 'pipeline';
export const ERROR_KIND_RENDERER = 'renderer';
export const ERROR_KIND_UNKNOWN = 'unknown';
export type ErrorKind = typeof ERROR_KIND_PIPELINE | typeof ERROR_KIND_RENDERER | typeof ERROR_KIND_UNKNOWN;

/** 报告字段截断上限:stack 4k / message 500,足够定位又不撑爆诊断包 */
export const MAX_STACK_CHARS = 4000;
export const MAX_MESSAGE_CHARS = 500;

/** 最近错误环形缓冲上限 */
const RECENT_LIMIT = 20;

export interface RecentErrorEntry {
  /** 稳定指纹:同错误重复发生复用同一 id */
  id: string;
  kind: ErrorKind;
  message: string;
  digest: string;
  count: number;
  lastAt: string;
}

export interface ErrorReport {
  kind: ErrorKind;
  message: string;
  digest: string;
  occurredAt: string;
  page: string;
  projectName: string;
  stage: number | null;
  stack: string;
  extra: Record<string, unknown>;
  recent: RecentErrorEntry[];
}

const messageOf = (error: unknown): string => {
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message?: unknown }).message ?? '');
  if (typeof error === 'string') return error;
  return '';
};

const stackOf = (error: unknown): string => {
  if (error && typeof error === 'object' && 'stack' in error) return String((error as { stack?: unknown }).stack ?? '');
  return '';
};

/** 稳定摘要:FNV-1a 变体,够区分错误指纹,非安全哈希 */
const stableHash = (input: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
};

/** 错误指纹:message + stack 首行(位置信息),同一错误重发复用同一条目 */
export const errorDigest = (error: unknown): string =>
  stableHash(`${messageOf(error).slice(0, MAX_MESSAGE_CHARS)}|${stackOf(error).split('\n').slice(0, 2).join('\n')}`);

const PIPELINE_HINTS = ['pipeline', 'run_pipeline', 'result.json', 'spec.json', 'ffmpeg', 'ffprobe', '产线', '建稿', '草稿', '切点', '组合器'];

/** 产线错误判定:错误对象带 stage/runStage 证据优先,其次 message 关键词 */
export const errorKind = (error: unknown): ErrorKind => {
  if (error && typeof error === 'object') {
    const tagged = error as { stage?: unknown; runStage?: unknown };
    if (typeof tagged.stage === 'string' && tagged.stage) return ERROR_KIND_PIPELINE;
    if (typeof tagged.runStage === 'string' && tagged.runStage) return ERROR_KIND_PIPELINE;
  }
  const message = messageOf(error).toLowerCase();
  if (!message) return ERROR_KIND_UNKNOWN;
  for (const hint of PIPELINE_HINTS) {
    if (message.includes(hint.toLowerCase())) return ERROR_KIND_PIPELINE;
  }
  if (message.includes('render') || message.includes('组件') || message.includes('渲染')) return ERROR_KIND_RENDERER;
  return ERROR_KIND_UNKNOWN;
};

/** 最近错误缓冲(模块级;桌面壳单例运行,无需按工程隔离) */
let recent: RecentErrorEntry[] = [];

/** 记录一次错误:同指纹归并计数;环形缓冲封顶 20 条,溢出丢最旧 */
export const pushRecentError = (error: unknown): RecentErrorEntry => {
  const digest = errorDigest(error);
  const now = new Date().toISOString();
  const existing = recent.find((entry) => entry.digest === digest);
  if (existing) {
    existing.count += 1;
    existing.lastAt = now;
    return existing;
  }
  const entry: RecentErrorEntry = {
    id: `err-${digest}`,
    kind: errorKind(error),
    message: messageOf(error).slice(0, MAX_MESSAGE_CHARS),
    digest,
    count: 1,
    lastAt: now,
  };
  recent.push(entry);
  if (recent.length > RECENT_LIMIT) recent = recent.slice(recent.length - RECENT_LIMIT);
  return entry;
};

/** 只读快照(最新在后) */
export const recentErrors = (): RecentErrorEntry[] => recent.map((entry) => ({ ...entry }));

/** 测试与恢复成功后清空 */
export const resetRecentErrors = (): void => {
  recent = [];
};

/** ErrorBoundary 捕获后构建统一报告:进诊断包 + 恢复页展示 */
export function buildErrorReport(opts: {
  error: unknown;
  page: string;
  projectName?: string;
  stage?: number | null;
  extra?: Record<string, unknown>;
}): ErrorReport {
  const { error, page } = opts;
  const entry = pushRecentError(error);
  return {
    kind: entry.kind,
    message: messageOf(error).slice(0, MAX_MESSAGE_CHARS),
    digest: entry.digest,
    occurredAt: entry.lastAt,
    page,
    projectName: opts.projectName ?? '',
    stage: typeof opts.stage === 'number' ? opts.stage : null,
    stack: stackOf(error).slice(0, MAX_STACK_CHARS),
    extra: opts.extra && typeof opts.extra === 'object' ? { ...opts.extra } : {},
    recent: recentErrors(),
  };
}
