/**
 * Tooltip —— 悬浮提示（纯 CSS 驱动，零依赖）
 * 进场 120ms / 出场 120ms，无缩放；内容始终渲染，避免 hover 抖动。
 */
import type { ReactNode } from 'react';

interface TooltipProps {
  content: string;
  children: ReactNode;
  bottom?: boolean;
  className?: string;
}

export function Tooltip({ content, children, bottom = false, className = '' }: TooltipProps) {
  return (
    <span className={`ui-tt-wrap ${className}`} data-bottom={bottom ? 'true' : 'false'}>
      {children}
      <span className="ui-tt" role="tooltip">
        {content}
      </span>
    </span>
  );
}
