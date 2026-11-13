/**
 * 项目库（PRD 5.5）：唯一的主入口。
 * - 卡片来自主进程 ProjectRegistry 的真实工程列表，不再用 localStorage 造项目；
 * - 新建 = 选素材目录 → projectCreate（目录哈希落独立工作目录）→ 进工作台阶段 1；
 * - 打开 = projectOpen（切主进程当前工程）→ 回填工作台标识 → 回到上次阶段。
 * 旧版 import/understand/cut/settings/library 页仍保留代码，但主路径不再暴露。
 */
import { useCallback, useEffect, useState } from 'react';
import { FolderOpen, Loader2, Plus, RefreshCw } from 'lucide-react';
import { SettingsDrawer } from '@components/settings-drawer';
import { navigateTo } from '../core/navigation';
import { desktop, type DesktopAppInfo, type ProjectSummary } from '../desktop/bridge';
import { useOneclickStore, type OneclickStage } from '../stores/oneclick.store';
import { useOnboardingStore } from '../components/onboarding/onboarding.store';
import { DesktopTopbar } from '../components/desktop-topbar';

const STAGE_LABEL: Record<number, string> = { 1: '素材', 2: '打点', 3: '成片' };

/** 项目封面缓存：同一目录只解析一次首集，避免卡片重复拉 IPC */
const coverCache = new Map<string, string>();

function ProjectCover({ project }: { project: ProjectSummary }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const key = project.sourceDir;
    if (coverCache.has(key)) {
      setUrl(coverCache.get(key) || '');
      return () => {
        alive = false;
      };
    }
    void (async () => {
      try {
        const api = desktop;
        if (!api) {
          if (alive) setFailed(true);
          return;
        }
        const listed = await api.listEpisodes?.(project.sourceDir);
        if (!alive || !listed?.ok || listed.episodes.length === 0) {
          if (alive) setFailed(true);
          return;
        }
        const media = await api.mediaUrl(listed.episodes[0].path);
        if (!alive) return;
        if (!media.ok || !media.url) {
          setFailed(true);
          return;
        }
        coverCache.set(key, media.url);
        setUrl(media.url);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [project.sourceDir]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-md bg-surface-elevated">
      {url ? (
        <video
          src={url}
          muted
          playsInline
          preload="metadata"
          onLoadedMetadata={(event) => {
            event.currentTarget.currentTime = 0.2;
          }}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_30%_20%,hsl(20_10%_24%),hsl(20_10%_12%))]">
          <span className="text-h1 font-semibold tracking-tight text-text-muted/70 u-num">
            {failed ? '—' : project.canvas ? `${project.canvas.width}×${project.canvas.height}` : 'MUXI'}
          </span>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/70 to-transparent" />
      <span className="absolute left-snug top-snug rounded-full border border-white/15 bg-black/45 px-snug py-micro text-micro font-medium text-white/90">
        {STAGE_LABEL[project.stage] || '素材'}
      </span>
    </div>
  );
}

const openProjectToWorkspace = async (project: ProjectSummary) => {
  const opened = await desktop?.projectOpen({ projectId: project.id });
  const target = opened?.project ?? project;
  const store = useOneclickStore.getState();
  store.loadProject(target.sourceDir, target.title);
  const stage = (Math.min(3, Math.max(1, Number(target.stage) || 1)) as OneclickStage);
  store.setStage(stage);
  navigateTo('oneclick');
};

export default function StartPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'create' | 'refresh' | ''>('');
  const [toast, setToast] = useState('');
  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const openOnboarding = useOnboardingStore((s) => s.open);

  const refresh = useCallback(async () => {
    if (!desktop?.projectList) {
      setLoading(false);
      setToast('桌面端不可用，无法读取工程库');
      return;
    }
    setBusy('refresh');
    try {
      const result = await desktop.projectList();
      setProjects(result.projects);
    } catch (error) {
      setToast(`读取工程库失败：${String((error as Error)?.message || error)}`);
    } finally {
      setBusy('');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    desktop?.appInfo?.().then(setAppInfo).catch(() => {});
  }, [refresh]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const createProject = async () => {
    if (!desktop?.pickDirectory || !desktop.projectCreate) {
      setToast('桌面端不可用，无法新建工程');
      return;
    }
    const picked = await desktop.pickDirectory({ title: '选择素材目录（整季视频放同一个文件夹）' });
    if (picked.canceled || !picked.path) return;
    setBusy('create');
    try {
      const created = await desktop.projectCreate({ sourceDir: picked.path });
      if (!created.ok || !created.project) {
        setToast(created.error || '创建工程失败');
        return;
      }
      await openProjectToWorkspace(created.project);
    } finally {
      setBusy('');
    }
  };

  const resume = async (project: ProjectSummary) => {
    await openProjectToWorkspace(project);
  };

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary">
      <DesktopTopbar current="start" onOpenSettings={() => setSettingsOpen(true)} />
      <main className="layout-safe flex flex-col gap-loose px-base py-loose">
        <div className="flex flex-wrap items-end justify-between gap-base">
          <div className="flex flex-col gap-micro">
            <p className="text-caption font-medium tracking-wide text-brand-primary">MUXI · 短剧切片工作台</p>
            <h1 className="text-title font-semibold text-text-primary">项目库</h1>
            <p className="max-w-[62ch] text-body-sm text-text-secondary">
              一部剧一个工程。素材、打点、参数、草稿全部留在本机，切剧不会串数据。
            </p>
          </div>
          <div className="flex items-center gap-snug">
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={busy === 'refresh'}
              className="inline-flex items-center gap-tight rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm text-text-secondary transition-colors hover:border-brand-primary hover:text-brand-primary disabled:opacity-50"
            >
              {busy === 'refresh' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              刷新
            </button>
            <button
              type="button"
              onClick={() => void createProject()}
              disabled={busy === 'create'}
              className="inline-flex items-center gap-tight rounded-md bg-brand-primary px-base py-tight text-body-sm font-semibold text-text-inverse transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy === 'create' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              新建项目
            </button>
          </div>
        </div>

        {loading ? (
          <div className="rounded-lg border border-border-subtle bg-surface-raised p-loose text-caption text-text-muted">
            正在读取本机工程…
          </div>
        ) : projects.length === 0 ? (
          <section className="flex max-w-[720px] flex-col items-start gap-snug rounded-lg border border-border-subtle bg-surface-raised p-loose">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-primary/10">
              <FolderOpen className="h-6 w-6 text-brand-primary" />
            </span>
            <h2 className="text-h3 font-semibold text-text-primary">还没有工程</h2>
            <p className="text-body-sm leading-relaxed text-text-secondary">
              新建后会得到一个独立工作目录；同一部剧再次打开会复用同一个工程，不会重复占空间。
            </p>
            <button
              type="button"
              onClick={() => void createProject()}
              className="mt-tight inline-flex items-center gap-tight rounded-md bg-brand-primary px-base py-tight text-body-sm font-semibold text-text-inverse hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              选择素材目录，新建工程
            </button>
            {appInfo?.sampleReady && appInfo.sampleDir ? (
              <button
                type="button"
                onClick={() =>
                  void (async () => {
                    const created = await desktop?.projectCreate({
                      sourceDir: appInfo.sampleDir as string,
                      title: '示例工程',
                    });
                    if (created?.ok && created.project) await openProjectToWorkspace(created.project);
                  })()
                }
                className="text-caption font-medium text-brand-primary underline-offset-2 hover:underline"
              >
                或先打开示例工程试一遍 →
              </button>
            ) : null}
          </section>
        ) : (
          <section className="grid gap-base sm:grid-cols-2 xl:grid-cols-3" aria-label="工程列表">
            {projects.map((project) => (
              <article
                key={project.id}
                className="group flex flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface-raised transition-colors hover:border-brand-primary/60"
              >
                <div className="p-snug pb-0">
                  <ProjectCover project={project} />
                </div>
                <div className="flex flex-1 flex-col gap-snug p-base">
                <div className="flex items-start justify-between gap-snug">
                  <div className="flex min-w-0 flex-col gap-micro">
                    <h2 className="truncate text-h3 font-semibold text-text-primary" title={project.title}>
                      {project.title}
                    </h2>
                    <p className="truncate text-caption text-text-muted" title={project.sourceDir}>
                      {project.sourceDir}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-snug text-micro text-text-muted">
                  <span className="u-num">
                    {project.canvas ? `${project.canvas.width}×${project.canvas.height}` : '未探测画布'}
                  </span>
                  <span className="u-num">
                    {project.lastOpenedAt ? `上次打开 ${project.lastOpenedAt.slice(0, 10)}` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void resume(project)}
                  className="mt-auto inline-flex items-center justify-center rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-body-sm font-medium text-text-primary transition-colors group-hover:border-brand-primary group-hover:text-brand-primary"
                >
                  打开工程
                </button>
                </div>
              </article>
            ))}
          </section>
        )}

        <p className="text-caption text-text-muted">
          设置、片尾库、模板库已收进工作台右侧抽屉；旧版单页入口不再出现在主路径。
          <button
            type="button"
            onClick={openOnboarding}
            className="ml-tight font-medium text-brand-primary underline-offset-2 hover:underline"
          >
            重新看一遍引导
          </button>
        </p>
      </main>
      {toast ? (
        <div className="fixed bottom-loose left-1/2 z-50 -translate-x-1/2 rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-caption text-text-primary shadow-lg">
          {toast}
        </div>
      ) : null}
      <SettingsDrawer workbench isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
