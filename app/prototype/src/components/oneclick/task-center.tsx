/**
 * 任务中心抽屉（PRD F10）：运行中任务 + 历史，可取消、可清空已完成。
 */
import { Inbox, Loader2, RotateCcw, X } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { useTaskStore, type TaskItem } from '../../stores/task.store';
import { progressStageText } from '../settings/plain-copy';
import { EmptyState } from '../ui/empty-state';

const STATUS_LABEL: Record<TaskItem['status'], string> = {
  running: '运行中', done: '已完成', failed: '失败', cancelled: '已取消',
};

const PHASE_LABEL: Record<string, string> = {
  queued: '排队中', start: '准备', probing: '探测素材', run: '处理中', ocr: '识别字幕', merge: '合并台词', plan: '排条', draft: '建稿', done: '完成', error: '出错',
};

export function TaskCenter({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const tasks = useTaskStore((s) => s.tasks);
  const cancel = useTaskStore((s) => s.cancel);
  const clearFinished = useTaskStore((s) => s.clearFinished);
  const remove = useTaskStore((s) => s.remove);

  if (!isOpen) return null;

  const stop = async (task: TaskItem) => {
    task.kind === 'analysis' ? await desktop?.analysisCancel?.() : await desktop?.pipelineCancel?.();
    cancel(task.id);
  };

  const retry = async (task: TaskItem) => {
    if (task.kind === 'analysis') {
      // 回到素材阶段，等 MaterialGrid 挂载后再触发，走完整分析闭环（刷新标签、写任务历史）
      useOneclickStore.getState().setStage(1);
      window.setTimeout(() => window.dispatchEvent(new Event('muxi:analyze')), 50);
      onClose();
      return;
    }
    // 产线重试必须有 spec：回到成片阶段，由用户确认后重新生成
    useOneclickStore.getState().setStage(3);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/30 u-overlay-in" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="任务中心"
        className="flex h-full w-[420px] flex-col gap-base border-l border-border-subtle bg-surface-raised p-base shadow-[var(--shadow-overlay)] u-drawer-in"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-snug">
          <h2 className="text-title-sm font-semibold text-text-primary">任务中心</h2>
          <button type="button" onClick={onClose} aria-label="关闭任务中心" className="rounded-sm p-micro text-text-muted hover:text-text-primary">
            <X className="h-4 w-4" />
          </button>
        </div>
        {tasks.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-5 w-5" />}
            title="还没有任务"
            description="素材分析或生成草稿时会在这里出现，进度、取消、重试都在这一处。"
          />
        ) : (
          <ul className="flex flex-1 flex-col gap-snug overflow-y-auto">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-col gap-tight rounded-md border border-border-subtle bg-surface-base p-snug">
                <div className="flex items-center justify-between gap-snug">
                  <span className="text-body-sm font-medium text-text-primary">{task.label}</span>
                  <span className={`text-micro ${task.status === 'failed' ? 'text-status-error' : 'text-text-muted'}`}>
                    {STATUS_LABEL[task.status]}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(task.percent)}>
                  <div className="h-full bg-brand-primary transition-all" style={{ width: `${task.percent}%` }} />
                </div>
                <div className="flex items-center justify-between gap-snug text-micro text-text-muted">
                  {/* W3.3 E2:「分析中 · 第 3/12 集」阶段文案,不再只有百分比 */}
                  <span className="u-num" data-testid="task-progress-text">
                    {progressStageText({
                      label: PHASE_LABEL[task.phase] || task.phase,
                      current: task.current,
                      total: task.total,
                      unit: task.kind === 'analysis' ? '集' : '批',
                    })}
                    {' · '}
                    {Math.round(task.percent)}%
                  </span>
                  {task.status === 'running' ? (
                    <button
                      type="button"
                      onClick={() => void stop(task)}
                      className="inline-flex items-center gap-micro rounded-sm border border-border-subtle px-snug py-micro text-caption text-text-secondary hover:border-status-error hover:text-status-error"
                    >
                      <Loader2 className="h-3 w-3" /> 取消
                    </button>
                  ) : task.status === 'failed' ? (
                    <button
                      type="button"
                      onClick={() => void retry(task)}
                      className="inline-flex items-center gap-micro rounded-sm border border-border-subtle px-snug py-micro text-caption text-text-secondary hover:border-border-strong hover:text-text-primary"
                    >
                      <RotateCcw className="h-3 w-3" /> {task.kind === 'analysis' ? '重试' : '去生成'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => remove(task.id)}
                      className="text-caption text-text-muted hover:text-text-secondary"
                    >
                      移除
                    </button>
                  )}
                </div>
                {task.message ? <p className="text-micro text-text-muted">{task.message}</p> : null}
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={clearFinished}
          className="self-start rounded-md border border-border-subtle px-snug py-tight text-caption text-text-secondary hover:border-border-strong hover:text-text-primary"
        >
          清空已完成
        </button>
      </aside>
    </div>
  );
}
