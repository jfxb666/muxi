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
