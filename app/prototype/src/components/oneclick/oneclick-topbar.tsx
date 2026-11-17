/**
 * 工作台顶栏（PRD 4.3 / W7 改版）：品牌 + 剧名 + 可生成条数 + 项目库/设置。
 * W7 驾驶舱改版后，阶段导航与全流程状态统一由 CockpitFlow 呈现（顶栏里旧的
 * 三阶段轨与 PipelineBanner 胶囊不再重复渲染，避免同一信息两处入口）。
 */
import { useEffect, useState } from 'react';
import { Gauge, Settings } from 'lucide-react';
import { navigateTo } from '../../core/navigation';
import { desktop, type DesktopEnvCheckReport } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { estimateBadgeTotal } from '../../utils/oneclick-estimate';
import { runtimeSummaryText } from '../../utils/runtime-summary';

export function OneclickTopbar({
  onOpenSettings,
  onOpenTasks,
  runningTasks = 0,
}: {
  onOpenSettings: () => void;
  onOpenTasks?: () => void;
  runningTasks?: number;
}) {
  const projectName = useOneclickStore((s) => s.projectName);
  const estimate = useOneclickStore((s) => s.estimate);
  const analyzeProgress = useOneclickStore((s) => s.analyzeProgress);
  // 运行环境摘要（A-1）：复用与首页一致的 envCheck 模式，只读 summary
  const [env, setEnv] = useState<DesktopEnvCheckReport | null>(null);
  useEffect(() => {
    let alive = true;
    const apply = (report: DesktopEnvCheckReport) => {
      if (alive) setEnv(report);
    };
    if (!desktop?.envCheck) return () => { alive = false; };
    desktop.envCheck().then(apply).catch(() => {});
    const unsubscribe = desktop.onEnvStatus?.(apply);
    return () => { alive = false; unsubscribe?.(); };
  }, []);

  const runtimeNote = runtimeSummaryText({
    env: env ? { worst: env.summary.worst, warn: env.summary.warn, fail: env.summary.fail } : null,
    analyze: analyzeProgress ? { current: analyzeProgress.current, total: analyzeProgress.total } : null,
  });

  return (
    <header className="sticky top-0 z-30 w-full border-b border-border-subtle bg-surface-base/95 backdrop-blur select-none">
      <div className="layout-safe flex min-h-12 flex-wrap items-center justify-between gap-tight px-base py-micro">
        <div className="flex min-w-0 items-center gap-comfortable">
          <button
            type="button"
            onClick={() => navigateTo('start')}
            title="返回项目库"
            className="flex shrink-0 items-center gap-tight rounded-sm px-snug py-micro text-caption text-text-muted u-t-hover u-focus hover:bg-surface-raised hover:text-text-primary"
          >
            <span
              aria-hidden="true"
              className="u-logo-gem flex h-6 w-6 items-center justify-center rounded-md text-caption font-bold text-text-inverse"
            >
              幕
            </span>
            项目库
          </button>
          <span className="flex min-w-0 flex-col gap-[1px]">
            <span className="max-w-[28ch] truncate text-caption text-text-secondary" title={projectName}>
              {projectName || '未选择工程'}
            </span>
            <span className="max-w-[40ch] truncate text-micro text-text-muted" data-testid="runtime-summary">
              {runtimeNote}
            </span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-snug">
          {projectName ? (
            <span className="rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-caption text-text-secondary">
              可生成 <b className="u-num text-text-primary">{estimateBadgeTotal(estimate)}</b> 条
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => navigateTo('dashboard')}
            data-testid="topbar-dashboard"
            title="数据驾驶舱：钩子梯队与评分分布"
            className="flex items-center gap-micro rounded-sm px-snug py-micro text-caption text-text-muted u-t-hover u-focus hover:bg-surface-raised hover:text-text-secondary"
          >
            <Gauge aria-hidden="true" className="h-4 w-4" />
            驾驶舱
          </button>
          <button
            type="button"
            onClick={onOpenTasks}
            disabled={!onOpenTasks}
            title="任务中心"
            className="relative flex items-center gap-micro rounded-sm px-snug py-micro text-caption text-text-muted u-t-hover u-focus hover:bg-surface-raised hover:text-text-secondary disabled:opacity-40"
          >
            任务
            {runningTasks > 0 ? (
              <span className="u-num rounded-full bg-brand-primary px-micro text-micro font-semibold text-text-inverse">{runningTasks}</span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="设置"
            title="设置"
            className="flex items-center rounded-sm px-snug py-micro text-caption text-text-muted u-t-hover u-focus hover:bg-surface-raised hover:text-text-secondary"
          >
            <Settings aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
