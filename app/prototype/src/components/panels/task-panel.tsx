/**
 * PRD v4.3 §7.3:任务面板(展开态)。
 * 每行:阶段轨道(已过/当前/将来) + 权重合成总进度 + 当前单元(第几集·文件名·本集进度)
 * + 最近两条日志 + 取消/查看日志。
 * 数据只来自主进程落盘 Job(job.store);关掉面板不停任务,任务继续在后台跑。
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, FileText, Loader2, X } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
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

interface LogTailState {
  loading: boolean;
  text: string;
  path: string;
  truncated: boolean;
  error: string;
}

/**
 * PRD P0:「log_path 可打开」。
 * 面板里直接读日志尾(不弹外部应用也能看失败现场),另有「用系统程序打开」给要看全文/搜索的场景。
 * 日志只来自主进程登记过的 Job,浏览器预览下如实返回不可用。
 */
function useJobLog(jobId: string, enabled: boolean) {
  const [tail, setTail] = useState<LogTailState>({ loading: true, text: '', path: '', truncated: false, error: '' });

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setTail((prev) => ({ ...prev, loading: true }));
    void desktop
      ?.jobLogTail(jobId, 200)
      .then((result) => {
        if (!alive) return;
        if (!result || !result.ok) {
          setTail({ loading: false, text: '', path: '', truncated: false, error: (result && result.error) || '读不到日志' });
          return;
        }
        setTail({ loading: false, text: String(result.text || ''), path: String(result.path || ''), truncated: Boolean(result.truncated), error: '' });
      })
      .catch((error) => {
        if (alive) setTail({ loading: false, text: '', path: '', truncated: false, error: String(error && error.message ? error.message : error) });
      });
    return () => {
      alive = false;
    };
  }, [jobId, enabled]);

  return tail;
}

function JobCard({ row, onCancel }: { row: JobRowView; onCancel: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const log = useJobLog(row.id, expanded);
  const openLog = () => {
    void desktop?.jobLogOpen(row.id);
  };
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
        <div className="flex flex-col gap-2 rounded-md border border-paper-muted bg-paper-soft p-2">
          {log.loading ? (
            <p className="text-micro text-ink-muted">正在读日志…</p>
          ) : log.error ? (
            <p className="text-micro text-danger">{log.error}</p>
          ) : log.text ? (
            <>
              {log.truncated ? <p className="text-micro text-ink-faint">日志太长,这里只显示结尾部分;全文点「用系统程序打开」。</p> : null}
              <pre
                className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-sm bg-paper p-2 text-micro text-ink-secondary"
                aria-label={row.label + ' 日志'}
              >
                {log.text}
              </pre>
            </>
          ) : (
            <p className="text-micro text-ink-muted">日志还是空的,任务跑起来后这里会实时显示。</p>
          )}
          {log.path ? (
            <p className="break-all text-micro text-ink-faint" title={log.path}>
              日志文件:{log.path}
            </p>
          ) : row.logPath ? (
            <p className="break-all text-micro text-ink-faint" title={row.logPath}>
              日志文件:{row.logPath}
            </p>
          ) : null}
          <p className="text-micro text-ink-faint">
            {row.startedAt ? `开始 ${timeOf(row.startedAt)}` : ''}
            {row.finishedAt ? ` · 结束 ${timeOf(row.finishedAt)}` : ''}
            {row.attempt && row.attempt > 1 ? ` · 第 ${row.attempt} 次尝试` : ''}
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" className="min-h-11" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
          <ChevronDown size={15} strokeWidth={1.75} className={cx(expanded && 'rotate-180')} aria-hidden="true" />
          {expanded ? '收起日志' : '查看日志'}
        </Button>
        <Button variant="ghost" className="min-h-11" onClick={openLog} aria-label={`用系统程序打开 ${row.label} 的日志`}>
          <FileText size={15} strokeWidth={1.75} aria-hidden="true" />
          打开日志文件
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
            {enabled
              // PRD P0 验收⑤:没有 Job 只显示「未登记」,绝不显示百分比
              ? '未登记。识别素材或出片后,这里会出现任务并显示真实进度。'
              : '未登记。这台机器的任务目录写不进去(或浏览器预览没有任务落盘),所以看不到进度。'}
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