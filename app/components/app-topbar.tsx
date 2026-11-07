import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

export interface AppTopbarProps {
  /** 页面标题，如「开始」「设置」「片尾素材库」 */
  title: string;
  /** 标题右侧灰色小字说明 */
  subtitle?: string;
  /** 传入时才显示返回按钮 */
  onBack?: () => void;
  /** 返回按钮文案，默认「返回开始页」 */
  backLabel?: string;
  /** 右侧插槽 */
  right?: ReactNode;
}

/**
 * 桌面端共用顶栏（开始 / 设置 / 片尾素材库）。
 * 与主流程顶栏 WorkflowHeader 保持同一高度、边框与配色语言。
 * 依赖数据全部通过 props 传入，不持有 app 级状态、不依赖路由上下文。
 */
export function AppTopbar({
  title,
  subtitle,
  onBack,
  backLabel = '返回开始页',
  right,
}: AppTopbarProps) {
  return (
    <header className="w-full bg-surface-base border-b border-border-subtle px-base py-tight select-none">
      <div className="layout-safe flex items-center justify-between gap-base">
        {/* Left: optional back button + brand + current page title */}
        <div className="flex items-center gap-tight min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-micro px-snug py-micro rounded-md text-caption text-text-secondary border border-border-subtle bg-surface-raised hover:text-brand-primary hover:border-brand-primary transition-colors active:scale-[0.98] shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel}</span>
            </button>
          )}

          <div className="w-6 h-6 rounded-md bg-brand-primary flex items-center justify-center text-text-inverse font-bold text-caption shadow-sm shrink-0">
            短
          </div>
          <span className="font-semibold text-body text-text-primary tracking-tight shrink-0">
            短剧切片工具
          </span>
          <span className="text-caption text-text-muted px-micro py-micro bg-surface-raised rounded border border-border-subtle font-mono shrink-0">
            桌面版 v1.4.0
          </span>

          <span className="w-px h-4 bg-border-subtle mx-micro shrink-0" aria-hidden="true" />

          <span className="font-semibold text-body text-text-primary shrink-0">{title}</span>
          {subtitle && (
            <span className="text-caption text-text-muted truncate">{subtitle}</span>
          )}
        </div>

        {/* Right slot */}
        {right && (
          <div className="flex items-center gap-snug shrink-0">{right}</div>
        )}
      </div>
    </header>
  );
}
