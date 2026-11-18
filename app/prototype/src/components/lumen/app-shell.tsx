import type { KeyboardEvent, ReactNode } from 'react';
import {
  ClipboardCheck,
  FolderOpen,
  Library,
  ListChecks,
  ListTodo,
  PackageCheck,
  Scissors,
  Settings,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { cx } from './ui';

export type AppSection = 'library' | 'selection' | 'review';
export type WorkbenchTab = 'candidates' | 'compose' | 'delivery';

interface NavigationItem {
  id: AppSection;
  label: string;
  icon: LucideIcon;
}

const navigationItems: NavigationItem[] = [
  { id: 'library', label: '素材库', icon: Library },
  { id: 'selection', label: '选片工作台', icon: Scissors },
  { id: 'review', label: '交付复盘', icon: ClipboardCheck },
];

export interface AppShellProps {
  activeSection: AppSection;
  projectName?: string | null;
  onNavigate?: (section: AppSection) => void;
  onOpenTasks?: () => void;
  onOpenMaterials?: () => void;
  onOpenSettings?: () => void;
  cloudStrip?: ReactNode;
  workbenchTabs?: ReactNode;
  outputBar?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  activeSection,
  projectName,
  onNavigate,
  onOpenTasks,
  onOpenMaterials,
  onOpenSettings,
  cloudStrip,
  workbenchTabs,
  outputBar,
  children,
}: AppShellProps) {
  return (
    <div className="lumen-shell flex h-screen min-h-0 flex-col overflow-hidden bg-paper text-ink">
      <header className="lumen-topbar flex shrink-0 items-center gap-4 border-b border-paper-muted bg-paper px-4">
        <div className="flex shrink-0 items-center gap-2" aria-label="MUXI 慕汐剪辑">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-seal font-title text-body-lg font-bold text-paper" aria-hidden="true">
            M
          </span>
          <span className="font-title text-title-sm font-semibold tracking-wide">MUXI</span>
        </div>

        <nav className="flex shrink-0 items-center gap-1" aria-label="主导航">
          {navigationItems.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                className={cx(
                  'lumen-control inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-body',
                  active ? 'bg-seal-soft font-medium text-seal-dark' : 'text-ink-secondary hover:bg-paper-soft hover:text-ink',
                )}
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate?.(id)}
              >
                <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </nav>

        <div className="min-w-0 flex-1 px-3 text-right">
          <span className="block text-micro text-ink-muted">当前工程</span>
          <span className="block truncate text-caption text-ink-secondary">{projectName || '未选择工程'}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1" aria-label="全局操作">
          <button type="button" className="lumen-control inline-flex min-h-11 min-w-11 items-center gap-2 rounded-md px-3 text-caption text-ink-secondary hover:bg-paper-soft hover:text-ink" onClick={onOpenTasks}>
            <ListTodo size={17} strokeWidth={1.75} aria-hidden="true" />
            任务
          </button>
          <button type="button" className="lumen-control inline-flex min-h-11 min-w-11 items-center gap-2 rounded-md px-3 text-caption text-ink-secondary hover:bg-paper-soft hover:text-ink" onClick={onOpenMaterials}>
            <FolderOpen size={17} strokeWidth={1.75} aria-hidden="true" />
            素材
          </button>
          <button type="button" className="lumen-control inline-flex min-h-11 min-w-11 items-center gap-2 rounded-md px-3 text-caption text-ink-secondary hover:bg-paper-soft hover:text-ink" aria-label="设置" onClick={onOpenSettings}>
            <Settings size={17} strokeWidth={1.75} aria-hidden="true" />
            设置
          </button>
        </div>
      </header>

      {activeSection === 'selection' ? cloudStrip : null}
      {activeSection === 'selection' ? workbenchTabs : null}
      <main className="lumen-main min-h-0 flex-1" id="lumen-main">
        {children}
      </main>
      {activeSection === 'selection' ? outputBar : null}
    </div>
  );
}

const workbenchTabs: Array<{ id: WorkbenchTab; label: string; icon: LucideIcon }> = [
  { id: 'candidates', label: '候选素材', icon: ListChecks },
  { id: 'compose', label: '组合编排', icon: SlidersHorizontal },
  { id: 'delivery', label: '交付导出', icon: PackageCheck },
];

export interface WorkbenchTabsProps {
  activeTab: WorkbenchTab;
  onChange: (tab: WorkbenchTab) => void;
}

export function WorkbenchTabs({ activeTab, onChange }: WorkbenchTabsProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % workbenchTabs.length;
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + workbenchTabs.length) % workbenchTabs.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = workbenchTabs.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    onChange(workbenchTabs[nextIndex].id);
    const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[nextIndex]?.focus();
  };

  return (
    <div className="lumen-workbench-tabs flex shrink-0 items-end border-b border-paper-muted bg-paper px-4">
      <div className="flex h-full items-end gap-1" role="tablist" aria-label="选片工作台">
        {workbenchTabs.map(({ id, label, icon: Icon }, index) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              className={cx(
                'lumen-control inline-flex min-h-11 items-center gap-2 rounded-t-md border-b-2 px-4 text-body',
                active ? 'border-seal font-medium text-seal-dark' : 'border-transparent text-ink-muted hover:bg-paper-soft hover:text-ink',
              )}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
