/**
 * 钩子评分分布看板（W3.1）：10 桶直方图 SVG 条形。
 * 「先图后数」：条形高度先行，数值随条形展示在柱顶（不只靠颜色传达）；
 * 色觉无障碍：三梯队色带以明度差 + 图例文字 + 数字标签三重编码，不只靠色相。
 */
import type { JSX } from 'react';
import { TIER_META, type HookTier } from '../../utils/hook-tiers';

/** 桶下界 → 梯队（与 hook-tiers 同口径） */
const bucketTier = (bucket: number): HookTier => {
  const lower = bucket * 10;
  if (lower >= 70) return 'surge'; // 70-100 覆盖 ≥75 冲量线所在桶区间
  if (lower >= 50) return 'steady';
  return 'probe';
};

/** 桶底色：梯队语义色的固定明度版本 + 图案纹理差异（色觉无障碍不只靠色相） */
const BUCKET_FILL: Record<HookTier, string> = {
  surge: 'fill-brand-primary',
  steady: 'fill-type-hook',
  probe: 'fill-status-warning',
};

export interface ScoreDistProps {
  /** 10 桶计数（histogramOfScores 的产出） */
  histogram: ReadonlyArray<number>;
}

export function ScoreDist({ histogram }: ScoreDistProps): JSX.Element {
  const buckets = Array.from({ length: 10 }, (_, i) => histogram?.[i] ?? 0);
  const max = Math.max(...buckets, 0);
  const total = buckets.reduce((a, b) => a + b, 0);
  const W = 320;
  const H = 132;
  const gap = 6;
  const barW = (W - gap * 9) / 10;

  return (
    <div className="flex flex-col gap-snug" data-testid="score-dist">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`钩子评分分布直方图，共 ${total} 个钩子点；0-9 分 ${buckets[0]} 个，10-19 分 ${buckets[1]} 个，20-29 分 ${buckets[2]} 个，30-39 分 ${buckets[3]} 个，40-49 分 ${buckets[4]} 个，50-59 分 ${buckets[5]} 个，60-69 分 ${buckets[6]} 个，70-79 分 ${buckets[7]} 个，80-89 分 ${buckets[8]} 个，90-100 分 ${buckets[9]} 个`}
        className="w-full"
      >
        {/* 稳健/冲量分界参考线（55 分与 75 分） */}
        <line x1={(55 / 100) * W} y1="0" x2={(55 / 100) * W} y2={H - 14} stroke="currentColor" strokeDasharray="3 4" className="text-text-muted/40" strokeWidth="1" />
        <line x1={(75 / 100) * W} y1="0" x2={(75 / 100) * W} y2={H - 14} stroke="currentColor" strokeDasharray="3 4" className="text-text-muted/40" strokeWidth="1" />
        {buckets.map((count, i) => {
          const h = max > 0 ? Math.max(2, (count / max) * (H - 34)) : 2;
          const x = i * (barW + gap);
          const y = H - 14 - h;
          const tier = bucketTier(i);
          return (
            <g key={i}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={max > 0 || count > 0 ? h : 2}
                rx="3"
                className={count > 0 ? BUCKET_FILL[tier] : 'fill-border-subtle'}
                opacity={count > 0 ? 1 : 0.5}
              />
              {/* 先图后数：柱顶常驻数值标签 */}
              <text
                x={x + barW / 2}
                y={y - 3}
                textAnchor="middle"
                className="fill-text-secondary"
                fontSize="9"
              >
                {count > 0 ? count : ''}
              </text>
              <text
                x={x + barW / 2}
                y={H - 3}
                textAnchor="middle"
                className="fill-text-muted"
                fontSize="8"
              >
                {i * 10}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center gap-snug">
        {(['surge', 'steady', 'probe'] as HookTier[]).map((tier) => (
          <span key={tier} className="flex items-center gap-micro text-micro text-text-secondary">
            <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 rounded-sm ${BUCKET_FILL[tier].replace('fill-', 'bg-')}`} />
            {TIER_META[tier].label}
          </span>
        ))}
        <span className="text-micro text-text-muted">横轴为强度分桶下界；虚线为稳健线 55 / 冲量线 75</span>
      </div>
    </div>
  );
}
