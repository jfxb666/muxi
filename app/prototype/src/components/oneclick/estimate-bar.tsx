/**
 * F4 预估条:随调随变的组合预估展示(共 N 条 / S1 分解 / S2 / 配额)。
 * 数据来自 store.estimate(ParamPanel 150ms 防抖回传),本组件纯展示不发起请求。
 */
import { Loader2 } from 'lucide-react';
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
  const tone = summary.total === 0 ? 'warn' : 'muted';

  return (
    <div className="flex flex-col gap-tight" data-testid="estimate-bar">
      <div className="flex items-center gap-snug">
        {estimateBusy ? (
          <Loader2 className="size-3 animate-spin text-text-muted" aria-label="预估中" />
        ) : null}
        {summary.total === 0 ? (
          <span className="text-caption text-status-warning">暂无可组合</span>
        ) : (
          <span className="text-caption font-semibold text-status-success">
            共 {summary.total} 条
          </span>
        )}
      </div>
      <ul className="flex flex-col gap-micro">
        {summary.lines.map((line, index) => (
          <li key={`${index}-${line}`} className="text-micro text-text-secondary leading-relaxed">
            {line}
          </li>
        ))}
      </ul>
      {tone === 'warn' ? null : null}
    </div>
  );
}
