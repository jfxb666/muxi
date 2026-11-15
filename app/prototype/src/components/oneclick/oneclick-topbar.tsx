/**
 * 工作台顶栏（PRD 4.3）：品牌 + 剧名 + 三阶段轨（带数量）+ 可出片条数 + 项目库/设置。
 * 旧版七页导航不再出现在主路径；切工程统一回项目库。
 */
import { Gauge, Settings } from 'lucide-react';
import { navigateTo } from '../../core/navigation';
import { useOneclickStore, type OneclickStage } from '../../stores/oneclick.store';
import { estimateBadgeTotal } from '../../utils/oneclick-estimate';
import { PipelineBanner } from './pipeline-banner';

const STAGE_STEPS: { stage: OneclickStage; label: string }[] = [
  { stage: 1, label: '素材' },
  { stage: 2, label: '打点' },
  { stage: 3, label: '成片' },
];

export function OneclickTopbar({
  onOpenSettings,
  onOpenTasks,
  runningTasks = 0,
}: {
  onOpenSettings: () => void;
  onOpenTasks?: () => void;
  runningTasks?: number;
}) {
  const stage = useOneclickStore((s) => s.stage);
  const setStage = useOneclickStore((s) => s.setStage);
  const projectName = useOneclickStore((s) => s.projectName);
  const estimate = useOneclickStore((s) => s.estimate);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const tags = useOneclickStore((s) => s.tags);
  const points = useOneclickStore((s) => s.points);

  // 阶段轨数量：素材=分集数 / 打点=标记点数 / 成片=可生成条数
  const countOf = (target: OneclickStage): number | null => {
    if (target === 1) return tags?.episodes?.length ?? null;
    if (target === 2) return points.length || null;
    return estimate ? Number(estimate.total) || null : null;
  };

  const stageUnlocked = (target: OneclickStage) => target === 1 || materialDir !== '';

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
          <span className="max-w-[28ch] truncate text-caption text-text-secondary" title={projectName}>
            {projectName || '未选择工程'}
          </span>
          {/* W1.2 产线状态带：四节点常驻，任意时刻可见全流程进度 */}
          <PipelineBanner />
        </div>

        <nav aria-label="工作台阶段" className="u-stage-rail min-w-0">
          {STAGE_STEPS.map(({ stage: target, label }, index) => {
            const active = target === stage;
            const unlocked = stageUnlocked(target);
            const count = countOf(target);
            return (
              <span key={target} className="flex min-w-0 items-center">
                {index > 0 ? (
                  <span aria-hidden="true" className="mx-1 text-text-muted/50">
                    ·
                  </span>
                ) : null}
                <button
                  type="button"
                  disabled={!unlocked}
                  onClick={() => setStage(target)}
                  aria-current={active ? 'step' : undefined}
                  className="u-stage-pill u-focus"
                >
                  <span
                    className={
                      'flex h-4 w-4 items-center justify-center rounded-full text-micro font-bold ' +
                      (active
                        ? 'bg-black/25 text-text-inverse'
                        : 'border border-border-subtle bg-surface-elevated text-text-muted')
                    }
                  >
                    {target}
                  </span>
                  {label}
                  {count !== null ? (
                    <span className="u-num text-micro opacity-70">{count}</span>
                  ) : null}
                </button>
              </span>
            );
          })}
        </nav>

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
