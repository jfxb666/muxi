/**
 * 任务面板(v3.1 Task 11):顶栏"任务"打开的真实任务队列。
 * 数据来自 desktop:progress 归一的 task.store;取消/重试都调真实接口,不伪造进度。
 */
import { useMemo, type JSX } from 'react';
import { Loader2, RotateCcw, X } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useTaskStore } from '../../stores/task.store';
import { cancelTargets, deriveTaskRows } from '../../utils/task-view';
import { Badge, Button, Overlay, cx } from '../lumen/ui';

const PHASE_LABEL: Record<string, string> = {
  queued: '排队中',
  start: '准备',
  probing: '探测素材',
  run: '处理中',
  ocr: '识别字幕',
  merge: '合并台词',
  plan: '排条',
  draft: '建稿',
  done: '完成',
  error: '出错',
};

export function TaskPanel({ open, onClose }: { open: boolean; onClose: () => void }): JSX.Element | null {
  const tasks = useTaskStore((state) => state.tasks);
  const cancel = useTaskStore((state) => state.cancel);
  const rows = useMemo(() => deriveTaskRows(tasks), [tasks]);
  const running = cancelTargets(rows);

  const cancelAll = async () => {
    const kinds = new Set(rows.filter((row) => row.canCancel).flatMap((row) => row.children.filter((child) => child.status === 'running').map((child) => child.kind)));
    for (const kind of kinds) {
      if (kind === 'analysis') await desktop?.analysisCancel?.().catch(() => undefined);
      else await desktop?.pipelineCancel?.().catch(() => undefined);
    }
    for (const id of running) cancel(id);
  };

  return (
    <Overlay open={open} label="任务" onClose={onClose} className="max-w-2xl">
      <div className="flex flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="font-title text-title-sm text-ink">任务</h2>
            <p className="text-micro text-ink-muted">
              {rows.length > 0 ? `${rows.length} 个任务 · 运行中 ${running.length}` : '还没有任务'} — 进度来自主进程事件,没收到就显示排队中。
            </p>
          </div>
          <Button variant="secondary" onClick={() => void cancelAll()} disabled={running.length === 0} aria-label="全部取消">
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
            全部取消
          </Button>
        </header>

        {rows.length === 0 ? (
          <p className="rounded-md border border-paper-muted bg-paper-soft px-4 py-6 text-center text-caption text-ink-muted">
            还没有任务。识别素材或出片后,这里会显示真实进度。
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-paper-muted" aria-label="任务列表">
            {rows.map((row) => {
              const isRunning = row.status === 'running';
              const phase = PHASE_LABEL[row.phase] ?? row.phase;
              return (
                <li key={row.id} className="flex flex-col gap-2 py-3" data-task-id={row.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-body font-medium text-ink">{row.label}</span>
                    <Badge variant={row.status === 'failed' ? 'danger' : row.status === 'done' ? 'success' : row.status === 'cancelled' ? 'neutral' : 'info'}>
                      {isRunning && row.phase === 'queued' ? '排队中' : row.statusLabel}
                    </Badge>
                  </div>
                  {isRunning && row.phase !== 'queued' ? (
                    <div
                      className="h-1 w-full overflow-hidden rounded-pill bg-paper-muted"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(row.percent)}
                      aria-label={`${row.label} 进度`}
                    >
                      <div className="h-full origin-left bg-seal-active" style={{ transform: `scaleX(${Math.min(100, Math.max(0, row.percent)) / 100})` }} />
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-ink-muted">
                    <span className={cx('lumen-numeric')}>
                      {phase}
                      {row.total > 0 ? ` · ${row.current}/${row.total}` : ''}
                      {isRunning && row.phase !== 'queued' ? ` · ${Math.round(row.percent)}%` : ''}
                    </span>
                    {row.message && !isRunning ? <span className="text-danger">{row.message}</span> : null}
                    {row.canCancel ? (
                      <Button
                        variant="ghost"
                        className="min-h-11"
                        aria-label={`取消 ${row.label}`}
                        onClick={() => {
                          const targets = row.children.filter((child) => child.status === 'running');
                          void (async () => {
                            const kinds = new Set(targets.map((child) => child.kind));
                            for (const kind of kinds) {
                              if (kind === 'analysis') await desktop?.analysisCancel?.().catch(() => undefined);
                              else await desktop?.pipelineCancel?.().catch(() => undefined);
                            }
                            targets.forEach((child) => cancel(child.id));
                          })();
                        }}
                      >
                        <X size={15} strokeWidth={1.75} aria-hidden="true" />
                        取消
                      </Button>
                    ) : row.status === 'failed' ? (
                      <span className="inline-flex items-center gap-1 text-ink-muted">
                        <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
                        在对应页面重新发起
                      </span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {running.length > 0 ? (
          <p className="inline-flex items-center gap-2 text-micro text-ink-muted">
            <Loader2 size={14} strokeWidth={1.75} className="lumen-spin" aria-hidden="true" />
            运行中的任务会继续在后台跑,不会切走你正在看的页面。
          </p>
        ) : null}
      </div>
    </Overlay>
  );
}