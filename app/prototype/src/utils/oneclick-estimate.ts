import type { ComboEstimateResult, ComboItem } from '../desktop/bridge';

/**
 * F4 实时预估白名单:与 spec §4 F4 逐字一致(11 键)。
 * preferMode 不在其中——它不参与 build_combos,变更须先 setProjectConfig 落盘再重算。
 * W5.1 增补 genre:题材结构库入口,选题材后组合排序偏置与 structure 摘要随预估实时生效。
 */
export const ONECLICK_ESTIMATE_KEYS = [
  'timelineCount',
  'customQuantity',
  'quantityMode',
  'minTotal',
  'maxTotal',
  'headRangeEpisodes',
  'headSharePct',
  'openPerHead',
  'endMatch',
  'avoidSimilar',
  'firstEpisodeExtra',
  'genre',
] as const;

export type OneclickEstimateKey = (typeof ONECLICK_ESTIMATE_KEYS)[number];

/** 防抖执行器:重复触发不叠加,窗口内只执行最后一次参数;cancel 丢弃挂起任务 */
export function debouncedEstimate<A extends unknown[]>(
  fn: (...args: A) => unknown,
  delayMs = 150,
): { run: (...args: A) => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    run(...args: A) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void fn(...args);
      }, delayMs);
    },
    cancel() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

/** 预估回包竞态闸门(评审 round1):慢 IPC 回包非最新一律丢弃 */
export interface EstimateGate {
  /** 发起新一次请求,领序号(旧序号全部过期) */
  begin(): number;
  /** 该序号是否仍是最新一次请求 */
  isLatest(seq: number): boolean;
  /** 作废全部在途回包(最新决策为「无预估」时用) */
  invalidate(): void;
}

export function createEstimateGate(): EstimateGate {
  let seq = 0;
  return {
    begin: () => ++seq,
    isLatest: (n) => n === seq,
    invalidate: () => {
      seq += 1;
    },
  };
}

/** 只保留白名单键,其余(preferMode、AI 配置等)一律剔除,不进实时预估 */
export function filterOverrides(patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of ONECLICK_ESTIMATE_KEYS) {
    if (key in patch) out[key] = patch[key];
  }
  return out;
}

/**
 * 生成前未保存参数同步补丁(评审 round1):startRun 前把白名单 overrides
 * 落盘,custom 模式的勾选条数覆盖同名键(选区为准);无待同步键返回 null。
 */
export function preRunConfigPatch(
  paramOverrides: Record<string, unknown>,
  quantityMode: string,
  selectionLength: number,
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = { ...filterOverrides(paramOverrides) };
  if (quantityMode === 'custom') patch.customQuantity = selectionLength;
  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * 预估 IPC 调用形状单点(C1 钉子):overrides 扁平对象直接作为桥接参数,
 * 不再二次包裹——preload comboEstimate(overrides) 已包一层,双层嵌套会被
 * combo_planner 白名单整体丢弃(11 键全部失效)。
 * v3.1 候选三态:pointIds(已采纳点)作第二参数透传;[] =显式空集,未传=全部点。
 */
export async function runEstimate(
  port: {
    comboEstimate(overrides: Record<string, unknown>, pointIds?: string[]): Promise<ComboEstimateResult | null>;
  } | null | undefined,
  overrides: Record<string, unknown>,
  pointIds?: string[],
): Promise<ComboEstimateResult | null> {
  if (!port?.comboEstimate) return null;
  try {
    return (await port.comboEstimate(overrides, pointIds)) ?? null;
  } catch {
    return null;
  }
}

/** quantityMode=max 时数量由可用组合上限决定,数量输入应禁用(spec F4) */
export function maxModeDisablesCount(quantityMode: string | undefined | null): boolean {
  return quantityMode === 'max';
}

export interface EstimateSummary {
  total: number;
  s1: number;
  s2: number;
  lines: string[];
  /** 结构化分解(W7.1 预估区精简):头部一行 + 可折叠明细 */
  headline: string;
  details: string[];
  warnings: string[];
}

/** combo_planner 在 combos 里附带 bucket(桥接类型未声明),按结构消费 */
type ComboBucket = ComboItem & { bucket?: string };

/**
 * 预估结果 → 展示行:S1=高光-钩子+高光-原片结尾(bucket 非 s2),
 * S2=第一集额外(bucket==='s2');N=0 只给可操作提示,不显示假数字。
 * W7.1:headline 不再重复「共 N 条」(调用方已展示),只给可用组合与策略分解。
 */
export function estimateSummary(result: ComboEstimateResult | null): EstimateSummary {
  if (!result) return { total: 0, s1: 0, s2: 0, lines: [], headline: '', details: [], warnings: [] };
  const combos = result.combos ?? [];
  let s1Hook = 0;
  let s1Fallback = 0;
  let s2 = 0;
  for (const combo of combos as ComboBucket[]) {
    if (combo.bucket === 's2') s2 += 1;
    else if (combo.endType === 'hook') s1Hook += 1;
    else s1Fallback += 1;
  }
  const total = result.total ?? combos.length;
  const s1 = s1Hook + s1Fallback;
  if (total === 0) {
    const warnings = [...(result.warnings ?? [])];
    const details = [...warnings, '可尝试:放宽每条时长区间,或回时间轴多标高光/钩子后再预估。'];
    return { total: 0, s1: 0, s2: 0, lines: details, headline: '暂无可组合', details, warnings };
  }
  const headline = `可用组合 ${result.available ?? 0}`;
  const details = [
    `主策略 S1:${s1} 条(高光-钩子 ${s1Hook} + 高光-原片结尾 ${s1Fallback})`,
  ];
  if (s2 > 0) details.push(`第一集额外 S2:${s2} 条`);
  details.push(`配额:前段 ${result.headQuota ?? 0} 条 · 后段 ${result.tailQuota ?? 0} 条`);
  const warnings = [...(result.warnings ?? [])];
  const lines = [headline, ...details, ...warnings];
  return { total, s1, s2, lines, headline, details, warnings };
}

/** 顶栏徽标条数(评审 round1):有预估给 estimateSummary 真实条数,未预估给「—」不造值 */
export function estimateBadgeTotal(estimate: ComboEstimateResult | null): string {
  return estimate ? String(estimateSummary(estimate).total) : '—';
}
