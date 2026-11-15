/**
 * W2.4 三梯队输出(冲量/稳健/测试):钩子强度分 → 梯队归档 + 梯队徽章语义。
 * 纯函数、零 React 依赖;颜色只产 tailwind 语义类名,双主题由 token 兜底。
 * 口径(计划 W2.4):score≥75 冲量;55-74 稳健;<55 测试;同分按开头钩子分优先。
 */
import type { AiPoint, ComboItem } from '../desktop/bridge';

export type HookTier = 'surge' | 'steady' | 'probe';

export interface TierMeta {
  tier: HookTier;
  label: string;
  className: string;
}

export const TIER_META: Record<HookTier, TierMeta> = {
  surge: { tier: 'surge', label: '冲量', className: 'bg-brand-primary/15 text-brand-primary border-brand-primary/30' },
  steady: { tier: 'steady', label: '稳健', className: 'bg-type-hook/15 text-type-hook border-type-hook/30' },
  probe: { tier: 'probe', label: '测试', className: 'bg-status-warning/15 text-status-warning border-status-warning/30' },
};

export const TIER_SURGE_MIN = 75;
export const TIER_STEADY_MIN = 55;

/** 钩子强度分(0-100,越界收敛;缺省按 0 计)→ 梯队 */
export function tierOfScore(score: number | null | undefined): HookTier {
  const n = typeof score === 'number' && Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : 0;
  if (n >= TIER_SURGE_MIN) return 'surge';
  if (n >= TIER_STEADY_MIN) return 'steady';
  return 'probe';
}

/** 组合条目的梯队:结尾钩子分定档;同分由开头钩子分优先破平(计划口径)。
 *  ComboItem 上的可选分数字段由 bridge 透传,缺省按 0。 */
export function comboTier(combo: Pick<ComboItem, 'endHookScore' | 'startHookScore'>): HookTier {
  const end = tierOfScore(combo.endHookScore);
  if (end !== 'probe') return end;
  // 结尾未达稳健档时,开头钩子分 ≥ 稳健线可把整体抬到稳健(开头钩子分优先的同分破平语义)
  const start = tierOfScore(combo.startHookScore);
  return start === 'surge' || start === 'steady' ? 'steady' : 'probe';
}

export function tierMeta(tier: HookTier): TierMeta {
  return TIER_META[tier];
}

/** 梯队排序权重:冲量 < 稳健 < 测试(升序展示,先测哪条一目了然) */
export const TIER_ORDER: Record<HookTier, number> = { surge: 0, steady: 1, probe: 2 };

/** 按梯队升序稳定排序(同梯队保持原相对顺序);不改入参 */
export function sortByTier<T extends { tier: HookTier }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);
}

/** 梯队分布计数(全档补零,便于摘要条稳定渲染三档) */
export function tierCounts<T extends { tier: HookTier }>(items: readonly T[]): Record<HookTier, number> {
  const out: Record<HookTier, number> = { surge: 0, steady: 0, probe: 0 };
  for (const item of items) out[item.tier] += 1;
  return out;
}

/** 点列表 → 梯队计数(驾驶舱/摘要复用):只看钩子点 */
export function tierCountsFromPoints(points: readonly AiPoint[]): Record<HookTier, number> {
  const out: Record<HookTier, number> = { surge: 0, steady: 0, probe: 0 };
  for (const p of points ?? []) {
    if (!p || p.type !== 'hook') continue;
    out[tierOfScore(p.hook_score)] += 1;
  }
  return out;
}

// ── W4.4 回流评分接入排序(数据驱动 v1) ─────────────────────────────────
// 口径:规则分(模型/打点分)为底,平台回流 CTR 做有界浮动;消耗越大越信回流,
// 无回流数据的素材保持规则分不动(验收口径)。

/** 回流行(bridge.PerfRow 的最窄结构子集,便于纯函数测试) */
export interface PerfLike {
  name: string;
  spend: number;
  ctr: number;
  conversions: number;
}

/** 基准 CTR(%):短剧信息流投放的经验中位;CTR 高于它加分、低于它减分 */
export const PERF_CTR_BASELINE = 1.5;
/** CTR 每高出基准 1 倍 → 规则分 ±20 分(有界浮动,不喧宾夺主) */
export const PERF_CTR_GAIN = 20;
/** 消耗置信半饱和常数(元):花到 250 元时回流权重 0.5,1000 元≈0.8 */
export const PERF_SPEND_HALF = 250;

/** CTR 加成:rule + GAIN×(ctr/BASELINE − 1),钳位 0-100;ctr 非法/≤0 → 原分 */
export function perfLiftedScore(ruleScore: number, ctr: number): number {
  const base = Number.isFinite(ruleScore) ? ruleScore : 0;
  const c = Number(ctr);
  if (!Number.isFinite(c) || c <= 0) return clamp100(base);
  return clamp100(base + PERF_CTR_GAIN * (c / PERF_CTR_BASELINE - 1));
}

const clamp100 = (n: number): number => Math.max(0, Math.min(100, n));

/** 消耗置信(0~1):spend/(spend+HALF);无消耗 → 0(完全不信回流) */
export function perfConfidence(spend: number): number {
  const s = Number(spend);
  if (!Number.isFinite(s) || s <= 0) return 0;
  return s / (s + PERF_SPEND_HALF);
}

/** 回流加权分 = 置信×CTR 加成分 + (1−置信)×规则分;无回流/无消耗 → 规则分 */
export function perfWeightedTierScore(
  ruleScore: number,
  perf: PerfLike | null | undefined,
  totalSpend: number,
): number {
  const base = Number.isFinite(ruleScore) ? ruleScore : 0;
  if (!perf || typeof perf.ctr !== 'number') return clamp100(base);
  const confidence = perfConfidence(totalSpend);
  if (confidence <= 0) return clamp100(base);
  const lifted = perfLiftedScore(base, perf.ctr);
  return clamp100(confidence * lifted + (1 - confidence) * base);
}
