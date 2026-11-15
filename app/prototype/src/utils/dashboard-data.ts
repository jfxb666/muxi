/**
 * W3.1 数据驾驶舱纯逻辑:钩子评分 → 10 桶直方图归一化 + 梯队聚合统计。
 * 纯函数、零 React 依赖;梯队口径复用 W2.4 hook-tiers(≥75 冲量 / 55-74 稳健 / <55 测试)。
 */
import type { AiPoint } from '../desktop/bridge';
import { tierOfScore, type HookTier } from './hook-tiers';

/** 直方图固定 10 桶,每桶 10 分宽:[0,10) [10,20) … [90,100] */
export const HISTOGRAM_BUCKETS = 10;

/** 钩子强度分数组 → 10 桶计数(左闭右开,100 收敛进末桶;非法/缺省不计入) */
export function histogramOfScores(scores: ReadonlyArray<number | null | undefined>): number[] {
  const buckets = new Array<number>(HISTOGRAM_BUCKETS).fill(0);
  for (const raw of scores ?? []) {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    const clamped = Math.max(0, Math.min(100, raw));
    const idx = Math.min(HISTOGRAM_BUCKETS - 1, Math.floor(clamped / 10));
    buckets[idx] += 1;
  }
  return buckets;
}

export interface TierAggregate {
  /** 参与统计的钩子点数(高光点不计) */
  total: number;
  counts: Record<HookTier, number>;
  /** 冲量档占比 0-100(整数;总数 0 时为 0)——「3 秒看出冲量潜力」的判读数 */
  surgePct: number;
}

/** 点列表 → 梯队聚合(只看钩子点;缺 hook_score 按 0 计入测试档) */
export function tierAggregate(points: ReadonlyArray<AiPoint | null | undefined>): TierAggregate {
  const counts: Record<HookTier, number> = { surge: 0, steady: 0, probe: 0 };
  let total = 0;
  for (const p of points ?? []) {
    if (!p || p.type !== 'hook') continue;
    total += 1;
    counts[tierOfScore(p.hook_score)] += 1;
  }
  const surgePct = total > 0 ? Math.round((counts.surge / total) * 100) : 0;
  return { total, counts, surgePct };
}
