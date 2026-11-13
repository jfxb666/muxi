/**
 * 工作台三栏外壳（PRD 5.2）：左栏工程结构 / 中栏当前对象 / 右栏操作与验收。
 * 三栏独立滚动；右栏底部主操作吸底，验收清单不会被按钮遮挡。
 */
import type { ReactNode } from 'react';

export function WorkspaceShell({
  rail,
  children,
  inspector,
  footer,
}: {
  rail: ReactNode;
  children: ReactNode;
  inspector: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="workspace-shell">
      <aside aria-label="工程结构" className="workspace-rail workspace-pane flex-col gap-snug">
        {rail}
      </aside>
      <main className="workspace-main flex min-w-0 flex-col gap-base">{children}</main>
      <aside aria-label="当前阶段操作" className="workspace-inspector">
        <div className="workspace-inspector-body flex flex-col gap-base">{inspector}</div>
        {footer ? <div className="workspace-footer">{footer}</div> : null}
      </aside>
    </div>
  );
}
