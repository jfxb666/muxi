import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { installBrowserMock } from '../../tools/install-browser-mock.mjs';
installBrowserMock();
import { desktop, type ProjectSummary } from '../desktop/bridge';
import { navigateTo } from '../core/navigation';
import { useSelectionStore } from '../stores/selection.store';
import { flushPersistedState } from '../core/desktop-state';
import { filterAndOrderProjects, type ScanMode } from '../utils/selection-analysis';
import { AppShell } from '../components/lumen/app-shell';
import { Button, Input } from '../components/lumen/ui';
import { ProjectGrid } from '../components/library/project-grid';
import { NewProjectPanel } from '../components/library/new-project-panel';

const openGlobalPanel = (name: 'tasks' | 'materials' | 'settings') => {
  window.dispatchEvent(new Event(`muxi:open-${name}`));
};

export default function StartPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [openingId, setOpeningId] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (!desktop?.projectList) throw new Error('当前环境没有桌面桥，无法读取真实工程。');
      const result = await desktop.projectList();
      // 桥可以用 ok=false 报真实失败(工程目录读不到等):照实报错,不把失败读成空工程库
      if (result.ok === false) throw new Error(result.error || '工程库读取失败');
      setProjects(result.projects);
      setCurrentId(result.currentId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const visible = useMemo(
    () => filterAndOrderProjects(projects, currentId, query),
    [projects, currentId, query],
  );

  const loadWorkspace = async (project: ProjectSummary, analyzing: boolean, analysisMode: ScanMode | null) => {
    useSelectionStore.getState().loadProject({
      projectId: project.id,
      title: project.title,
      materialDir: project.sourceDir,
      workDir: project.workDir,
      analyzing,
      analysisMode,
    });
    // 独立页跳转是整页刷新:先把「最近工程」落盘,目标页才能回填当前工程
    await flushPersistedState().catch(() => false);
    // 桌面壳是路由换页,整页无刷新;落盘会被随后到来的新内存态取代 → 工程身份写进地址
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('project', project.id);
      window.history.replaceState(window.history.state, '', url);
    }
    navigateTo('oneclick');
  };

  const openProject = async (project: ProjectSummary) => {
    if (openingId) return;
    setOpeningId(project.id);
    setError('');
    try {
      const opened = await desktop?.projectOpen({ projectId: project.id });
      if (!opened?.ok || !opened.project) throw new Error(opened?.error || '打开工程失败');
      await loadWorkspace(opened.project, false, null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setOpeningId('');
    }
  };

  const created = (project: ProjectSummary, mode: ScanMode) => {
    setNewOpen(false);
    void loadWorkspace(project, true, mode);
  };

  return (
    <AppShell
      activeSection="library"
      projectName={projects.find((item) => item.id === currentId)?.title}
      onNavigate={(section) => navigateTo(section === 'library' ? 'start' : section === 'selection' ? 'oneclick' : 'dashboard')}
      onOpenTasks={() => openGlobalPanel('tasks')}
      onOpenMaterials={() => openGlobalPanel('materials')}
      onOpenSettings={() => openGlobalPanel('settings')}
    >
      <div className="h-full overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-caption text-seal-dark">MUXI SELECTION DESK</p>
              <h1 className="mt-1 font-title text-title-lg text-ink">工程库</h1>
              <p className="mt-2 text-body text-ink-muted">选择一部剧继续选片，或从真实素材目录新建工程。</p>
            </div>
            <Button onClick={() => setNewOpen(true)}><Plus size={17} strokeWidth={1.75} aria-hidden="true" />新建工程</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-64 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" size={17} strokeWidth={1.75} aria-hidden="true" />
              <Input aria-label="搜索工程" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索剧名、素材路径或工程 ID" className="pl-10" />
            </div>
            <Button variant="ghost" onClick={() => void refresh()} disabled={loading}><RefreshCw size={17} strokeWidth={1.75} aria-hidden="true" />刷新</Button>
          </div>
          {openingId ? <p role="status" className="text-caption text-info">正在打开工程，完成后进入选片台…</p> : null}
          <ProjectGrid projects={visible} currentId={currentId} loading={loading} error={error} searched={Boolean(query.trim())} onOpen={(project) => void openProject(project)} onRetry={() => void refresh()} />
        </div>
      </div>
      <NewProjectPanel open={newOpen} onClose={() => setNewOpen(false)} onCreated={created} />
    </AppShell>
  );
}
