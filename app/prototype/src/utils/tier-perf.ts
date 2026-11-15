/**
 * W4.4 回流评分接入排序(消费侧):钩子点 + 平台回流行 → 回流加权梯队。
 * 口径:规则分(hook_score)为底,命中回流的点按 perfWeightedTierScore 浮动
 * (CTR 越高加分越多;消耗越大越信回流;无回流数据的点保持规则分)。
 * 可开关,默认开。纯函数、零 React 依赖。
 */
import type { AiPoint } from '../desktop/bridge';
import { perfForPoint, type PerfRowLike, type PointPerf } from './perf-reflux';
import { perfWeightedTierScore, tierOfScore, type HookTier } from './hook-tiers';

export type { PerfRowLike, PointPerf };

/** 带梯队判定与回流列的点条目(排序产物,不改入参点) */
export interface RankedPoint<P extends AiPoint = AiPoint> {
  point: P;
  /** 规则分(缺省 0) */
  ruleScore: number;
  /** 回流加权后的梯队分(开关关/无回流 = 规则分) */
  tierScore: number;
  tier: HookTier;
  /** 命中的回流行;无匹配为 null */
  perf: PointPerf | null;
}

export interface TierPerfOptions {
  /** 回流接入开关;默认 true(计划 W4.4:可开关,默认开) */
  enabled?: boolean;
}

/** 单点梯队(带回流):命中回流 → 加权分归档;否则规则分 */
export function tierOfScoreWithPerf(
  point: AiPoint | null | undefined,
  rows: ReadonlyArray<PerfRowLike> | null | undefined,
  options: TierPerfOptions = {},
): HookTier {
  return rankPointsWithPerf(point ? [point] : [], rows, options)[0]?.tier ?? tierOfScore(baseScoreOf(point));
}

/** W5.2 基础分:优先取模型烘焙的加权分(规则分×题材钩子权重),缺省回退规则分 */
function baseScoreOf(point: AiPoint | null | undefined): number {
  if (!point) return 0;
  if (typeof point.hook_score_weighted === 'number' && Number.isFinite(point.hook_score_weighted)) {
    return Math.max(0, Math.min(100, point.hook_score_weighted));
  }
  return typeof point.hook_score === 'number' && Number.isFinite(point.hook_score)
    ? Math.max(0, Math.min(100, point.hook_score))
    : 0;
}

/** 点列表 → 排序条目(含回流列与最终梯队;高光点不参与;不改入参) */
export function rankPointsWithPerf<P extends AiPoint>(
  points: ReadonlyArray<P> | null | undefined,
  rows: ReadonlyArray<PerfRowLike> | null | undefined,
  options: TierPerfOptions = {},
): Array<RankedPoint<P>> {
  const enabled = options.enabled !== false;
  const out: Array<RankedPoint<P>> = [];
  for (const point of points ?? []) {
    if (!point || point.type !== 'hook') continue;
    const ruleScore = typeof point.hook_score === 'number' && Number.isFinite(point.hook_score)
      ? Math.max(0, Math.min(100, point.hook_score))
      : 0;
    const perf = perfForPoint(point, rows);
    const tierScore = enabled && perf
      ? perfWeightedTierScore(baseScoreOf(point), perf, perf.spend)
      : baseScoreOf(point);
    out.push({ point, ruleScore, tierScore, tier: tierOfScore(tierScore), perf });
  }
  return out;
}
