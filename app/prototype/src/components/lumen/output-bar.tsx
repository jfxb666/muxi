import { ArrowRight } from 'lucide-react';
import type { AcceptedSummary } from '../../utils/selection-state';
import { Badge, Button } from './ui';

export interface OutputBarProps {
  summary: AcceptedSummary;
  onDeliver: () => void;
  disabled?: boolean;
}

export function OutputBar({ summary, onDeliver, disabled = false }: OutputBarProps) {
  const statusText = summary.status === 'ready' ? '已达标' : '超出上限';
  const statusVariant = summary.status === 'ready'
    ? 'success'
    : summary.status === 'over-limit'
      ? 'danger'
      : 'warning';

  return (
    <footer className="lumen-output-bar flex shrink-0 items-center gap-6 border-t border-paper-border bg-paper px-4 shadow-sm">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-1 text-caption text-ink-secondary">
        <span>已选 <strong className="lumen-numeric text-body text-ink">{summary.count}</strong> 条</span>
        <span>总时长 <strong className="lumen-numeric text-ink">{summary.durationSec.toFixed(1)}</strong> 秒</span>
        <span>平均分 <strong className="lumen-numeric text-ink">{summary.averageScore === null ? '—' : summary.averageScore.toFixed(1)}</strong></span>
        <Badge variant={statusVariant}>
          {summary.status === 'need-more' ? (
            <>再选 <span className="lumen-numeric">{summary.remaining}</span> 条</>
          ) : statusText}
        </Badge>
      </div>
      <Button
        variant="primary"
        className="shrink-0 px-5"
        disabled={disabled || summary.status !== 'ready'}
        onClick={onDeliver}
      >
        去交付
        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
      </Button>
    </footer>
  );
}
