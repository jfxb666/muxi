/**
 * EmptyState —— 全站统一空态（W1.5）。
 * 图标 + 一句话 + 主操作按钮 + 可选折叠说明；紧凑不占大卡（空态首屏 ≤ 1/3 视口）。
 * 复用 .ui-empty 灰卡语言（虚线描边 + 居中列排），不新增配色。
 */
import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export interface EmptyStateProps {
  /** 可选图标（lucide 节点，由调用方给尺寸） */
  icon?: ReactNode;
  /** 一句话标题（如「还没有可勾选的成片组合」） */
  title: string;
  /** 可选说明（数据从哪来 / 为什么是空的 / 怎么办） */
  description?: string;
  /** 可选主操作（通常是 ui-btn 节点） */
  action?: ReactNode;
  /** 可选次要操作（如「打开示例工程」的文本按钮） */
  secondaryAction?: ReactNode;
  /** 可折叠的补充说明；给出即渲染「查看说明」开关，展开后显示 */
  collapsible?: ReactNode;
  /** 默认是否展开折叠说明（默认收起） */
  defaultOpen?: boolean;
  /** 紧凑模式：更小的内边距，用于卡片内嵌空态 */
  compact?: boolean;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  collapsible,
  defaultOpen = false,
  compact = false,
}: EmptyStateProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={compact ? 'ui-empty !py-snug' : 'ui-empty'} data-testid="empty-state">
      {icon ? (
        <span className="text-text-muted" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="text-body font-semibold text-text-secondary">{title}</span>
      {description ? (
        <span className="text-caption text-text-muted leading-relaxed max-w-[52ch]">{description}</span>
      ) : null}
      {action || secondaryAction ? (
        <div className="mt-micro flex flex-wrap items-center justify-center gap-snug">
          {action}
          {secondaryAction}
        </div>
      ) : null}
      {collapsible ? (
        <div className="mt-micro flex w-full flex-col items-center gap-micro">
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            className="inline-flex items-center gap-micro rounded-sm px-micro py-micro text-micro text-text-muted u-t-hover hover:text-text-secondary u-focus"
          >
            {open ? '收起说明' : '查看说明'}
            <ChevronDown
              aria-hidden="true"
              className={`h-3 w-3 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
            />
          </button>
          {open ? (
            <div className="w-full max-w-[52ch] rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-caption leading-relaxed text-text-muted u-fade-in">
              {collapsible}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
