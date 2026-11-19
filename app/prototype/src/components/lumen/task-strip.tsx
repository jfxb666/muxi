/**
 * PRD v4.3 §7.3:常驻任务条(收起态的唯一入口)。
 * 只答三件事:谁在跑 / 跑到哪 / 还要多久;点一下展开完整任务面板。
 * - 没有运行中任务就不渲染(不占位置,也不假装"空闲");
 * - 事件没到 → 文案是「排队中」,进度条 0%,不猜阶段也不猜百分比;
 * - 进度条 role=progressbar 且 aria-valuenow 与视觉宽度同源;
 * - prefers-reduced-motion 下不做过渡(CSS 侧 motion-reduce)。
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronUp, CircleAlert, Loader2, X } from 'lucide-react';
import { useJobStore } from '../../stores/job.store';
import { activeJobCount, pickStripJob, toJobRow } from '../../utils/job-view';
import { cx } from './ui';

/** 终态在条上停留多久(让用户看到「已完成/失败」,不必自己去查面板) */
const SETTLE_WINDOW_MS = 12_000;
/** 耗时估算每秒刷新一次,进度本身事件驱动 */
const TICK_MS = 1_000;

export interface TaskStripProps {
  onOpen: () => void;
  className?: string;
}

export function TaskStrip({ onOpen, className }: TaskStripProps) {
  const jobs = useJobStore((state) => state.jobs);
  const refreshedAt = useJobStore((state) => state.refreshedAt);
  const cancel = useJobStore((state) => state.cancel);
  const [now, setNow] = useState(() => Date.now());

  const active = activeJobCount(jobs);
  useEffect(() => {
    // 只在有条可看时才走秒表,空闲时不占定时器
    if (jobs.length === 0) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [jobs.length, refreshedAt]);

  const job = useMemo(() => pickStripJob(jobs, now, SETTLE_WINDOW_MS), [jobs, now]);
  const row = useMemo(() => (job ? toJobRow(job, now) : null), [job, now]);
  if (!job || !row) return null;

  const running = job.status === 'running' || job.status === 'queued';
  const failed = job.status === 'failed' || job.status === 'interrupted';
  const percent = row.percent;
  const Icon = running ? Loader2 : CircleAlert;

  return (
    <div
      className={cx(
        'lumen-task-strip flex min-h-11 shrink-0 items-center gap-2 border-b border-paper-muted bg-paper-soft px-4 text-caption',
        className,
      )}
    >
      <Icon
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        className={cx('shrink-0', running ? 'animate-spin text-info' : failed ? 'text-danger' : 'text-success')}
      />
      <span
        className={cx('min-w-0 flex-1 truncate', failed ? 'text-danger' : 'text-ink-secondary')}
        role="status"
        aria-live="polite"
        title={row.message || row.summary}
      >
        {row.summary}
        {active > 1 ? <span className="text-ink-muted">{` · 另有 ${active - 1} 个`}</span> : null}
      </span>

      {running && job.stage ? (
        <span
          className="flex shrink-0 items-center gap-2"
          role="progressbar"
          aria-label={`${row.label} 进度`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span className="h-1.5 w-24 overflow-hidden rounded-pill bg-paper-deep">
            <span
              className="block h-full w-full origin-left bg-seal-active transition-transform duration-200 motion-reduce:transition-none"
              style={{ transform: `scaleX(${percent / 100})` }}
            />
          </span>
          <span className="lumen-numeric w-9 text-right text-ink-muted">{percent}%</span>
        </span>
      ) : null}

      <button
        type="button"
        className="lumen-control inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1 rounded-md px-2 text-caption text-ink-secondary hover:bg-paper-deep hover:text-ink"
        onClick={onOpen}
      >
        <ChevronUp size={15} strokeWidth={1.75} aria-hidden="true" />
        任务详情
      </button>
      {row.canCancel ? (
        <button
          type="button"
          className="lumen-control inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1 rounded-md px-2 text-caption text-ink-secondary hover:bg-paper-deep hover:text-danger"
          aria-label={`取消 ${row.label}`}
          onClick={() => void cancel(job.id)}
        >
          <X size={15} strokeWidth={1.75} aria-hidden="true" />
          取消
        </button>
      ) : null}
    </div>
  );
}