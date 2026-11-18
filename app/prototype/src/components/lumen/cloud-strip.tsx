import type { ReactNode } from 'react';
import { CircleAlert, Cloud, CloudOff, LoaderCircle, type LucideIcon } from 'lucide-react';
import { cx } from './ui';

export type CloudStatus = 'idle' | 'connecting' | 'ready' | 'error';

export interface CloudStripProps {
  status: CloudStatus;
  label: string;
  detail?: string;
  progress?: { percent?: number; current?: number; total?: number } | null;
  action?: ReactNode;
}

const statusPresentation: Record<CloudStatus, { icon: LucideIcon; className: string }> = {
  idle: { icon: CloudOff, className: 'text-ink-muted' },
  connecting: { icon: LoaderCircle, className: 'text-info' },
  ready: { icon: Cloud, className: 'text-success' },
  error: { icon: CircleAlert, className: 'text-danger' },
};

export function CloudStrip({ status, label, detail, progress, action }: CloudStripProps) {
  const { icon: Icon, className } = statusPresentation[status];
  return (
    <div className="lumen-cloud-strip flex shrink-0 items-center gap-2 border-b border-paper-muted bg-paper-soft px-4 text-caption">
      <Icon className={cx('shrink-0', className)} size={16} strokeWidth={1.75} aria-hidden="true" />
      <span className={cx('font-medium', className)} role="status" aria-live="polite">{label}</span>
      {progress ? (
        <span className="flex min-w-32 items-center gap-2" role="progressbar" aria-label="扫描进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(100, progress.percent ?? 0))}>
          <span className="h-1.5 w-24 overflow-hidden rounded-pill bg-paper-deep">
            <span className="block h-full w-full origin-left bg-seal-active transition-transform motion-reduce:transition-none" style={{ transform: `scaleX(${Math.max(0, Math.min(100, progress.percent ?? 0)) / 100})` }} />
          </span>
          <span className="lumen-numeric text-ink-muted">{Math.round(progress.percent ?? 0)}%</span>
        </span>
      ) : null}
      {detail ? <span className="min-w-0 flex-1 truncate text-ink-muted">{detail}</span> : null}
      {action ? <div className="ml-auto flex items-center">{action}</div> : null}
    </div>
  );
}
