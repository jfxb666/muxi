/**
 * 项目库（PRD 5.5）：唯一的主入口。
 * - 一部剧一个工程，列表一行一条：这部剧是什么 / 到哪一步 / 能不能进去；
 * - 封面退回成静态缩略块，不再逐卡解码首帧（避免 N 次 IPC 与 N 个视频解码器）；
 * - 新建 = 选素材目录 → projectCreate；打开 = projectOpen 成功后才写状态（见 openProjectToWorkspace）。
 * 旧版 import/understand/cut/settings/library 页仍保留代码，但主路径不再暴露。
 */
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, FolderOpen, Layers, Loader2, Plus, RefreshCw } from 'lucide-react';
import { navigateTo } from '../core/navigation';
import { desktop, type DesktopAppInfo, type ProjectSummary } from '../desktop/bridge';
import { useOneclickStore, type OneclickStage } from '../stores/oneclick.store';
import { useTaskStore } from '../stores/task.store';
import { useOnboardingStore } from '../components/onboarding/onboarding.store';

const STAGE_LABEL: Record<number, string> = { 1: '素材', 2: '打点', 3: '成片' };
const STAGE_TONE: Record<number, string> = {
  1: 'text-text-secondary',
  2: 'text-brand-primary',
  3: 'text-status-success',
};

const canvasText = (project: ProjectSummary) =>
  project.canvas ? `${project.canvas.width}×${project.canvas.height}` : '画布未探测';

const openedText = (project: ProjectSummary) =>
  project.lastOpenedAt ? `上次打开 ${project.lastOpenedAt.slice(0, 10)}` : '还没打开过';

/**
 * 封面取图：每个素材目录只解析一次（缓存 '' 表示取不到）。
 * 串行执行 —— 以前是每张卡并发 listEpisodes + mediaUrl，十部剧就是十几次 IPC 同时打主进程。
 */
const coverCache = new Map<string, string>();
let coverChain: Promise<unknown> = Promise.resolve();
const enqueueCover = (task: () => Promise<void>) => {
  coverChain = coverChain.then(task).catch(() => undefined);
  return coverChain;
};

function ProjectThumb({ project }: { project: ProjectSummary }) {
  const cached = coverCache.get(project.sourceDir) ?? '';
  const [url, setUrl] = useState(cached);
  const [ready, setReady] = useState(false);
  const monogram = project.title.trim().slice(0, 1) || '幕';

  useEffect(() => {
    let alive = true;
    if (coverCache.has(project.sourceDir)) {
      const hit = coverCache.get(project.sourceDir) || '';
      if (hit) setUrl(hit);
      return () => {
        alive = false;
      };
    }
    void enqueueCover(async () => {
      if (coverCache.has(project.sourceDir)) {
        const hit = coverCache.get(project.sourceDir) || '';
        if (alive && hit) setUrl(hit);
        return;
      }
      let resolved = '';
      try {
        const api = desktop;
        const listed = await api?.listEpisodes?.(project.sourceDir);
        if (listed?.ok && listed.episodes.length > 0) {
          const media = await api?.mediaUrl(listed.episodes[0].path);
          if (media?.ok && media.url) resolved = media.url;
        }
      } catch {
        resolved = '';
      }
      coverCache.set(project.sourceDir, resolved);
      if (alive && resolved) setUrl(resolved);
    });
    return () => {
      alive = false;
    };
  }, [project.sourceDir]);

  return (
    <span
      aria-hidden="true"
      className="u-thumb-sheen relative flex h-[54px] w-[96px] shrink-0 items-center justify-center overflow-hidden rounded-md border border-border-subtle bg-[radial-gradient(circle_at_30%_20%,hsl(var(--color-surface-elevated)),hsl(var(--color-surface-base)))] text-body-lg font-semibold text-text-secondary"
    >
      {/* 字标先占位，首帧解出来后淡入盖住；取不到图也不会留下破图 */}
      <span className={ready ? 'opacity-0' : 'opacity-100'}>{monogram}</span>
      {url ? (
        <video
          src={url}
          muted
          playsInline
          preload="metadata"
          onLoadedMetadata={(event) => {
            event.currentTarget.currentTime = 0.2;
          }}
          onSeeked={() => setReady(true)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
            ready ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : null}
    </span>
  );
}

const openProjectToWorkspace = async (
  project: ProjectSummary
): Promise<{ ok: boolean; error?: string }> => {
  const opened = await desktop?.projectOpen({ projectId: project.id });
  // 打开失败必须停在这里：以前吞掉结果继续写状态，工作台显示的是"上一次的工程"
  if (opened && !opened.ok) {
    return { ok: false, error: opened.error || '打开工程失败' };
  }
  const target = opened?.project ?? project;
  const store = useOneclickStore.getState();
  // 只应用一次：先进工作台，再由页面按 store 状态渲染，避免外壳与页面各推一次来回跳阶段
  navigateTo('oneclick');
  store.loadProject(target.sourceDir, target.title);
  const stage = Math.min(3, Math.max(1, Number(target.stage) || 1)) as OneclickStage;
  store.setStage(stage);
  return { ok: true };
};

/**
 * 项目行状态徽标（P7 批量导入配套）：待分析 / 排队 / 分析中 / 可打开。
 * 数据只认真实状态：工程 stage ≥2 即「已分析」；分析任务在 task.store 里 running 才显示排队/分析中。
 */
function ProjectStatusBadge({ project }: { project: ProjectSummary }) {
  const tasks = useTaskStore((s) => s.tasks);
  const analysisTask = tasks.find(
    (task) => task.kind === 'analysis' && task.status === 'running' && task.label === project.title,
  );
  if (analysisTask) {
    const queued = analysisTask.phase === 'queued' || analysisTask.percent === 0;
    return (
      <span
        data-testid={`project-badge-${queued ? 'queued' : 'running'}`}
        className="inline-flex shrink-0 items-center gap-micro rounded-full border border-brand-primary/40 bg-brand-primary/10 px-micro py-[1px] text-micro font-medium text-brand-primary"
      >
        {queued ? '排队中' : '分析中'}
      </span>
    );
  }
  if (Number(project.stage) >= 2) {
    return (
      <span
        data-testid="project-badge-ready"
        className="inline-flex shrink-0 items-center rounded-full border border-status-success/40 bg-status-success/10 px-micro py-[1px] text-micro font-medium text-status-success"
      >
        可打开
      </span>
    );
  }
  return (
    <span
      data-testid="project-badge-pending"
      className="inline-flex shrink-0 items-center rounded-full border border-border-subtle bg-surface-base px-micro py-[1px] text-micro text-text-muted"
    >
      待分析
    </span>
  );
}

function SkeletonRow() {
  return (
    <div className="flex items-center gap-base px-base py-snug" aria-hidden="true">
      <div className="ui-skeleton h-10 w-[72px] shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-tight">
        <div className="ui-skeleton h-4 w-40" />
        <div className="ui-skeleton h-3 w-56" />
      </div>
      <div className="ui-skeleton h-3 w-12" />
    </div>
  );
}

export default function StartPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'create' | 'refresh' | 'batch' | ''>('');
  const [toast, setToast] = useState('');
  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null);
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
      const opened = await openProjectToWorkspace(created.project);
      if (!opened.ok) setToast(opened.error || '打开工程失败');
    } finally {
      setBusy('');
    }
  };

  const resume = async (project: ProjectSummary) => {
    const opened = await openProjectToWorkspace(project);
    if (!opened.ok) setToast(opened.error || '打开工程失败');
  };

  /**
   * 批量导入（P7/P8）：一次选多个素材目录 → 逐个 projectCreate → 全部注册后回列表。
   * 不自动进工作台；分析任务由主进程队列按并发度排队，列表徽标显示各自状态。
   */
  const batchImport = async () => {
    if (!desktop?.pickDirectory || !desktop.projectCreate) {
      setToast('桌面端不可用，无法批量导入');
      return;
    }
    const picked = await desktop.pickDirectory({
      title: '选择多个素材目录（每部剧一个文件夹）',
      multiSelections: true,
    });
    const dirs = picked.paths ?? (picked.canceled || !picked.path ? [] : [picked.path]);
    if (picked.canceled || dirs.length === 0) return;
    setBusy('batch');
    let created = 0;
    let skipped = 0;
    let lastError = '';
    try {
      for (const dir of dirs) {
        try {
          const result = await desktop.projectCreate({ sourceDir: dir });
          if (result.ok && result.project) {
            created += 1;
          } else {
            skipped += 1;
            lastError = result.error || '创建工程失败';
          }
        } catch (error) {
          skipped += 1;
          lastError = String((error as Error)?.message || error);
        }
      }
      await refresh();
      if (skipped > 0) {
        setToast(`已导入 ${created} 个工程，${skipped} 个未导入（${lastError}）`);
      } else {
        setToast(`已导入 ${created} 个工程，可在列表点「分析」排队跑产线。`);
      }
    } finally {
      setBusy('');
    }
  };

  const openSample = async () => {
    if (!appInfo?.sampleDir) return;
    const created = await desktop?.projectCreate({ sourceDir: appInfo.sampleDir, title: '示例工程' });
    if (!created?.ok || !created.project) {
      setToast(created?.error || '打开示例工程失败');
      return;
    }
    const opened = await openProjectToWorkspace(created.project);
    if (!opened.ok) setToast(opened.error || '打开示例工程失败');
  };

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary">
      {/* 顶栏与设置抽屉由外壳 desktop/index.tsx 统一挂载，页面内不再重复挂 */}
      <main className="layout-safe flex flex-col gap-loose px-base py-loose">
        <div className="flex flex-wrap items-end justify-between gap-base">
          <div className="flex items-center gap-base">
            <span
              aria-hidden="true"
              className="u-logo-gem flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-h3 font-bold text-text-inverse"
            >
              幕
            </span>
            <div className="flex flex-col gap-tight">
              <h1 className="u-title-gradient text-title font-bold tracking-[-0.02em]">项目库</h1>
              <p className="max-w-[62ch] text-body-sm leading-relaxed text-text-secondary">
                一部剧一个工程。素材、打点、参数、草稿都留在本机，切剧不会串数据。
              </p>
            </div>
          </div>
          <div className="flex items-center gap-tight">
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={busy === 'refresh'}
              className="ui-btn ui-btn--ghost ui-btn--md u-focus"
              title="重新读取本机工程列表"
            >
              <RefreshCw className={`h-4 w-4 ${busy === 'refresh' ? 'animate-spin' : ''}`} />
              {busy === 'refresh' ? '读取中' : '刷新'}
            </button>
            <button
              type="button"
              onClick={() => void batchImport()}
              disabled={busy !== ''}
              data-testid="batch-import"
              className="ui-btn ui-btn--ghost ui-btn--md u-focus"
              title="一次选择多个素材目录，逐个建立工程；分析任务按本机并发配置排队"
            >
              {busy === 'batch' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
              {busy === 'batch' ? '导入中…' : '批量导入'}
            </button>
            <button
              type="button"
              onClick={() => void createProject()}
              disabled={busy === 'create'}
              className="ui-btn ui-btn--primary ui-btn--md u-press u-focus"
            >
              {busy === 'create' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              新建项目
            </button>
          </div>
        </div>

        {loading ? (
          <section
            className="flex flex-col divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle bg-surface-raised"
            aria-label="正在读取工程"
          >
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </section>
        ) : projects.length === 0 ? (
          <section
            className="u-glass flex min-h-[calc(100vh-240px)] flex-col items-center justify-center gap-snug rounded-xl py-section-y text-center"
            aria-label="空工程库"
          >
            <span
              aria-hidden="true"
              className="u-hero-badge flex h-24 w-24 items-center justify-center rounded-3xl"
            >
              <FolderOpen className="h-11 w-11 text-brand-primary" />
            </span>
            <h2 className="mt-tight text-title font-bold tracking-tight text-text-primary">
              从一部剧开始
            </h2>
            <p className="max-w-[48ch] text-body-sm leading-relaxed text-text-secondary">
              选一个整季素材目录就能开工。新建后会得到一个独立工作目录；
              同一部剧再次打开会复用同一个工程，不会重复占空间。
            </p>
            <div className="mt-snug flex flex-wrap items-center justify-center gap-base">
              <button
                type="button"
                onClick={() => void createProject()}
                className="ui-btn ui-btn--primary ui-btn--lg u-press u-focus"
              >
                <Plus className="h-4 w-4" />
                选择素材目录
              </button>
              {appInfo?.sampleReady && appInfo.sampleDir ? (
                <button
                  type="button"
                  onClick={() => void openSample()}
                  className="text-body-sm font-medium text-text-secondary underline-offset-4 hover:text-text-primary hover:underline u-focus"
                >
                  或先打开示例工程试一遍
                </button>
              ) : null}
            </div>
            <div className="mt-loose flex items-center gap-loose text-micro text-text-muted" aria-hidden="true">
              <span className="flex items-center gap-micro"><span className="h-1.5 w-1.5 rounded-full bg-brand-primary" />素材导入</span>
              <span className="h-px w-8 bg-border-subtle" />
              <span className="flex items-center gap-micro"><span className="h-1.5 w-1.5 rounded-full bg-type-hook" />AI 打点</span>
              <span className="h-px w-8 bg-border-subtle" />
              <span className="flex items-center gap-micro"><span className="h-1.5 w-1.5 rounded-full bg-status-success" />剪映草稿</span>
            </div>
          </section>
        ) : (
          <section
            className="u-glass flex flex-col overflow-hidden rounded-xl"
            aria-label="工程列表"
          >
            {projects.map((project, index) => {
              const stage = Math.min(3, Math.max(1, Number(project.stage) || 1));
              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => void resume(project)}
                  title={`${project.title}\n${project.sourceDir}`}
                  className={`u-project-row group grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-base px-base py-snug text-left focus-visible:bg-surface-base focus-visible:outline-none u-focus ${
                    index > 0 ? 'border-t border-border-subtle/70' : ''
                  }`}
                >
                  <ProjectThumb project={project} />
                  <span className="flex min-w-0 flex-col gap-micro">
                    <span className="flex items-center gap-snug">
                      <span className="truncate text-h3 font-semibold text-text-primary">{project.title}</span>
                      <ProjectStatusBadge project={project} />
                    </span>
                    <span className="flex flex-wrap items-center gap-tight text-body-sm text-text-secondary">
                      <span className="u-num">{canvasText(project)}</span>
                      <span aria-hidden="true" className="text-text-muted">
                        ·
                      </span>
                      <span className="u-num">{openedText(project)}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-snug">
                    <span className={`text-body-sm font-medium ${STAGE_TONE[stage]}`}>
                      {STAGE_LABEL[stage]}
                    </span>
                    <ChevronRight
                      className="h-4 w-4 text-text-muted u-t-hover group-hover:translate-x-0.5 group-hover:text-brand-primary"
                      aria-hidden="true"
                    />
                  </span>
                </button>
              );
            })}
          </section>
        )}

        <p className="text-body-sm text-text-muted">
          设置、片尾库、模板库已收进工作台右侧抽屉。
          <button
            type="button"
            onClick={openOnboarding}
            className="ml-tight font-medium text-text-muted underline-offset-2 u-t-hover hover:text-text-primary hover:underline u-focus"
          >
            重新看一遍引导
          </button>
        </p>
      </main>
      {toast ? (
        <div
          role="status"
          className="fixed bottom-loose left-1/2 z-50 -translate-x-1/2 rounded-md border border-border-subtle bg-surface-elevated px-snug py-tight text-body-sm text-text-primary shadow-[var(--shadow-overlay)] u-toast-in"
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}
