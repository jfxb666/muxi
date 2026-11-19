import '../core/app';
import { useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import OneclickPage from '../pages/oneclick.page';
import StartPage from '../pages/start.page';
import DashboardPage from '../pages/dashboard.page';
import { SettingsDrawer } from '@components/settings-drawer';
import { TaskPanel } from '../components/panels/task-panel';
import { TaskStrip } from '../components/lumen/task-strip';
import { MaterialPanel } from '../components/panels/material-panel';
import { SettingsPanel } from '../components/panels/settings-panel';
import { desktop } from './bridge';
import { useSelectionStore, type DeskTab } from '../stores/selection.store';
import { useJobStore } from '../stores/job.store';
import { Toast, pushToast } from '../components/ui/toast';
import { ErrorBoundary } from './error-boundary';

const PAGE_IDS = ['oneclick', 'start', 'dashboard'] as const;
type DesktopPageId = (typeof PAGE_IDS)[number];
const PAGE_COMPONENT: Record<DesktopPageId, ComponentType> = {
  oneclick: OneclickPage,
  start: StartPage,
  dashboard: DashboardPage,
};
const PAGE_LABEL: Record<DesktopPageId, string> = {
  oneclick: '选片台',
  start: '工程库',
  dashboard: '复盘',
};
const LEGACY_TAB: Record<string, DeskTab> = {
  import: 'candidates',
  understand: 'candidates',
  cut: 'compose',
};

function DesktopShell() {
  const [page, setPage] = useState<DesktopPageId>('start');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [panel, setPanel] = useState<'tasks' | 'materials' | 'settings' | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; tone?: 'info' | 'success' | 'error' }>).detail;
      if (detail?.message) pushToast(detail.message, detail.tone ?? 'info');
    };
    window.addEventListener('muxi:toast', handler);
    return () => window.removeEventListener('muxi:toast', handler);
  }, []);

  useEffect(() => {
    window.__SLICE_DESKTOP__ = true;
    let alive = true;
    void desktop?.projectCurrent?.().then((current) => {
      if (!alive || !current) return;
      useSelectionStore.getState().loadProject({
        projectId: current.id,
        title: current.title,
        materialDir: current.sourceDir,
        workDir: current.workDir,
      });
    }).catch(() => undefined);

    const handleNavigate = (event: Event) => {
      const detail = (event as CustomEvent<{ page?: string }>).detail;
      const raw = String(detail?.page || '').replace(/\.html$/, '').trim().toLowerCase();
      if (LEGACY_TAB[raw]) {
        useSelectionStore.getState().setTab(LEGACY_TAB[raw]);
        setPage('oneclick');
        return;
      }
      if (raw === 'settings') return setPanel('settings');
      if (raw === 'library') return setPage('start');
      const target = PAGE_IDS.find((id) => id === raw);
      if (!target) return console.warn('[desktop] 忽略未知页面跳转:', detail?.page);
      setPage(target);
    };
    const openSettings = () => setPanel('settings');
    const openTasks = () => setPanel('tasks');
    const openMaterials = () => setPanel('materials');
    window.addEventListener('muxi:open-settings', openSettings);
    window.addEventListener('muxi:open-tasks', openTasks);
    window.addEventListener('muxi:open-materials', openMaterials);
    window.addEventListener('slicebench:navigate', handleNavigate as EventListener);
    return () => {
      alive = false;
      window.removeEventListener('muxi:open-settings', openSettings);
      window.removeEventListener('muxi:open-tasks', openTasks);
      window.removeEventListener('muxi:open-materials', openMaterials);
      window.removeEventListener('slicebench:navigate', handleNavigate as EventListener);
      delete window.__SLICE_DESKTOP__;
    };
  }, []);

  // 任务可见(PRD I0-B):订阅主进程进度事件并入 Job 表,首屏对一次盘。
  // 组件卸载时不退订,避免 React 严格模式下重复挂载丢事件。
  useEffect(() => {
    void useJobStore.getState().refresh();
    desktop?.onProgress?.((event) => useJobStore.getState().applyEvent(event));
  }, []);

  // 当前工程变了,面板按工程过滤 Job
  const currentProjectId = useSelectionStore((state) => state.projectId);
  useEffect(() => {
    useJobStore.getState().setProjectId(currentProjectId || '');
  }, [currentProjectId]);

  useEffect(() => {
    document.title = `MUXI — ${PAGE_LABEL[page]}`;
    desktop?.setPage(page);
  }, [page]);

  const PageComponent = PAGE_COMPONENT[page];
  return (
    <div className="min-h-screen w-full bg-paper text-ink">
      <TaskStrip onOpen={() => setPanel('tasks')} />
      <ErrorBoundary page={page}><PageComponent key={page} /></ErrorBoundary>
      <SettingsDrawer workbench isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <TaskPanel open={panel === 'tasks'} onClose={() => setPanel(null)} />
      <MaterialPanel open={panel === 'materials'} onClose={() => setPanel(null)} />
      <SettingsPanel open={panel === 'settings'} onClose={() => setPanel(null)} />
      <Toast />
    </div>
  );
}

const rootElement = document.getElementById('root');
if (rootElement) createRoot(rootElement).render(<DesktopShell />);
else console.error('[desktop] #root 不存在，页面无法挂载');
