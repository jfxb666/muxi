/**
 * F4 预估条:随调随变的组合预估展示。
 * W7.1 精简:一行结论(共 N 条 · 可用组合 X)+ <details> 折叠明细(S1/S2/配额/警告),
 * 不再默认铺 4-5 行;「共 N 条」只出现一次,明细里不重复总数。
 * 数据来自 store.estimate(ParamPanel 150ms 防抖回传),本组件纯展示不发起请求。
 */
import { ChevronDown, Loader2 } from 'lucide-react';
import { useOneclickStore } from '../../stores/oneclick.store';
import { estimateSummary } from '../../utils/oneclick-estimate';
import { HintLine } from '../settings/help';

export function EstimateBar() {
  const estimate = useOneclickStore((s) => s.estimate);
  const estimateBusy = useOneclickStore((s) => s.estimateBusy);
  const demoId = useOneclickStore((s) => s.demoId);

  if (demoId) {
    return <HintLine tone="muted">演示数据,不参与预估。</HintLine>;
  }
  if (!estimate) {
    return <HintLine tone="muted">调整下方参数后自动预估组合结果,预估不落盘。</HintLine>;
  }

  const summary = estimateSummary(estimate);

  return (
    <div className="flex flex-col gap-micro" data-testid="estimate-bar">
      <div className="flex items-center gap-snug">
        {estimateBusy ? (
          <Loader2 className="size-3 shrink-0 animate-spin text-text-muted" aria-label="预估中" />
        ) : null}
        {summary.total === 0 ? (
          <span className="text-caption font-semibold text-status-warning">暂无可组合</span>
        ) : (
          <span className="text-caption font-semibold text-status-success">
            共 {summary.total} 条
            {summary.headline ? <span className="ml-snug font-normal text-text-secondary">{summary.headline}</span> : null}
          </span>
        )}
      </div>
      {summary.details.length > 0 || summary.warnings.length > 0 ? (
        <details className="group rounded-sm border border-border-subtle bg-surface-base px-snug py-micro" data-testid="estimate-details">
          <summary className="flex cursor-pointer select-none items-center gap-micro text-micro text-text-muted u-t-hover hover:text-text-secondary [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180" />
            预估明细
          </summary>
          <ul className="mt-micro flex flex-col gap-micro">
            {summary.details.map((line, index) => (
              <li key={`d-${index}-${line}`} className="text-micro text-text-secondary leading-relaxed">
                {line}
              </li>
            ))}
            {summary.warnings.map((line, index) => (
              <li key={`w-${index}-${line}`} className="text-micro text-status-warning leading-relaxed">
                {line}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
