/**
 * PRD v4.3 §7.3:任务面板(展开态)。
 * 每行:阶段轨道(已过/当前/将来) + 权重合成总进度 + 当前单元(第几集·文件名·本集进度)
 * + 最近两条日志 + 取消/查看日志。
 * 数据只来自主进程落盘 Job(job.store);关掉面板不停任务,任务继续在后台跑。
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Loader2, X } from 'lucide-react';
import { useJobStore } from '../../stores/job.store';
import { sortJobRows, type JobRowView } from '../../utils/job-view';
import { Badge, Button, Overlay, cx } from '../lumen/ui';

const TICK_MS = 1_000;

const badgeVariant = (status: string): 'danger' | 'success' | 'neutral' | 'warning' | 'info' => {
  if (status === 'failed') return 'danger';
  if (status === 'done') return 'success';
  if (status === 'interrupted') return 'warning';
  if (status === 'running') return 'info';
  return 'neutral';
};

const timeOf = (at: number | undefined): string => {
  if (!at) return '';
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
};

function StageTrack({ row }: { row: JobRowView }) {
  if (row.stages.length === 0) return null;
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1" aria-label="阶段">
      {row.stages.map((stage, index) => {
        const bar = (
          <span className="flex items-center gap-1">
            <span className="h-1 w-6 overflow-hidden rounded-pill bg-paper-muted">
              <span
                className={cx(
                  'block h-full w-full origin-left',
                  stage.state === 'past' ? 'bg-seal-active' : stage.state === 'current' ? 'bg-seal' : 'bg-transparent',
                )}
                style={{ transform: `scaleX(${stage.percent / 100})` }}
              />
            </span>
            <span
              className={cx(
                'text-micro',
                stage.state === 'past' ? 'text-ink-muted' : stage.state === 'current' ? 'font-medium text-seal-dark' : 'text-ink-faint',
              )}
            >
              {stage.label}
            </span>
          </span>
        );
        return (
          <li key={stage.id} className="flex items-center gap-1" data-stage={stage.id} data-stage-state={stage.state}>
            {bar}
            {index < row.stages.length - 1 ? <span className="text-ink-faint" aria-hidden="true">›</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

function JobCard({ row, onCancel }: { row: JobRowView; onCancel: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const running = row.status === 'running' || row.status === 'queued';
  const showUnit = running && row.unit.text;
  return (
    <li className="flex flex-col gap-2 py-3" data-job-id={row.id} data-job-status={row.status}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 truncate text-body font-medium text-ink">{row.label}</span>
        <Badge variant={badgeVariant(row.status)}>{row.statusLabel}</Badge>
      </div>

      {running ? (
        <div
          className="h-1.5 w-full overflow-hidden rounded-pill bg-paper-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={row.percent}
          aria-label={`${row.label} 总进度`}
        >
          <div
            className="h-full origin-left bg-seal-active transition-transform duration-200 motion-reduce:transition-none"
            style={{ transform: `scaleX(${row.percent / 100})` }}
          />
        </div>
      ) : null}

      <StageTrack row={row} />

      {showUnit ? (
        <div className="flex flex-wrap items-center gap-2 text-micro text-ink-secondary">
          <span className="lumen-numeric">{row.unit.text}</span>
          <span className="h-1 w-16 overflow-hidden rounded-pill bg-paper-muted" aria-hidden="true">
            <span className="block h-full origin-left bg-seal" style={{ transform: `scaleX(${row.unit.percent / 100})` }} />
          </span>
          <span className="lumen-numeric text-ink-muted">
            {row.unit.percent}%
            {running && row.percent > 0 ? ` · 总 ${row.percent}%` : ''}
            {row.eta ? ` · ${row.eta}` : ''}
          </span>
        </div>
      ) : running ? (
        <div className="flex flex-wrap items-center gap-2 text-micro text-ink-muted">
          {/* 没有阶段就没有进度可言,这里只说「排队中」,不拿阶段名冒充位置 */}
          <span className="lumen-numeric">{row.stage ? (row.unit.text || '排队中') : '排队中'}</span>
          {row.stage && !row.unit.text ? <span className="lumen-numeric">{row.percent}%</span> : null}
          {row.unit.text ? <span className="lumen-numeric">{row.percent}%</span> : null}
          {row.eta ? <span>{row.eta}</span> : null}
        </div>
      ) : null}

      {row.message ? (
        <p className={cx('text-micro', row.status === 'failed' || row.status === 'interrupted' ? 'text-danger' : 'text-ink-muted')}>{row.message}</p>
      ) : null}

      {expanded ? (
        <div className="rounded-md border border-paper-muted bg-paper-soft p-2">
          {row.logs.length === 0 ? (
            <p className="text-micro text-ink-muted">还没有日志。任务跑起来后这里留最近两条。</p>
          ) : (
            <ul className="flex flex-col gap-1" aria-label="最近日志">
              {row.logs.map((line, index) => (
                <li key={`${line.at}-${index}`} className="flex items-baseline gap-2 text-micro text-ink-secondary">
                  <span className="lumen-numeric shrink-0 text-ink-muted">{timeOf(line.at)}</span>
                  <span className="min-w-0 break-all">{line.text}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-micro text-ink-faint">
            {row.startedAt ? `开始 ${timeOf(row.startedAt)}` : ''}
            {row.finishedAt ? ` · 结束 ${timeOf(row.finishedAt)}` : ''}
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" className="min-h-11" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
          <ChevronDown size={15} strokeWidth={1.75} className={cx(expanded && 'rotate-180')} aria-hidden="true" />
          {expanded ? '收起日志' : '查看日志'}
        </Button>
        {row.canCancel ? (
          <Button variant="ghost" className="min-h-11" onClick={() => onCancel(row.id)} aria-label={`取消 ${row.label}`}>
            <X size={15} strokeWidth={1.75} aria-hidden="true" />
            取消
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export function TaskPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const jobs = useJobStore((state) => state.jobs);
  const enabled = useJobStore((state) => state.enabled);
  const cancel = useJobStore((state) => state.cancel);
  const refresh = useJobStore((state) => state.refresh);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (jobs.length === 0) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [jobs.length]);

  // 打开面板时再对一次盘:别人(或上次会话)留下的 Job 也要看得到
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    void refresh();
  }, [open, refresh]);

  const rows = useMemo(() => sortJobRows(jobs, now), [jobs, now]);
  const running = rows.filter((row) => row.canCancel).length;

  return (
    <Overlay open={open} label="任务" onClose={onClose} className="max-w-2xl">
      <div className="flex flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="font-title text-title-sm text-ink">任务</h2>
            <p className="text-micro text-ink-muted">
              {rows.length > 0
                ? `${rows.length} 个任务 · 运行中 ${running}`
                : '进度只来自主进程事件,没收到时显示排队中。'}
            </p>
          </div>
        </header>

        {rows.length === 0 ? (
          <p className="rounded-md border border-paper-muted bg-paper-soft px-4 py-6 text-center text-caption text-ink-muted">
            {enabled ? '还没有任务。识别素材或出片后,这里会显示真实进度。' : '浏览器预览没有任务落盘;桌面端运行时会显示真实进度。'}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-paper-muted" aria-label="任务列表">
            {rows.map((row) => (
              <JobCard key={row.id} row={row} onCancel={(id) => void cancel(id)} />
            ))}
          </ul>
        )}

        {running > 0 ? (
          <p className="inline-flex items-center gap-2 text-micro text-ink-muted">
            <Loader2 size={14} strokeWidth={1.75} className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            运行中的任务会继续在后台跑,关掉这个面板不会打断它们。
          </p>
        ) : null}
      </div>
    </Overlay>
  );
}