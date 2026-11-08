/**
 * EmptyState —— 未接 / 未运行统一空态（纯展示，W2 页面自己喂数据）
 * 复用现有 .ui-empty 灰卡语言（虚线描边 + 居中列排），不新增配色。
 */
import type { ReactNode } from 'react';

export interface EmptyStateProps {
  /** 可选图标（lucide 节点，由调用方给尺寸） */
  icon?: ReactNode;
  /** 一句话标题（如「未接桌面壳」） */
  title: string;
  /** 可选说明（数据从哪来 / 为什么是空的） */
  description?: string;
  /** 可选动作（通常是 ui-btn 节点） */
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="ui-empty">
      {icon ? (
        <span className="text-text-muted" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="text-body font-semibold text-text-secondary">{title}</span>
      {description ? (
        <span className="text-caption text-text-muted leading-relaxed max-w-[52ch]">{description}</span>
      ) : null}
      {action ? <div className="mt-micro">{action}</div> : null}
    </div>
  );
}
