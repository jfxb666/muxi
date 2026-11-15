/**
 * 项目库（PRD 5.5 / W1.3 E1）：唯一的主入口。
 * - 一部剧一个工程，列表一行一条：封面缩略 + 剧名 + 四节点迷你进度 + 数据摘要 + 语境化按钮；
 * - 行状态与按钮由 deriveProjectRowStatus 纯函数推导（与产线状态带同一套节点语义）；
 * - 空态压缩为工具条 + 折叠三步引导（仅首启未完成时展开）；
 * - 新建 = 选素材目录 → projectCreate；打开 = projectOpen 成功后才写状态。
 * 旧版 import/understand/cut/settings/library 页仍保留代码，但主路径不再暴露。
 */
import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FolderOpen, Gauge, Loader2, Play, Plus, RefreshCw } from 'lucide-react';
import { navigateTo } from '../core/navigation';
import { desktop, type DesktopAppInfo, type ProjectSummary } from '../desktop/bridge';
import { useOneclickStore, type OneclickStage } from '../stores/oneclick.store';
import { useTaskStore } from '../stores/task.store';
import { pushToast } from '../components/ui/toast';
import { EmptyState } from '../components/ui/empty-state';
import { useOnboardingStore } from '../components/onboarding/onboarding.store';
import {
  deriveProjectRowStatus,
  type ProjectRowAction,
  type ProjectRowStatus,
} from '../utils/project-row-status';

const NODE_LABEL: Record<ProjectRowStatus['nodes'][number]['key'], string> = {
  import: '素材',
  analyze: '分析',
  mark: '打点',
  compose: '成片',
};

/** 与 PipelineBanner 同一语义的配色；行内空间小，只渲染状态点 + tooltip */
const NODE_DOT: Record<ProjectRowStatus['nodes'][number]['state'], string> = {
  done: 'border-status-success/50 bg-status-success',
  active: 'border-brand-primary/60 bg-brand-primary',
  blocked: 'border-border-strong bg-surface-base',
};

/** 语境化按钮的视觉分级：主行动用实心，次行动用描边 */
const ACTION_TONE: Record<ProjectRowAction, string> = {
  analyze: 'ui-btn--primary',
  queue: 'ui-btn--secondary',
  continue: 'ui-btn--secondary',
  export: 'ui-btn--primary',
};

const canvasText = (project: ProjectSummary) =>
  project.canvas ? `${project.canvas.width}×${project.canvas.height}` : '画布未探测';

const openedText = (project: ProjectSummary) =>
  project.lastOpenedAt ? `最后打开 ${project.lastOpenedAt.slice(0, 10)}` : '还没打开过';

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
        // adopt:false —— 封面探测只读，不把该目录采纳为当前片尾库目录
        const listed = await api?.listEpisodes?.(project.sourceDir, { adopt: false });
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
  project: ProjectSummary,
  targetStage?: OneclickStage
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
  const stage = Math.min(
    3,
    Math.max(1, Number(targetStage ?? target.stage) || 1)
  ) as OneclickStage;
  store.setStage(stage);
  return { ok: true };
};

/** 分析任务按工程标题归属：material-grid 启动任务时 label 记剧名（W1.3 起约定） */
const useProjectAnalyzing = (project: ProjectSummary): ProjectRowStatus => {
  const tasks = useTaskStore((s) => s.tasks);
  const analysisRunning = tasks.some(
    (task) => task.kind === 'analysis' && task.status === 'running' && task.label === project.title
  );
  return deriveProjectRowStatus({
    stage: Number(project.stage) || 1,
    analysisRunning,
  });
};

/** 行内迷你四节点：素材→分析→打点→成片，状态点即可判读，悬停出全名 */
function ProjectMiniPipeline({ status }: { status: ProjectRowStatus }) {
  return (
    <span
      className="flex items-center gap-micro"
      role="img"
      aria-label={`产线进度：${status.nodes
        .map((node) => `${NODE_LABEL[node.key]}${
          node.state === 'done' ? '完成' : node.state === 'active' ? '进行中' : '未开始'
        }`)
        .join('，')}`}
      data-testid="project-mini-pipeline"
    >
      {status.nodes.map((node, index) => (
        <span key={node.key} className="flex items-center gap-micro">
          {index > 0 ? (
            <span aria-hidden="true" className="h-px w-3 bg-border-subtle" />
          ) : null}
          <span
            data-node={node.key}
            data-state={node.state}
            title={`${NODE_LABEL[node.key]}${
              node.state === 'done' ? ' · 已完成' : node.state === 'active' ? ' · 进行中' : ' · 未开始'
            }`}
            className={`h-2 w-2 rounded-full border ${NODE_DOT[node.state]} ${
              node.state === 'active' ? 'u-breath' : ''
            }`}
          />
        </span>
      ))}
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

/** 折叠三步引导：首启未完成默认展开，看过即收起，点标题可再展开 */
function CollapsibleGuide({ defaultOpen }: { defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const steps: [string, string][] = [
    ['选素材目录', '一部剧一个文件夹，新建后得到独立工作目录'],
    ['一键分析', '探测、字幕识别、AI 高光一次跑完，进度在任务中心可见'],
    ['出片', '打点确认后勾选组合，一键导出剪映草稿'],
  ];
  return (
    <section
      className="u-glass overflow-hidden rounded-xl"
      aria-label="三步上手引导"
      data-testid="start-guide"
      data-open={open}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-snug px-base py-snug text-left u-focus"
      >
        <span className="flex items-center gap-snug text-body-sm font-medium text-text-secondary">
          三步上手：选目录 → 分析 → 出片
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 text-text-muted transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>
      {open ? (
        <ol className="flex flex-col gap-tight px-base pb-base">
          {steps.map(([title, desc], index) => (
            <li key={title} className="flex items-start gap-snug">
              <span
                aria-hidden="true"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-brand-primary/40 bg-brand-primary/10 text-micro font-semibold text-brand-primary"
              >
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-body-sm font-medium text-text-primary">{title}</span>
                <span className="text-caption text-text-muted">{desc}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

/** 首启判定：桌面壳读持久化 onboarding 标记，浏览器预览退回 localStorage */
const useOnboardingDone = (): boolean | null => {
  const [done, setDone] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        if (desktop?.loadState) {
          const saved = (await desktop.loadState('onboarding')) as { done?: boolean } | null;
          if (alive) setDone(Boolean(saved?.done));
        } else {
          if (alive) setDone(window.localStorage.getItem('muxi.onboarding.done') === '1');
        }
      } catch {
        if (alive) setDone(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  return done;
};

export default function StartPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'create' | 'refresh' | 'batch' | ''>('');
  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null);
  const openOnboarding = useOnboardingStore((s) => s.open);
  const onboardingDone = useOnboardingDone();

  const refresh = useCallback(async () => {
    if (!desktop?.projectList) {
      setLoading(false);
      pushToast('桌面端不可用，无法读取工程库', 'error');
      return;
    }
    setBusy('refresh');
    try {
      const result = await desktop.projectList();
      setProjects(result.projects);
    } catch (error) {
      pushToast(`读取工程库失败：${String((error as Error)?.message || error)}`, 'error');
    } finally {
      setBusy('');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    desktop?.appInfo?.().then(setAppInfo).catch(() => {});
  }, [refresh]);

  const createProject = async () => {
    if (!desktop?.pickDirectory || !desktop.projectCreate) {
      pushToast('桌面端不可用，无法新建工程', 'error');
      return;
    }
    const picked = await desktop.pickDirectory({ title: '选择素材目录（整季视频放同一个文件夹）' });
    if (picked.canceled || !picked.path) return;
    setBusy('create');
    try {
      const created = await desktop.projectCreate({ sourceDir: picked.path });
      if (!created.ok || !created.project) {
        pushToast(created.error || '创建工程失败', 'error');
        return;
      }
      const opened = await openProjectToWorkspace(created.project);
      if (!opened.ok) pushToast(opened.error || '打开工程失败', 'error');
    } finally {
      setBusy('');
    }
  };

  /** 语境化按钮统一入口：先开工程到目标阶段，分析动作再触发工作台的分析闭环 */
  const runRowAction = async (project: ProjectSummary, status: ProjectRowStatus) => {
    const opened = await openProjectToWorkspace(project, status.targetStage);
    if (!opened.ok) {
      pushToast(opened.error || '打开工程失败', 'error');
      return;
    }
    if (status.action === 'analyze') {
      // 等 MaterialGrid 挂上 muxi:analyze 监听后再触发（与任务中心重试同一节奏）
      window.setTimeout(() => window.dispatchEvent(new Event('muxi:analyze')), 50);
    }
    if (status.action === 'queue') {
      // 查看队列：进工作台后打开任务中心抽屉
      window.setTimeout(() => window.dispatchEvent(new Event('muxi:open-tasks')), 50);
    }
  };

  /**
   * 批量导入（P7/P8）：一次选多个素材目录 → 逐个 projectCreate → 全部注册后回列表。
   * 不自动进工作台；分析任务由主进程队列按并发度排队，列表节点显示各自状态。
   */
  const batchImport = async () => {
    if (!desktop?.pickDirectory || !desktop.projectCreate) {
      pushToast('桌面端不可用，无法批量导入', 'error');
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
        pushToast(`已导入 ${created} 个工程，${skipped} 个未导入（${lastError}）`);
      } else {
        pushToast(`已导入 ${created} 个工程，可在列表点「分析」排队跑产线。`, 'success');
      }
    } finally {
      setBusy('');
    }
  };

  const openSample = async () => {
    if (!appInfo?.sampleDir) return;
    const created = await desktop?.projectCreate({ sourceDir: appInfo.sampleDir, title: '示例工程' });
    if (!created?.ok || !created.project) {
      pushToast(created?.error || '打开示例工程失败', 'error');
      return;
    }
    const opened = await openProjectToWorkspace(created.project);
    if (!opened.ok) pushToast(opened.error || '打开示例工程失败', 'error');
  };

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary">
      {/* 顶栏与设置抽屉由外壳 desktop/index.tsx 统一挂载，页面内不再重复挂 */}
      <main className="u-stagger layout-safe flex flex-col gap-loose px-base py-loose">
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
          {/* 工具条：空态也不消失，入口永远在首屏 */}
          <div className="flex items-center gap-tight">
            <button
              type="button"
              onClick={() => navigateTo('dashboard')}
              data-testid="open-dashboard"
              className="ui-btn ui-btn--ghost ui-btn--md u-focus"
              title="看本批素材的钩子梯队与评分分布，判断冲量潜力"
            >
              <Gauge className="h-4 w-4" />
              数据驾驶舱
            </button>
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
              批量导入
            </button>
            <button
              type="button"
              onClick={() => void createProject()}
              disabled={busy === 'create'}
              data-testid="create-project"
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
          <>
            <CollapsibleGuide defaultOpen={onboardingDone === false} />
            <section className="u-glass rounded-xl py-loose" aria-label="空工程库">
              <EmptyState
                icon={<FolderOpen className="h-8 w-8 text-brand-primary" />}
                title="还没有工程"
                description="选一个整季素材目录就能开工；同一部剧再次打开会复用同一个工程，不会重复占空间。"
                action={
                  <button
                    type="button"
                    onClick={() => void createProject()}
                    className="ui-btn ui-btn--primary ui-btn--md u-press u-focus"
                  >
                    <Plus className="h-4 w-4" />
                    选择素材目录
                  </button>
                }
                secondaryAction={
                  appInfo?.sampleReady && appInfo.sampleDir ? (
                    <button
                      type="button"
                      onClick={() => void openSample()}
                      className="text-body-sm font-medium text-text-secondary underline-offset-4 hover:text-text-primary hover:underline u-focus"
                    >
                      或先打开示例工程试一遍
                    </button>
                  ) : undefined
                }
              />
            </section>
          </>
        ) : (
          <section
            className="u-glass flex flex-col overflow-hidden rounded-xl"
            aria-label="工程列表"
          >
            {projects.map((project, index) => (
              <ProjectRow
                key={project.id}
                project={project}
                first={index === 0}
                onAction={runRowAction}
              />
            ))}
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
    </div>
  );
}

/** 单行工程：封面 + 标题/摘要 + 迷你产线 + 语境化按钮；整行可点进入，按钮阻止冒泡 */
function ProjectRow({
  project,
  first,
  onAction,
}: {
  project: ProjectSummary;
  first: boolean;
  onAction: (project: ProjectSummary, status: ProjectRowStatus) => void;
}) {
  const status = useProjectAnalyzing(project);
  const [acting, setActing] = useState(false);
  const primary = status.action !== 'queue';

  const handleAction = async () => {
    if (acting) return;
    setActing(true);
    try {
      onAction(project, status);
    } finally {
      // 打开工程即跳页；若打开失败，本行按钮应恢复可点
      setActing(false);
    }
  };

  return (
    <div
      className={`u-project-row group grid w-full grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-base px-base py-snug ${
        first ? '' : 'border-t border-border-subtle/70'
      }`}
      data-testid="project-row"
      data-action={status.action}
    >
      <ProjectThumb project={project} />
      <button
        type="button"
        onClick={() => onAction(project, status)}
        title={`${project.title}\n${project.sourceDir}`}
        className="flex min-w-0 flex-col gap-micro text-left u-focus focus-visible:outline-none"
      >
        <span className="flex items-center gap-snug">
          <span className="truncate text-h3 font-semibold text-text-primary">{project.title}</span>
          {status.analyzing ? (
            <span
              data-testid="project-badge-running"
              className="inline-flex shrink-0 items-center gap-micro rounded-full border border-brand-primary/40 bg-brand-primary/10 px-micro py-[1px] text-micro font-medium text-brand-primary"
            >
              分析中
            </span>
          ) : null}
        </span>
        <span className="flex flex-wrap items-center gap-tight text-body-sm text-text-secondary">
          <span className="u-num">{canvasText(project)}</span>
          <span aria-hidden="true" className="text-text-muted">·</span>
          <span className="u-num">{openedText(project)}</span>
        </span>
      </button>
      <ProjectMiniPipeline status={status} />
      <span className="flex shrink-0 items-center gap-snug">
        <button
          type="button"
          onClick={() => void handleAction()}
          disabled={acting}
          data-testid={`project-action-${status.action}`}
          aria-label={`${project.title}：${status.actionLabel}`}
          className={`ui-btn ${ACTION_TONE[status.action]} ui-btn--md u-press u-focus`}
        >
          {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : primary ? <Play className="h-4 w-4" /> : null}
          {status.actionLabel}
        </button>
        <button
          type="button"
          onClick={() => onAction(project, status)}
          aria-label={`打开工程 ${project.title}`}
          className="flex h-8 w-8 items-center justify-center rounded-sm text-text-muted u-t-hover hover:bg-surface-elevated hover:text-brand-primary u-focus"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
