/**
 * 工作台品牌条:幕析品牌 + 剧名 + 预估摘要占位 + 三段阶段轨 + 设置入口 + legacy 折叠入口。
 * 只由工作台页自带(desktop 壳的 DesktopTopbar 仍只挂开始页);预估摘要接
 * store.estimate 真实条数(estimateSummary),未预估显示「—」不造值;legacy 折叠默认收起,
 * 展开后可进入旧版六页供回滚排查。
 */
import { useEffect, useState } from 'react';
import { ArrowLeft, Settings } from 'lucide-react';
import { navigateTo } from '../../core/navigation';
import { useOneclickStore, type OneclickStage } from '../../stores/oneclick.store';
import { estimateBadgeTotal } from '../../utils/oneclick-estimate';

/** 旧版六页导航:与 desktop-topbar 的 NAV 对齐;只经折叠入口露出,不进主路径 */
const LEGACY_NAV: { id: string; label: string }[] = [
  { id: 'start', label: '开始' },
  { id: 'import', label: '导入' },
  { id: 'understand', label: '理解' },
  { id: 'cut', label: '剪辑' },
  { id: 'library', label: '片尾库' },
  { id: 'settings', label: '设置' },
];

const STAGE_STEPS: { stage: OneclickStage; label: string }[] = [
  { stage: 1, label: '导入与规则' },
  { stage: 2, label: '识别与打点' },
  { stage: 3, label: '成片预览与导出' },
];

export function OneclickTopbar({ onOpenSettings }: { onOpenSettings: () => void }) {
  const stage = useOneclickStore((s) => s.stage);
  const setStage = useOneclickStore((s) => s.setStage);
  const projectName = useOneclickStore((s) => s.projectName);
  const estimate = useOneclickStore((s) => s.estimate);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const [legacyOpen, setLegacyOpen] = useState(false);

  // legacy 折叠面板打开时按 Esc 收起
  useEffect(() => {
    if (!legacyOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLegacyOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [legacyOpen]);

  // 阶段 2/3 需先选定素材目录,防止空工程时跳段
  const stageUnlocked = (target: OneclickStage) => target === 1 || materialDir !== '';

  return (
    <header className="sticky top-0 z-30 w-full border-b border-border-subtle bg-surface-base/95 backdrop-blur select-none">
      <div className="layout-safe flex min-h-12 flex-wrap items-center justify-between gap-tight px-base py-micro">
        {/* 返回开始页 + 品牌 + 剧名 */}
        <div className="flex min-w-0 items-center gap-comfortable">
          <button
            type="button"
            onClick={() => navigateTo('start')}
            title="返回开始页"
            className="flex shrink-0 items-center gap-micro rounded-sm px-snug py-micro text-caption text-text-muted transition-colors u-focus hover:bg-surface-raised hover:text-text-primary"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            开始页
          </button>
          <span className="flex shrink-0 items-center gap-tight">
            <span
              aria-hidden="true"
              className="flex h-6 w-6 items-center justify-center rounded-sm bg-brand-primary text-caption font-bold text-text-inverse"
            >
              幕
            </span>
            <span className="text-body font-semibold tracking-tight text-text-primary">幕析</span>
          </span>
          <span
            className={
              projectName
                ? 'truncate text-caption text-text-secondary'
                : 'truncate text-caption text-text-muted'
            }
          >
            {projectName || '未选择工程'}
          </span>
        </div>

        {/* 三段阶段轨 */}
        <nav aria-label="工作台阶段" className="flex min-w-0 items-center gap-micro">
          {STAGE_STEPS.map(({ stage: target, label }) => {
            const active = target === stage;
            const unlocked = stageUnlocked(target);
            return (
              <button
                key={target}
                type="button"
                disabled={!unlocked}
                onClick={() => setStage(target)}
                aria-current={active ? 'step' : undefined}
                className={
                  'flex items-center gap-tight rounded-full border px-snug py-micro text-caption transition-colors u-focus ' +
                  (active
                    ? 'border-brand-primary/70 bg-brand-primary/15 font-medium text-brand-primary'
                    : unlocked
                      ? 'border-border-subtle text-text-secondary hover:bg-surface-raised hover:text-text-primary'
                      : 'border-border-subtle/60 text-text-muted opacity-50')
                }
              >
                <span
                  className={
                    'flex h-4 w-4 items-center justify-center rounded-full text-micro ' +
                    (active
                      ? 'bg-brand-primary text-text-inverse'
                      : 'border border-border-subtle bg-surface-elevated text-text-muted')
                  }
                >
                  {target}
                </span>
                {label}
              </button>
            );
          })}
        </nav>

        {/* 预估摘要占位 + 设置入口 + legacy 折叠入口 */}
        <div className="relative flex shrink-0 items-center gap-snug">
          {projectName ? (
            <span className="rounded-sm border border-border-subtle bg-surface-raised px-snug py-micro text-caption text-text-secondary">
              可生成 <b className="text-text-primary">{estimateBadgeTotal(estimate)}</b> 条
            </span>
          ) : null}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="设置"
            title="设置"
            className="flex items-center rounded-sm px-snug py-micro text-caption text-text-muted transition-colors u-focus hover:bg-surface-raised hover:text-text-secondary"
          >
            <Settings aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setLegacyOpen((v) => !v)}
            aria-expanded={legacyOpen}
            className="rounded-sm px-snug py-micro text-caption text-text-muted transition-colors u-focus hover:bg-surface-raised hover:text-text-secondary"
          >
            更多 {legacyOpen ? '▴' : '▾'}
          </button>
          {legacyOpen ? (
            <div className="absolute right-0 top-full z-40 mt-tight w-40 rounded-md border border-border-subtle bg-surface-elevated p-tight shadow-lg">
              <p className="px-micro pb-tight text-micro text-text-muted">旧版页面</p>
              {LEGACY_NAV.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setLegacyOpen(false);
                    navigateTo(item.id);
                  }}
                  className="block w-full rounded-sm px-snug py-micro text-left text-caption text-text-secondary transition-colors u-focus hover:bg-surface-raised hover:text-text-primary"
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
