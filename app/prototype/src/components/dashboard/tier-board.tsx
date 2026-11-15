/**
 * 素材梯队看板（W3.1 → W4.4 数据驱动升级）：三列卡片流（冲量 / 稳健 / 测试）。
 * 数据源 = 真实钩子点（ai_highlight.json）；梯队口径复用 W2.4 tierOfScore；
 * W4.4：接平台回流报表后，命中素材按回流加权分浮动梯队（可开关，默认开）；
 * 无回流数据的点保持规则分。每列展示卡片（集号 + 分数 + 理由 + 回流列），空档如实「暂无」。
 */
import type { JSX } from 'react';
import type { AiPoint } from '../../desktop/bridge';
import { TIER_META, type HookTier } from '../../utils/hook-tiers';
import { rankPointsWithPerf, type RankedPoint } from '../../utils/tier-perf';
import { perfSummaryDisplay } from '../../utils/perf-reflux-display';

const TIER_ORDER: HookTier[] = ['surge', 'steady', 'probe'];

const TIER_HINT: Record<HookTier, string> = {
  surge: '强度分 ≥75，优先出片冲量',
  steady: '强度分 55–74，稳着出',
  probe: '强度分 <55，先小规模测试',
};

export interface TierBoardProps {
  points: ReadonlyArray<AiPoint>;
  /** 平台回流行（W4.4）；空 = 全部按规则分 */
  perfRows?: ReadonlyArray<{ name: string; spend: number; ctr: number; conversions: number }> | null;
  /** 回流接入开关；默认开 */
  perfEnabled?: boolean;
}

/** 单列梯队卡流 */
function TierColumn({ tier, entries }: { tier: HookTier; entries: RankedPoint[] }) {
  const meta = TIER_META[tier];
  return (
    <section
      className="u-glass flex min-w-0 flex-col gap-snug rounded-xl p-snug"
      data-testid={`tier-column-${tier}`}
      aria-label={`${meta.label}梯队`}
    >
      <header className="flex items-center justify-between gap-tight">
        <div className="flex min-w-0 flex-col">
          <span className={`inline-flex w-fit items-center rounded-sm border px-micro py-micro text-micro font-semibold ${meta.className}`}>
            {meta.label}
          </span>
          <span className="mt-micro text-micro text-text-muted">{TIER_HINT[tier]}</span>
        </div>
        <span className="text-title-sm font-bold text-text-primary u-num" data-testid={`tier-count-${tier}`}>
          {entries.length}
        </span>
      </header>
      {entries.length === 0 ? (
        <p className="rounded-md border border-dashed border-border-subtle px-snug py-snug text-caption text-text-muted">
          暂无这一档的钩子点
        </p>
      ) : (
        <ul className="flex max-h-[420px] flex-col gap-tight overflow-y-auto pr-micro">
          {entries.map(({ point, tierScore, perf }) => (
            <li
              key={point.point_id}
              className="flex flex-col gap-micro rounded-md border border-border-subtle bg-surface-base px-snug py-tight"
              data-testid="tier-card"
            >
              <div className="flex items-center justify-between gap-tight">
                <span className="text-caption font-semibold text-text-primary">
                  第 {point.episode} 集
                </span>
                <span className="text-caption font-bold text-text-primary u-num" title="回流加权分">
                  {Math.round(tierScore)}
                  <span className="text-micro font-normal text-text-muted"> 分</span>
                </span>
              </div>
              <p className="line-clamp-2 text-micro leading-relaxed text-text-secondary">
                {point.description || point.content || point.tag || '（无描述）'}
              </p>
              {perf ? (
                <p className="flex flex-wrap items-center gap-micro text-micro text-text-muted" data-testid="tier-card-perf">
                  <span className="rounded-sm bg-brand-primary/10 px-micro py-micro font-semibold text-brand-primary">回流</span>
                  <span className="u-num">消耗 {perfSummaryDisplay(perf.spend)} 元</span>
                  <span className="u-num">CTR {perf.ctr}%</span>
                  <span className="u-num">转化 {perf.conversions}</span>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 三列卡片流：冲量 / 稳健 / 测试（W4.4 起按回流加权分归档排序） */
export function TierBoard({ points, perfRows = null, perfEnabled = true }: TierBoardProps): JSX.Element {
  const ranked = rankPointsWithPerf(points, perfRows, { enabled: perfEnabled });
  const byTier: Record<HookTier, RankedPoint[]> = { surge: [], steady: [], probe: [] };
  for (const entry of ranked) byTier[entry.tier].push(entry);
  // 同档内按最终梯队分降序，读起来从最强开始
  for (const tier of TIER_ORDER) {
    byTier[tier].sort((a, b) => b.tierScore - a.tierScore || b.ruleScore - a.ruleScore);
  }
  return (
    <div className="grid grid-cols-1 gap-snug md:grid-cols-3" data-testid="tier-board">
      {TIER_ORDER.map((tier) => (
        <TierColumn key={tier} tier={tier} entries={byTier[tier]} />
      ))}
    </div>
  );
}
