/**
 * 任务中心抽屉（PRD F10 / W3.5 增强）：队列可视化 + 子任务树 + 一键重试 + 全部取消。
 * - 队列四态：运行中 / 排队中(phase=queued) / 失败 / 已取消，徽章语义色；
 * - 子任务树：同一 label(一部剧)聚合一行，展开看每个子任务的阶段/进度；
 *   批量导入 3 部剧 = 3 行，一屏可判读各自跑到哪一步；
 * - 一键重试：失败行按钮（分析→回 stage1 触发 muxi:analyze；产线→回 stage3 重生成）；
 * - 全部取消：cancelTargets(rows) 的每个运行中子任务逐个走主进程取消 + store 结算。
 * 数据仍来自 desktop:progress 事件归一的 task.store，不伪造进度。
 */
import { useState } from 'react';
import type { JSX } from 'react';
import { ChevronDown, ChevronRight, Inbox, Loader2, RotateCcw, X } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { useTaskStore, type TaskItem } from '../../stores/task.store';
import { cancelTargets, deriveTaskRows, type TaskRowInput } from '../../utils/task-view';
import { progressStageText } from '../settings/plain-copy';
import { EmptyState } from '../ui/empty-state';

const PHASE_LABEL: Record<string, string> = {
  queued: '排队中', start: '准备', probing: '探测素材', run: '处理中', ocr: '识别字幕', merge: '合并台词', plan: '排条', draft: '建稿', done: '完成', error: '出错',
};

/** 子任务行：徽章 + 阶段进度文案 + 进度条 */
function TaskChild({ task }: { task: TaskRowInput }): JSX.Element {
  const queued = task.status === 'running' && (!task.phase || task.phase === 'queued');
  const statusLabel = queued ? '排队中' : task.status === 'running' ? '运行中' : task.status === 'failed' ? '失败' : task.status === 'cancelled' ? '已取消' : '已完成';
  const statusClass = queued || task.status === 'running'
    ? 'border-brand-primary/30 bg-brand-primary/10 text-brand-primary'
    : task.status === 'done'
      ? 'border-status-success/30 bg-status-success/10 text-status-success'
      : task.status === 'failed'
        ? 'border-status-error/30 bg-status-error/10 text-status-error'
        : 'border-border-subtle bg-surface-base text-text-muted';
  return (
    <div className="flex flex-col gap-tight rounded-sm bg-surface-base/60 px-snug py-tight" data-testid={`task-child-${task.id}`}>
      <div className="flex items-center justify-between gap-snug">
        <span className="min-w-0 truncate text-caption text-text-secondary">
          {PHASE_LABEL[task.phase] || task.phase || '—'}
          {task.status === 'failed' && task.message ? <span className="text-status-error"> · {task.message}</span> : null}
        </span>
        <span className={`shrink-0 rounded-sm border px-micro py-[1px] text-micro font-medium ${statusClass}`}>
          {statusLabel}
        </span>
      </div>
      {task.status === 'running' && !queued ? (
        <>
          <div className="h-1 w-full overflow-hidden rounded-full bg-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(task.percent)}>
            <div className="h-full bg-brand-primary transition-all" style={{ width: `${task.percent}%` }} />
          </div>
          <span className="u-num text-micro text-text-muted" data-testid="task-progress-text">
            {progressStageText({
              label: PHASE_LABEL[task.phase] || task.phase,
              current: task.current,
              total: task.total,
              unit: task.kind === 'analysis' ? '集' : '批',
            })}
            {' · '}
            {Math.round(task.percent)}%
          </span>
        </>
      ) : null}
    </div>
  );
}

export function TaskCenter({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }): JSX.Element | null {
  const tasks = useTaskStore((s) => s.tasks);
  const cancel = useTaskStore((s) => s.cancel);
  const clearFinished = useTaskStore((s) => s.clearFinished);
  const remove = useTaskStore((s) => s.remove);
  // 子任务树展开状态：默认收起，点行头展开（记录展开的 label 集合）
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  if (!isOpen) return null;

  const rows = deriveTaskRows(tasks);
  const runningCount = rows.filter((row) => row.canCancel).length;

  const toggleExpand = (label: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  };

  /** analysis 类任务可能是字幕/OCR 预处理或 AI 识别,两个取消都发,主进程各自兜底(没在跑返回 false) */
  const cancelAnalysisKind = async () => {
    await desktop?.analysisCancel?.();
    await desktop?.aiAnalyzeCancel?.();
  };

  /** 取消单个子任务：主进程按 kind 取消(运行中 abort / 排队中直接结算)，store 落 cancelled */
  const stopTask = async (task: TaskItem) => {
    if (task.kind === 'analysis') await cancelAnalysisKind();
    else await desktop?.pipelineCancel?.();
    cancel(task.id);
  };

  /** 全部取消：可取消行的全部运行中子任务逐个结算(主进程按 kind 批量 abort) */
  const cancelAll = async () => {
    const ids = cancelTargets(rows);
    const kinds = new Set(
      tasks.filter((task) => ids.includes(task.id)).map((task) => task.kind),
    );
    for (const kind of kinds) {
      if (kind === 'analysis') await cancelAnalysisKind();
      else await desktop?.pipelineCancel?.();
    }
    ids.forEach((id) => cancel(id));
  };

  /** 一键重试：与旧版单任务重试同一语义(分析回 stage1 触发闭环；产线回 stage3 重生成) */
  const retryRow = async (kind: TaskRowInput['kind']) => {
    if (kind === 'analysis') {
      useOneclickStore.getState().setStage(1);
      window.setTimeout(() => window.dispatchEvent(new Event('muxi:analyze')), 50);
    } else {
      useOneclickStore.getState().setStage(3);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/30 u-overlay-in" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="任务中心"
        className="flex h-full w-[460px] flex-col gap-base border-l border-border-subtle bg-surface-raised p-base shadow-[var(--shadow-overlay)] u-drawer-in"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-snug">
          <h2 className="text-title-sm font-semibold text-text-primary">任务中心</h2>
          <button type="button" onClick={onClose} aria-label="关闭任务中心" className="rounded-sm p-micro text-text-muted hover:text-text-primary">
            <X className="h-4 w-4" />
          </button>
        </div>
        {rows.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-5 w-5" />}
            title="还没有任务"
            description="素材分析或生成草稿时会在这里出现，进度、取消、重试都在这一处。"
          />
        ) : (
          <>
            {/* W3.5 队列头：一屏可判读——N 个任务在队列，M 个可取消 */}
            <div data-testid="task-queue-summary" className="flex items-center justify-between gap-snug rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-caption text-text-secondary">
              <span className="u-num">{rows.length} 个任务 · 运行中 {runningCount}</span>
              <button
                type="button"
                data-testid="task-cancel-all"
                onClick={() => void cancelAll()}
                disabled={runningCount === 0}
                className="rounded-sm border border-border-subtle px-snug py-micro text-caption text-text-secondary hover:border-status-error hover:text-status-error disabled:cursor-not-allowed disabled:opacity-50"
              >
                全部取消
              </button>
            </div>
            <ul className="flex flex-1 flex-col gap-snug overflow-y-auto">
              {rows.map((row) => {
                const isExpanded = expanded.has(row.label);
                const failedChild = row.children.find((task) => task.status === 'failed');
                return (
                  <li key={row.id} className="flex flex-col gap-tight rounded-md border border-border-subtle bg-surface-base p-snug" data-testid={`task-row-${row.label}`}>
                    <div className="flex items-center justify-between gap-snug">
                      <button
                        type="button"
                        onClick={() => toggleExpand(row.label)}
                        className="flex min-w-0 flex-1 items-center gap-micro text-left u-focus"
                        aria-expanded={isExpanded}
                        title={isExpanded ? '收起子任务' : `展开 ${row.childCount} 个子任务`}
                      >
                        {row.childCount > 1 ? (
                          isExpanded ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-muted" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                        ) : <span className="w-3.5 shrink-0" />}
                        <span className="min-w-0 truncate text-body-sm font-medium text-text-primary">{row.label}</span>
                        {row.childCount > 1 ? (
                          <span className="u-num shrink-0 rounded-sm bg-surface-raised px-micro py-[1px] text-micro text-text-muted">{row.childCount} 个子任务</span>
                        ) : null}
                      </button>
                      <span className={`shrink-0 rounded-sm border px-micro py-[1px] text-micro font-medium ${row.statusClass}`} data-testid={`task-status-${row.label}`}>
                        {row.statusLabel}
                      </span>
                    </div>
                    {row.childCount > 1 && isExpanded ? (
                      <div className="flex flex-col gap-tight">
                        {row.children.map((task) => (
                          <TaskChild key={task.id} task={task} />
                        ))}
                      </div>
                    ) : (
                      <>
                        {row.status === 'running' && row.head.phase !== 'queued' ? (
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(row.percent)}>
                            <div className="h-full bg-brand-primary transition-all" style={{ width: `${row.percent}%` }} />
                          </div>
                        ) : null}
                        <div className="flex items-center justify-between gap-snug text-micro text-text-muted">
                          <span className="u-num" data-testid="task-progress-text">
                            {progressStageText({
                              label: PHASE_LABEL[row.phase] || row.phase,
                              current: row.current,
                              total: row.total,
                              unit: row.kind === 'analysis' ? '集' : '批',
                            })}
                            {row.status === 'running' && row.head.phase !== 'queued' ? ` · ${Math.round(row.percent)}%` : ''}
                          </span>
                        </div>
                      </>
                    )}
                    {row.message && row.status !== 'running' ? <p className="text-micro text-text-muted">{row.message}</p> : null}
                    <div className="flex items-center justify-end gap-snug">
                      {row.canRetry ? (
                        <button
                          type="button"
                          data-testid={`task-retry-${row.label}`}
                          onClick={() => void retryRow(row.kind)}
                          className="inline-flex items-center gap-micro rounded-sm border border-border-subtle px-snug py-micro text-caption text-text-secondary hover:border-border-strong hover:text-text-primary"
                        >
                          <RotateCcw className="h-3 w-3" /> {row.kind === 'analysis' ? '一键重试' : '去生成'}
                          {failedChild?.message ? <span className="sr-only">（{failedChild.message}）</span> : null}
                        </button>
                      ) : null}
                      {row.canCancel ? (
                        <button
                          type="button"
                          data-testid={`task-cancel-${row.label}`}
                          onClick={() => {
                            const targets = row.children.filter((task) => task.status === 'running');
                            void (async () => {
                              const kinds = new Set(targets.map((task) => task.kind));
                              for (const kind of kinds) {
                                if (kind === 'analysis') await cancelAnalysisKind();
                                else await desktop?.pipelineCancel?.();
                              }
                              targets.forEach((task) => cancel(task.id));
                            })();
                          }}
                          className="inline-flex items-center gap-micro rounded-sm border border-border-subtle px-snug py-micro text-caption text-text-secondary hover:border-status-error hover:text-status-error"
                        >
                          <Loader2 className="h-3 w-3" /> 取消
                        </button>
                      ) : null}
                      {row.children.every((task) => task.status !== 'running') ? (
                        <button
                          type="button"
                          data-testid={`task-remove-${row.label}`}
                          onClick={() => row.children.forEach((task) => remove(task.id))}
                          className="text-caption text-text-muted hover:text-text-secondary"
                        >
                          移除
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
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
