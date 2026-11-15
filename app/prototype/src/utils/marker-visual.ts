/**
 * W2.3 打点工位可视化纯逻辑:双轨热力分桶(10s 桶)+ 钩子徽章/强度分档文案。
 * 纯函数、零 React 依赖;颜色只产 tailwind 语义类名,双主题由 token 兜底。
 */
import type { AiPoint, HookType } from '../desktop/bridge';

/** 热力条桶宽:10 秒/桶 */
export const HEAT_BUCKETS = 10_000;

export interface MarkerHeat {
  bucketMs: number;
  count: number;
  /** 每桶高光点数(按起点归桶) */
  highlight: number[];
  /** 每桶钩子点数(按起点归桶) */
  hook: number[];
}

/**
 * 时间轴 10s 桶双轨热力:点按 start_ms 归桶(跨桶点算起点所在桶,一眼读密度不重复计)。
 * durationMs ≤ 0 时至少给 1 桶,避免除零。
 */
export function markerHeatBuckets(points: AiPoint[], durationMs: number): MarkerHeat {
  const total = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : HEAT_BUCKETS;
  const count = Math.max(1, Math.ceil(total / HEAT_BUCKETS));
  const highlight = new Array<number>(count).fill(0);
  const hook = new Array<number>(count).fill(0);
  for (const p of points ?? []) {
    if (!p || (p.type !== 'highlight' && p.type !== 'hook')) continue;
    const idx = Math.min(count - 1, Math.max(0, Math.floor(p.start_ms / HEAT_BUCKETS)));
    if (p.type === 'highlight') highlight[idx] += 1;
    else hook[idx] += 1;
  }
  return { bucketMs: HEAT_BUCKETS, count, highlight, hook };
}

/** 五类钩子的中文标签(与产线 HOOK_TYPE_LABEL 对齐) */
export const HOOK_TYPE_LABELS: Record<HookType, string> = {
  conflict: '冲突',
  reversal: '反转',
  suspense: '悬念',
  emotion: '情绪',
  spectacle: '名场面',
};

/**
 * 钩子类型徽章:枚举值给「hook-<type>」语义色类(在 global.css 例外区定义);
 * 历史自由文本/未知值原样展示,归入 hook-other 中性色,不报错不丢字。
 */
export function hookBadge(hookType?: string): { label: string; className: string } {
  if (!hookType) return { label: '', className: '' };
  const known = (Object.keys(HOOK_TYPE_LABELS) as HookType[]).find((k) => k === hookType);
  if (known) return { label: HOOK_TYPE_LABELS[known], className: `hook-${known}` };
  return { label: hookType, className: 'hook-other' };
}

/** 钩子强度分档文案(0-100);无分(未评定)返回空串 */
export function hookScoreLabel(score?: number | null): string {
  if (typeof score !== 'number' || !Number.isFinite(score)) return '';
  if (score >= 85) return '极强';
  if (score >= 70) return '强';
  if (score >= 55) return '中';
  return '弱';
}
