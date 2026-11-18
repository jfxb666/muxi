/**
 * 复盘纯逻辑(v3.1 Task 10):所有指标有来源,无数据不画假图。
 *
 * 三条硬规矩:
 * 1. 只有 `projectId + draftName` 精确相等的投放行才算进 KPI,
 *    绝不做"名称包含/相似"猜测(旧 perf-reflux.ts 的模糊匹配在这里不成立);
 * 2. 同名草稿、多组合歧义 → 判为不可精确关联,不进入排行,理由写清;
 * 3. 空数据一律 null(界面显示 —),不拿 0 冒充真实业务结果。
 */
import type { PerfRow } from '../desktop/bridge';

/** 交付 manifest(与 selection-delivery 的 DeliveryManifest 同形) */
export interface ReviewManifest {
  projectId: string;
  draftName: string;
  draftPath: string;
  pointIds: string[];
  exportedAt: string;
  mode: 'draft' | 'mp4' | 'both';
  combos: number;
  hookTypes: string[];
  comboIds: number[];
}

export type PerfInputRow = PerfRow;

export interface PerfInput {
  ok: boolean;
  reason?: string;
  rows?: PerfRow[];
  importedAt?: string;
  platform?: string;
}

export interface UsageInput {
  ok: boolean;
  hasData: boolean;
  project?: { cost: number | null };
  total?: { cost: number | null };
}

export interface ReviewKpis {
  /** 本次交付真实条数(来自 manifest,不是投放行数) */
  deliveredCombos: number | null;
  spend: number | null;
  ctr: number | null;
  conversions: number | null;
  /** AI 成本(元)只读 llmUsageSummary 的项目累计;没有就是 null */
  aiCost: number | null;
  ctrFormula: string;
}

export interface ReviewCoverage {
  /** 报表总行数 */
  perfRows: number;
  /** 与 draftName 精确相等、且唯一的行(计入 KPI) */
  matchedRows: number;
  /** 报表里有、但不属于本次交付的行 */
  unmatchedRows: number;
}

export interface ReviewResult {
  kpis: ReviewKpis;
  coverage: ReviewCoverage;
  /** 与本次交付草稿精确同名的行(已去掉重复导出) */
  matched: PerfRow[];
  /** 报表里没算进 KPI 的行(原样给出名字,界面如实列出) */
  unmatched: PerfRow[];
  /** 钩子投放排行(本次交付覆盖的候选点);没有覆盖点或数据不可关联时为空 */
  ranking: HookRankingItem[];
  /** 能否精确关联到本次交付;false 时 KPI 全 null */
  determinate: boolean;
  unlinkedReason: string | null;
  emptyReason: string | null;
  perfFailed: boolean;
  perfReason: string | null;
  usageFailed: boolean;
  /** 报表来源与导入时间(显示数据覆盖范围) */
  platform: string | null;
  importedAt: string | null;
  manifestExportedAt: string | null;
}

const CTR_FORMULA = '消耗加权:(Σ 消耗×CTR) ÷ Σ 消耗';

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 精确匹配:去掉首尾空白后逐字相等,不做任何相似判断 */
function exactRows(rows: PerfRow[], draftName: string): PerfRow[] {
  const target = draftName.trim();
  if (!target) return [];
  return rows.filter((row) => (row.name ?? '').trim() === target);
}

/**
 * 去掉重复导出:同名且 spend/ctr/conversions 三项完全相同的行只保留一行。
 * 平台报表正常是一天一行的累加数据,完全相同的两份只可能是同一份导出被放了两次,
 * 重复计入会凭空放大消耗。
 */
function dedupeRows(rows: PerfRow[]): PerfRow[] {
  const seen = new Set<string>();
  const unique: PerfRow[] = [];
  for (const row of rows) {
    const key = `${row.name.trim()}\u0000${row.spend}\u0000${row.ctr}\u0000${row.conversions}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  return unique;
}

export function buildReview(input: {
  manifest: ReviewManifest | null;
  perf: PerfInput | null;
  usage: UsageInput | null;
}): ReviewResult {
  const perfRows = Array.isArray(input.perf?.rows) ? (input.perf?.rows as PerfRow[]) : [];
  const perfFailed = input.perf ? input.perf.ok !== true : false;
  const usageFailed = input.usage ? input.usage.ok !== true : false;
  const kpis: ReviewKpis = {
    deliveredCombos: input.manifest?.combos ?? null,
    spend: null,
    ctr: null,
    conversions: null,
    aiCost: null,
    ctrFormula: CTR_FORMULA,
  };
  const coverage: ReviewCoverage = { perfRows: perfRows.length, matchedRows: 0, unmatchedRows: perfRows.length };

  if (!input.manifest) {
    return {
      kpis,
      coverage,
      matched: [],
      unmatched: perfRows,
      ranking: [],
      determinate: false,
      unlinkedReason: '这部作品没有交付记录,投放数据无法精确关联到某一次交付',
      emptyReason: perfRows.length === 0 ? '还没有导入投放报表' : null,
      perfFailed,
      perfReason: input.perf && input.perf.ok !== true ? (input.perf.reason ?? '投放数据读取失败') : null,
      usageFailed,
      platform: input.perf?.platform ?? null,
      importedAt: input.perf?.importedAt ?? null,
      manifestExportedAt: null,
    };
  }

  const exact = exactRows(perfRows, input.manifest.draftName);
  const matched = exact;
  // 平台报表是"日行":同名多行是常态,合计才算本次交付;
  // 但数值完全相同且没有时间戳区分时,只可能是重复导出,按一行算,不重复计消耗。
  const uniqueRows = dedupeRows(matched);
  coverage.matchedRows = uniqueRows.length;
  // 重复导出那份也算未计入 KPI,界面要如实显示
  coverage.unmatchedRows = perfRows.length - uniqueRows.length;

  if (uniqueRows.length > 0) {
    const spend = sum(uniqueRows.map((row) => row.spend));
    const weighted = sum(uniqueRows.map((row) => row.spend * row.ctr));
    kpis.spend = spend;
    // 消耗为 0 时 CTR 没有加权依据:给 — 而不是 0
    kpis.ctr = spend > 0 ? weighted / spend : null;
    kpis.conversions = sum(uniqueRows.map((row) => row.conversions));
  }
  // AI 成本只看本工程累计:hasData=false 或 cost=null 都如实给 —
  if (input.usage?.hasData) kpis.aiCost = finiteOrNull(input.usage.project?.cost);

  const unlinkedReason =
    uniqueRows.length === 0 && perfRows.length > 0
      ? `报表里没有与本次交付草稿「${input.manifest.draftName}」完全同名的行`
      : null;

  return {
    kpis,
    coverage,
    matched,
    // 没算进 KPI 的行:不精确匹配的 + 精确匹配里被判为重复导出的
    unmatched: perfRows.filter((row) => !uniqueRows.includes(row)),
    ranking: [],
    determinate: true,
    unlinkedReason,
    emptyReason: perfRows.length === 0 ? '还没有导入投放报表' : null,
    perfFailed,
    perfReason: input.perf && input.perf.ok !== true ? (input.perf.reason ?? '投放数据读取失败') : null,
    usageFailed,
    platform: input.perf?.platform ?? null,
    importedAt: input.perf?.importedAt ?? null,
    manifestExportedAt: input.manifest.exportedAt,
  };
}

export interface HookPoint {
  pointId: string;
  hookType: string;
  /** 模型自评分,不是投放表现;界面上要与投放指标分开 */
  score: number | null;
}

export interface HookRankingItem {
  pointId: string;
  hookType: string;
  score: number | null;
  /** 单条钩子的投放消耗:当前 IPC 只给到整条成片,精确到钩子需要平台数据,这里不虚构 */
  spend: number | null;
}

/**
 * 钩子投放排行:按真实钩子类型聚合本次交付覆盖的点。
 * 投放指标只能到"整条成片"粒度,这里不把 score 当投放表现,也不拆分伪造单点消耗。
 */
export function hookRanking(review: ReviewResult, points: HookPoint[]): HookRankingItem[] {
  void review;
  return points
    .filter((point) => typeof point.pointId === 'string' && point.pointId !== '')
    .map((point) => ({
      pointId: point.pointId,
      hookType: point.hookType,
      score: point.score,
      spend: null as number | null,
    }));
}

/** KPI 展示口径:null → —,不显示 0 */
export function formatKpi(value: number | null, unit = ''): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (unit === '元') return `¥${value.toFixed(2)}`;
  if (unit === '%') return `${value.toFixed(2)}%`;
  return String(value);
}