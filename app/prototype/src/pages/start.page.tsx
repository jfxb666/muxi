import { useEffect, useRef, useState } from 'react';
import { AppTopbar } from '@components/app-topbar';
import { RingProgress } from '@components/motion';
import { navigateTo } from '../core/navigation';
import { TemplateOverlay } from '../components/template-overlay';
import { TemplateImport } from '../components/template-import';
import { SnapshotPanel } from '../components/snapshot-panel';
import {
  ANCHOR_LABEL,
  MODE_LABEL,
  ORIENTATION_LABEL,
  pairTemplate,
  templatesByOrientation,
  templateElementCount,
  useStartStore,
} from '../stores/start.store';
import {
  FolderOpen,
  PlayCircle,
  LibraryBig,
  Settings,
  CircleHelp,
  Clapperboard,
  Mic,
  CalendarDays,
  X,
  ArrowRight,
  Clock,
  LayoutTemplate,
  Trash2,
  Pencil,
  Lock,
  ChevronRight,
  UploadCloud,
  FileClock,
  RefreshCw,
} from 'lucide-react';
import { Toast } from '../components/ui/toast';

/** 五个入口卡片：main=true 的那张用琥珀边框强调主路径 */
type EntryKey = 'new' | 'resume' | 'library' | 'settings' | 'help';

interface EntryCard {
  key: EntryKey;
  title: string;
  desc: string;
  icon: typeof FolderOpen;
  main?: boolean;
}

const ENTRIES: EntryCard[] = [
  {
    key: 'new',
    title: '新建项目',
    desc: '选择一部新短剧素材，从头开始切片',
    icon: FolderOpen,
    main: true,
  },
  {
    key: 'resume',
    title: '继续上次项目',
    desc: '继续 真假千金归来 · 已理解 12/50 集',
    icon: PlayCircle,
  },
  {
    key: 'library',
    title: '片尾素材库',
    desc: '管理全局片尾素材，各项目共用',
    icon: LibraryBig,
  },
  {
    key: 'settings',
    title: '设置',
    desc: 'AI 模型、输出目录与分配偏好',
    icon: Settings,
  },
  {
    key: 'help',
    title: '帮助',
    desc: '快速上手与常见问题',
    icon: CircleHelp,
  },
];

const UPCOMING = [
  {
    key: 'drama-pick',
    title: '漫剧选剧助手',
    desc: '按题材热度自动推荐可切片剧目',
    icon: Clapperboard,
  },
  {
    key: 'auto-voice',
    title: '自动解说配音',
    desc: '一键生成旁白解说与配音轨',
    icon: Mic,
  },
  {
    key: 'publish-calendar',
    title: '多平台发布日历',
    desc: '按平台节奏规划发布排期',
    icon: CalendarDays,
  },
];

const HELP_STEPS = [
  '导入素材并确认画布尺寸与版权',
  '让 AI 通读全集并理解选点',
  '剪辑排片与片尾分配',
  '生成剪映草稿',
];

export default function StartPage() {
  const isHelpOpen = useStartStore((s) => s.isHelpOpen);
  const toastMessage = useStartStore((s) => s.toastMessage);
  const toggleHelp = useStartStore((s) => s.toggleHelp);
  const showToast = useStartStore((s) => s.showToast);
  const hasLastProject = useStartStore((s) => s.hasLastProject);
  const newGlowKey = useStartStore((s) => s.newGlowKey);
  const triggerNewGlow = useStartStore((s) => s.triggerNewGlow);

  const projects = useStartStore((s) => s.projects);
  const templates = useStartStore((s) => s.templates);
  const isTemplateOpen = useStartStore((s) => s.isTemplateOpen);
  const previewTemplateId = useStartStore((s) => s.previewTemplateId);
  const previewOrientation = useStartStore((s) => s.previewOrientation);
  const setPreviewOrientation = useStartStore((s) => s.setPreviewOrientation);
  const canvasOrientation = useStartStore((s) => s.canvasOrientation);
  const setCanvasOrientation = useStartStore((s) => s.setCanvasOrientation);
  const isTemplateImportOpen = useStartStore((s) => s.isTemplateImportOpen);
  const setTemplateImportOpen = useStartStore((s) => s.setTemplateImportOpen);
  const setTemplateOpen = useStartStore((s) => s.setTemplateOpen);
  const setPreviewTemplate = useStartStore((s) => s.setPreviewTemplate);
  const applyTemplate = useStartStore((s) => s.applyTemplate);
  const renameTemplate = useStartStore((s) => s.renameTemplate);
  const removeTemplate = useStartStore((s) => s.removeTemplate);
  const openProject = useStartStore((s) => s.openProject);
  const duplicateProject = useStartStore((s) => s.duplicateProject);
  const removeProject = useStartStore((s) => s.removeProject);

  const lastProject = projects[0];
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [pendingTemplateDelete, setPendingTemplateDelete] = useState<string | null>(null);
  const [renamingTemplateId, setRenamingTemplateId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [snapshotProject, setSnapshotProject] = useState<{ id: string; title: string } | null>(null);

  const previewTemplate = templates.find((t) => t.id === previewTemplateId) ?? null;
  /** 预览层切画幅 = 切到同 family 的另一套模板，不是把它旋转 */
  const shownTemplate = previewTemplate ? pairTemplate(templates, previewTemplate, previewOrientation) : null;
  const visibleTemplates = templatesByOrientation(templates, canvasOrientation);

  // 即将上线卡片的本地轻提示：同一时刻只允许一条，3 秒后自动收起
  const [upcomingToastKey, setUpcomingToastKey] = useState<string | null>(null);
  const upcomingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (upcomingTimer.current) clearTimeout(upcomingTimer.current);
    };
  }, []);

  const showUpcoming = (key: string) => {
    if (upcomingTimer.current) clearTimeout(upcomingTimer.current);
    setUpcomingToastKey(key);
    upcomingTimer.current = setTimeout(() => {
      setUpcomingToastKey(null);
      upcomingTimer.current = null;
    }, 3000);
  };

  const go = (page: string) => {
    navigateTo(page);
  };

  const handleEntry = (key: EntryKey) => {
    if (key === 'new') {
      triggerNewGlow();
      go('import');
    }
    if (key === 'resume') {
      if (hasLastProject && lastProject) {
        openProject(lastProject.id);
        go('understand');
      } else {
        showToast('暂无上次项目');
      }
    }
    if (key === 'library') go('library');
    if (key === 'settings') go('settings');
    if (key === 'help') toggleHelp();
  };

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans select-none u-page-in">
      <AppTopbar title="开始" subtitle="短剧切片工作台" />

      <main className="layout-safe flex-1 flex flex-col p-base gap-comfortable">
        <div className="layout-content flex flex-col gap-comfortable">
          {/* ---- 页面标题：全站唯一 29px 档，只出现在落地页 ---- */}
          <header className="flex flex-col gap-micro">
            <h1 className="text-h1 font-semibold tracking-tight text-text-primary">从素材到 15 条，一个工作台走完</h1>
            <p className="text-caption text-text-secondary">
              导入 · 理解 · 切片 · 验收，切点可回跳、过程可复现。先从这里新建一个项目。
            </p>
          </header>

          {/* ---- 区块 A：五个入口 ---- */}
          <section className="flex flex-col gap-snug">
            <div className="flex items-baseline justify-between gap-base border-b border-border-subtle pb-tight">
              <h2 className="font-semibold text-h3 text-text-primary tracking-tight">项目入口</h2>
              <button
                type="button"
                onClick={() => setTemplateOpen(true)}
                className="flex items-center gap-micro text-caption text-text-secondary hover:text-brand-primary u-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded px-micro py-micro"
              >
                <LayoutTemplate className="w-3.5 h-3.5" />
                模板库
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-base">
              {ENTRIES.map((entry) => {
                const Icon = entry.icon;
                const isNewGlowCard = entry.key === 'new';
                const isResumeCard = entry.key === 'resume';
                return (
                  <button
                    key={isNewGlowCard ? `new-${newGlowKey}` : entry.key}
                    type="button"
                    onClick={() => handleEntry(entry.key)}
                    className={`group u-card-hover u-press u-press-soft border rounded-xl flex flex-col gap-snug text-left shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base ${
                      entry.main
                        ? 'lg:col-span-2 p-comfortable bg-gradient-to-br from-brand-primary/[0.10] via-surface-raised to-surface-raised'
                        : 'p-base bg-surface-raised'
                    } ${isNewGlowCard && newGlowKey > 0 ? 'u-glow-once ' : ''}${
                      isResumeCard && !hasLastProject
                        ? 'opacity-50 cursor-not-allowed '
                        : ''
                    }${
                      entry.main
                        ? 'border-brand-primary/60 hover:border-brand-primary'
                        : 'border-border-subtle hover:border-brand-primary/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-snug">
                      <div className="u-icon-pop w-9 h-9 rounded-lg bg-brand-primary/15 text-brand-primary flex items-center justify-center">
                        <Icon className="w-4 h-4" />
                      </div>
                      {entry.main ? (
                        <span className="px-micro py-micro rounded bg-brand-primary/15 text-brand-primary border border-brand-primary/30 text-caption font-medium">
                          推荐
                        </span>
                      ) : isResumeCard ? (
                        hasLastProject ? (
                          <span className="flex items-center gap-micro">
                            <Clock className="w-3 h-3 text-text-muted" />
                            <span className="text-caption text-text-muted u-num">
                              {lastProject?.lastOpened ?? '2 小时前'}
                            </span>
                          </span>
                        ) : (
                          <span className="text-caption text-text-muted">
                            暂无上次项目
                          </span>
                        )
                      ) : (
                        <ArrowRight className="w-4 h-4 text-text-muted opacity-0 group-hover:opacity-100 transition-opacity" />
                      )}
                    </div>
                    {isResumeCard && hasLastProject ? (
                      <div className="flex items-center justify-between gap-snug">
                        <div className="flex flex-col gap-micro">
                          <span className="font-semibold text-body text-text-primary">
                            {entry.title}
                          </span>
                          <span className="text-caption leading-snug text-text-secondary">
                            {`继续《${lastProject?.title ?? '夜色沉溺'}》· 已理解 ${
                              lastProject?.understood ?? 12
                            }/${lastProject?.totalEpisodes ?? 50} 集`}
                          </span>
                        </div>
                        <RingProgress
                          percent={
                            lastProject
                              ? Math.round((lastProject.understood / lastProject.totalEpisodes) * 100)
                              : 24
                          }
                          size={24}
                          strokeWidth={2}
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col gap-micro">
                        <span className={`font-semibold text-text-primary ${entry.main ? 'text-h3' : 'text-body'}`}>
                          {entry.title}
                        </span>
                        <span className="text-caption leading-snug text-text-secondary">
                          {entry.desc}
                        </span>
                        {entry.main && (
                          <span className="ui-btn ui-btn--primary ui-btn--md mt-micro self-start">
                            新建项目
                            <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* ---- 区块 A2：项目库（「继续上次项目」背后的列表） ---- */}
          <section className="flex flex-col gap-snug">
            <div className="flex items-baseline justify-between gap-base border-b border-border-subtle pb-tight">
              <h2 className="font-semibold text-h3 text-text-primary tracking-tight">
                项目库
              </h2>
              <span className="text-caption text-text-muted u-num">
                共 {projects.length} 个项目 · 最近打开在前 · 复制为新项目 = 参数 / 素材引用 / 模板，不含已排好的切点
              </span>
            </div>

            {projects.length === 0 ? (
              <div className="bg-surface-raised border border-border-subtle rounded-xl p-base flex flex-col gap-snug">
                <span className="text-body text-text-secondary">项目库还是空的。</span>
                <span className="text-caption text-text-muted">
                  点上方「新建项目」把一部剧的 mp4 放进来，这里会出现历史项目。
                </span>
              </div>
            ) : (
              <div className="bg-surface-raised border border-border-subtle rounded-xl overflow-hidden">
                <div className="grid grid-cols-[minmax(0,1.5fr)_110px_90px_88px_250px] gap-snug px-base py-micro text-caption text-text-muted border-b border-border-subtle bg-surface-elevated/40">
                  <span>剧名 / 模板版本</span>
                  <span>最后打开</span>
                  <span className="u-num">条数</span>
                  <span>状态</span>
                  <span className="text-right">操作</span>
                </div>
                {projects.map((p, idx) => (
                  <div
                    key={p.id}
                    className="u-row-in grid grid-cols-[minmax(0,1.5fr)_110px_90px_88px_250px] gap-snug px-base py-tight items-center border-b border-border-subtle last:border-b-0 hover:bg-surface-elevated/60 transition-colors"
                    style={{ animationDelay: `${idx * 30}ms` }}
                  >
                    <span className="flex flex-col gap-micro min-w-0">
                      <span className="text-caption font-medium text-text-primary truncate">
                        《{p.title}》
                      </span>
                      <span className="flex items-center gap-micro text-micro text-text-muted flex-wrap">
                        <span className="px-micro rounded border border-border-subtle">
                          {ORIENTATION_LABEL[p.orientation ?? 'landscape']}
                        </span>
                        <span className="font-mono">切点表 {p.cutTableVersion ?? 'v1'}</span>
                        <span className="text-border-strong">·</span>
                        <span className="font-mono">快照 {p.snapshotCount ?? 0}</span>
                      </span>
                    </span>
                    <span className="text-caption text-text-muted u-num">
                      {p.lastOpened}
                    </span>
                    <span className="text-caption text-text-secondary u-num">
                      {p.cuts} 条
                    </span>
                    <span>
                      <span
                        className={`px-micro py-micro rounded text-caption border ${
                          p.status === '已出稿'
                            ? 'text-status-success border-status-success/30 bg-status-success/10'
                            : 'text-brand-primary border-brand-primary/30 bg-brand-primary/10'
                        }`}
                      >
                        {p.status}
                      </span>
                    </span>
                    <span className="flex items-center justify-end gap-micro">
                      {pendingDelete === p.id ? (
                        <>
                          <span className="text-caption text-status-error">确认删除？</span>
                          <button
                            type="button"
                            onClick={() => {
                              removeProject(p.id);
                              setPendingDelete(null);
                            }}
                            className="text-caption px-micro py-micro rounded text-status-error hover:bg-status-error/10 transition-colors"
                          >
                            删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(null)}
                            className="text-caption px-micro py-micro rounded text-text-secondary hover:bg-surface-elevated transition-colors"
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              openProject(p.id);
                              go('understand');
                            }}
                            className="text-caption px-micro py-micro rounded text-text-secondary hover:text-brand-primary hover:bg-surface-elevated transition-colors"
                          >
                            打开
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateProject(p.id)}
                            title="复制项目参数、素材引用与模板选择；不复制已排好的切点，草稿名加「副本」"
                            className="text-caption px-micro py-micro rounded text-text-secondary hover:text-brand-primary hover:bg-surface-elevated transition-colors"
                          >
                            复制
                          </button>
                          <button
                            type="button"
                            onClick={() => setSnapshotProject({ id: p.id, title: p.title })}
                            title="查看切点表版本与历史明文快照，基于某个版本整份重建（不覆盖旧草稿）"
                            className="text-caption px-micro py-micro rounded text-brand-primary hover:bg-brand-primary/10 transition-colors flex items-center gap-micro"
                          >
                            <RefreshCw className="w-3 h-3" />
                            重建
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(p.id)}
                            className="text-caption px-micro py-micro rounded text-status-error/80 hover:text-status-error hover:bg-status-error/10 transition-colors"
                          >
                            删除
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* ---- 区块 B：帮助面板（默认收起） ---- */}
          {isHelpOpen && (
            <section className="bg-surface-raised border border-border-subtle rounded-xl p-base space-y-snug shadow-sm">
              <div className="u-rise-in flex items-center justify-between gap-base">
                <h2 className="font-semibold text-h3 text-text-primary">快速上手（4 步）</h2>
                <button
                  type="button"
                  onClick={() => toggleHelp(false)}
                  className="w-6 h-6 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
                  title="收起帮助"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <ol className="flex flex-col gap-snug">
                {HELP_STEPS.map((step, idx) => (
                  <li
                    key={step}
                    className="u-row-in flex gap-snug items-start"
                    style={{ animationDelay: `${idx * 30}ms` }}
                  >
                    <span className="w-5 h-5 shrink-0 rounded-full bg-brand-primary/15 text-brand-primary text-caption font-semibold flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <span className="text-caption text-text-secondary leading-relaxed">
                      {step}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* ---- 区块 C：即将上线 ---- */}
          <section className="flex flex-col gap-snug">
            <div className="flex items-baseline justify-between gap-base border-b border-border-subtle pb-tight">
              <h2 className="font-semibold text-h3 text-text-primary tracking-tight">即将上线</h2>
              <span className="text-caption text-text-muted">规划中的能力</span>
            </div>

            <div className="grid grid-cols-3 gap-base">
              {UPCOMING.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.key} className="flex flex-col gap-micro">
                    <button
                      type="button"
                      onClick={() => showUpcoming(item.key)}
                      className="relative w-full bg-surface-raised/50 border border-dashed border-border-subtle rounded-xl p-base flex flex-col gap-snug opacity-70 cursor-pointer text-left transition-colors hover:bg-surface-raised hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                    >
                      <span className="absolute top-micro right-micro px-micro py-micro text-caption rounded bg-surface-elevated text-text-muted border border-border-subtle">
                        待开发
                      </span>
                      <div className="w-9 h-9 rounded-lg bg-surface-elevated text-text-secondary flex items-center justify-center border border-border-subtle">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex flex-col gap-micro">
                        <span className="font-semibold text-body text-text-secondary">{item.title}</span>
                        <span className="text-caption text-text-muted leading-snug">{item.desc}</span>
                      </div>
                    </button>
                    {upcomingToastKey === item.key && (
                      <div className="u-rise-in mt-micro px-snug py-micro rounded-md bg-status-warning/10 border border-status-warning/30 text-status-warning text-caption flex items-center gap-tight">
                        <span>该功能开发中</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </main>

      {/* ---- 模板库抽屉（页内模块，不占路由） ---- */}
      {isTemplateOpen && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="u-overlay-in absolute inset-0 bg-black/55"
            onClick={() => setTemplateOpen(false)}
          />
          <aside className="u-drawer-in relative w-[520px] max-w-[92vw] h-full bg-surface-raised border-l border-border-subtle flex flex-col">
            <div className="flex items-center justify-between px-base py-snug border-b border-border-subtle">
              <div className="flex flex-col gap-micro">
                <span className="font-semibold text-body text-text-primary flex items-center gap-micro">
                  <LayoutTemplate className="w-4 h-4 text-brand-primary" />
                  模板库
                </span>
                <span className="text-caption text-text-muted">
                  只读资产 · 只换剧名 · 正片全程常驻 · 片尾不叠 · 不含条数/时长档/比例
                </span>
              </div>
              <div className="flex items-center gap-micro shrink-0">
                <button
                  type="button"
                  onClick={() => setTemplateImportOpen(true)}
                  className="u-press px-snug py-micro rounded-md bg-brand-primary text-text-inverse text-caption font-semibold hover:brightness-110 transition-all flex items-center gap-micro"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  导入模板
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateOpen(false)}
                  className="w-7 h-7 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
                  title="关闭模板库"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 画幅筛选：横竖是两套独立模板，只列当前画幅 */}
            <div className="px-base py-tight border-b border-border-subtle flex items-center gap-micro shrink-0">
              <span className="text-micro text-text-muted mr-micro">新建项目画幅</span>
              {(['landscape', 'portrait'] as const).map((o) => {
                const count = templatesByOrientation(templates, o).length;
                return (
                  <button
                    key={o}
                    type="button"
                    onClick={() => setCanvasOrientation(o)}
                    className={`u-press px-snug py-micro rounded-md border text-caption transition-colors flex items-center gap-micro ${
                      canvasOrientation === o
                        ? 'border-brand-primary text-brand-primary bg-brand-primary/10'
                        : 'border-border-subtle text-text-muted hover:text-text-primary'
                    }`}
                  >
                    {ORIENTATION_LABEL[o]}
                    <span className="font-mono text-micro">{count}</span>
                  </button>
                );
              })}
              <span className="ml-auto text-micro text-text-muted">只列本画幅 · 不跨画幅降级</span>
            </div>

            <div className="flex-1 overflow-y-auto p-base flex flex-col gap-snug">
              {visibleTemplates.length === 0 && (
                <div className="u-rise-in rounded-lg border border-dashed border-border-subtle bg-surface-base/60 p-base flex flex-col items-center gap-snug text-center">
                  <LayoutTemplate className="w-6 h-6 text-text-muted" />
                  <span className="text-caption font-semibold text-text-primary">
                    当前画幅暂无模板（{ORIENTATION_LABEL[canvasOrientation]}）
                  </span>
                  <span className="text-micro text-text-muted leading-relaxed max-w-[320px]">
                    横屏和竖屏是两套独立模板，元素构成不同，不会拿另一方向的模板旋转凑数。
                  </span>
                  <button
                    type="button"
                    onClick={() => setTemplateImportOpen(true)}
                    className="px-snug py-micro rounded-md bg-brand-primary text-text-inverse text-caption font-semibold hover:brightness-110 transition-all"
                  >
                    导入{canvasOrientation === 'landscape' ? '横屏' : '竖屏'}模板
                  </button>
                </div>
              )}
              {visibleTemplates.map((t) => (
                <div
                  key={t.id}
                  className="u-card-hover u-press-soft bg-surface-base border border-border-subtle rounded-lg overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewTemplate(t.id)}
                    className="text-left flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                  >
                    <div
                      className={`relative shrink-0 border-r border-border-subtle ${
                        t.orientation === 'portrait' ? 'w-[104px]' : 'w-[184px]'
                      }`}
                    >
                      {t.thumbUrl ? (
                        <div className={`w-full ${t.orientation === 'portrait' ? 'aspect-[9/16]' : 'aspect-video'} bg-[hsl(20_10%_12%)]`}>
                          <img src={t.thumbUrl} alt={`${t.name} 合成预览`} className="w-full h-full object-contain" />
                        </div>
                      ) : (
                        <TemplateOverlay elements={t.elements} orientation={t.orientation} />
                      )}
                      <span className="absolute top-micro left-micro text-micro px-micro py-micro rounded bg-black/60 border border-white/15 text-text-primary">
                        {t.orientation === 'landscape' ? '横屏' : '竖屏'}
                      </span>
                      <span className="absolute bottom-micro left-micro text-micro px-micro py-micro rounded bg-black/60 border border-white/15 text-text-muted">
                        {MODE_LABEL[t.mode]}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0 p-snug flex flex-col gap-micro">
                      <div className="flex items-center justify-between gap-tight">
                        <span className="text-caption font-semibold text-text-primary truncate">
                          {t.name}
                        </span>
                        <span className="text-micro text-text-muted u-num shrink-0">
                          引用 {t.refCount} 次
                        </span>
                      </div>
                      <div className="flex items-center gap-micro text-micro text-text-muted">
                        <span className="u-num">{ORIENTATION_LABEL[t.orientation]}</span>
                        <span className="text-border-strong">·</span>
                        <span className="u-num">{templateElementCount(t)} 个元素</span>
                        <span className="text-border-strong">·</span>
                        <span className="font-mono">{t.version}</span>
                      </div>
                      <span className="text-micro text-text-muted leading-snug line-clamp-2">
                        {t.elements
                          .map((el) => (el.bindTitle ? '剧名' : el.label))
                          .join(' / ')}
                      </span>
                      <span className="text-micro text-text-muted leading-snug">
                        {t.source.kind === 'builtin'
                          ? '内置版式'
                          : `${t.source.kind === 'video' ? '视频' : '图片'}导入 · ${t.source.width}×${t.source.height}${
                              t.source.matted ? ` · 抠底阈值 ${t.source.matteThreshold}` : ' · 自带 alpha'
                            }`}
                      </span>
                    </div>
                  </button>

                  <div className="px-snug pb-snug flex items-center justify-between gap-micro border-t border-border-subtle pt-micro">
                    {renamingTemplateId === t.id ? (
                      <input
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (renameDraft.trim()) renameTemplate(t.id, renameDraft.trim());
                            setRenamingTemplateId(null);
                          }
                          if (e.key === 'Escape') setRenamingTemplateId(null);
                        }}
                        onBlur={() => setRenamingTemplateId(null)}
                        className="flex-1 min-w-0 bg-surface-elevated border border-border-strong rounded px-micro py-micro text-caption text-text-primary focus:outline-none focus:border-brand-primary"
                      />
                    ) : pendingTemplateDelete === t.id ? (
                      <div className="flex items-center gap-micro flex-wrap">
                        <span className="text-caption text-status-error">
                          {t.refCount > 0
                            ? `已被 ${t.refCount} 个项目引用，删除后这些项目保留画面层但不再随模板更新。`
                            : '尚未被引用，确认删除？'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            removeTemplate(t.id);
                            setPendingTemplateDelete(null);
                          }}
                          className="text-caption px-micro py-micro rounded text-status-error hover:bg-status-error/10"
                        >
                          确认
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingTemplateDelete(null)}
                          className="text-caption px-micro py-micro rounded text-text-secondary hover:bg-surface-elevated"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-micro">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingTemplateId(t.id);
                              setRenameDraft(t.name);
                            }}
                            className="text-caption px-micro py-micro rounded text-text-muted hover:text-brand-primary hover:bg-surface-elevated transition-colors"
                            title="重命名"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingTemplateDelete(t.id)}
                            className="text-caption px-micro py-micro rounded text-text-muted hover:text-status-error hover:bg-status-error/10 transition-colors"
                            title="删除模板"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="flex items-center gap-micro">
                          <button
                            type="button"
                            onClick={() => setPreviewTemplate(t.id)}
                            className="text-caption font-medium text-text-muted hover:text-brand-primary hover:underline"
                          >
                            预览
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCanvasOrientation(t.orientation);
                              applyTemplate(t.id);
                              go('import');
                            }}
                            className="text-caption font-medium text-brand-primary hover:underline"
                          >
                            用此模板新建项目
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}

      {/* ---- 模板预览层：样例画面 + 真实百分比坐标 ---- */}
      {previewTemplate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-base">
          <div
            className="u-overlay-in absolute inset-0 bg-black/55"
            onClick={() => setPreviewTemplate(null)}
          />
          <div className="u-scale-in relative w-[820px] max-w-[94vw] max-h-[88vh] overflow-y-auto bg-surface-raised border border-border-subtle rounded-xl shadow-xl flex flex-col">
            <div className="flex items-start justify-between gap-base p-base border-b border-border-subtle">
              <div className="flex flex-col gap-micro">
                <span className="flex items-center gap-tight">
                  <span className="font-semibold text-body text-text-primary">
                    {shownTemplate?.name ?? `${ORIENTATION_LABEL[previewOrientation]}暂无模板`}
                  </span>
                  <span
                    className={`text-micro px-micro py-micro rounded border ${
                      shownTemplate?.mode === 'locked'
                        ? 'border-status-warning/40 text-status-warning'
                        : 'border-brand-primary/40 text-brand-primary'
                    }`}
                  >
                    {shownTemplate ? MODE_LABEL[shownTemplate.mode] : '—'}
                  </span>
                </span>
                <span className="text-caption text-text-muted u-num">
                  {shownTemplate
                    ? `${shownTemplate.version} · ${templateElementCount(shownTemplate)} 个元素 · 已引用 ${shownTemplate.refCount} 次`
                    : '横竖是两套独立模板，互不通用'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="w-7 h-7 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-base grid grid-cols-[1.15fr_1fr] gap-base">
              <div className="flex flex-col gap-snug min-w-0">
                <div className="flex items-center gap-micro">
                  {(['landscape', 'portrait'] as const).map((orientation) => (
                    <button
                      key={orientation}
                      type="button"
                      onClick={() => setPreviewOrientation(orientation)}
                      className={`u-press px-snug py-micro rounded-md text-caption border transition-colors ${
                        previewOrientation === orientation
                          ? 'border-brand-primary text-brand-primary bg-brand-primary/10'
                          : 'border-border-subtle text-text-muted hover:text-text-primary'
                      }`}
                    >
                      {orientation === 'landscape' ? '横屏 16:9' : '竖屏 9:16'}
                      <span className="ml-micro font-mono text-micro">
                        {pairTemplate(templates, previewTemplate, orientation)?.elements.length ?? 0}
                      </span>
                    </button>
                  ))}
                </div>
                <span className="text-micro text-text-muted leading-relaxed -mt-micro">
                  切换画幅 = 查看同系列的另一套独立模板（元素构成不同），不是旋转当前模板。
                </span>
                <div className="border border-border-subtle rounded-lg overflow-hidden">
                  {shownTemplate && (
                    <TemplateOverlay
                      elements={shownTemplate.elements}
                      orientation={shownTemplate.orientation}
                      showEndingHint
                      showSubtitleZone
                      className={shownTemplate.orientation === 'portrait' ? 'max-w-[240px] mx-auto' : ''}
                    />
                  )}
                </div>
                <span className="text-micro text-text-muted leading-relaxed">
                  作用范围：正片 0 秒至片尾前全程常驻；片尾视频自带「下集更精彩」，不叠加任何模板元素。
                </span>
                <span className="text-micro text-text-muted leading-relaxed">
                  模板不含条数、时长档、画面比例、片尾分配、命名规则——这些在新建项目时作为参数给。
                </span>
                <span className="text-micro text-red-300/80 leading-relaxed">
                  红色虚线为原片自带烧录字幕区（y78–95%），模板元素不得进入，越界会标红。
                </span>
              </div>

              <div className="flex flex-col gap-micro min-w-0">
                <span className="text-caption font-semibold text-text-primary">
                  元素清单
                  {shownTemplate ? `（${ORIENTATION_LABEL[shownTemplate.orientation]} · ${shownTemplate.elements.length} 个）` : ''}
                </span>
                <div className="flex flex-col gap-micro max-h-[330px] overflow-y-auto">
                  {shownTemplate?.elements.length === 0 && (
                    <span className="text-micro text-text-muted">该版式暂无元素。</span>
                  )}
                  {shownTemplate?.elements.map((el, i) => (
                    <div
                      key={el.id}
                      className="u-stagger-in rounded-md border border-border-subtle bg-surface-base px-snug py-micro flex flex-col gap-micro"
                      style={{ animationDelay: `${i * 20}ms` }}
                    >
                      <span className="flex items-center justify-between gap-base">
                        <span className="text-micro font-semibold text-text-primary truncate">
                          {el.label}
                          {el.bindTitle && (
                            <span className="ml-micro text-micro px-micro rounded bg-brand-primary/15 text-brand-primary">
                              剧名变量
                            </span>
                          )}
                        </span>
                        <span className="text-micro font-mono text-text-muted shrink-0">
                          {el.kind === 'text' ? '文本' : '图片'} · {el.vertical ? '竖排' : ANCHOR_LABEL[el.anchor]} · 坐标只读
                        </span>
                      </span>
                      {el.kind === 'text' ? (
                        <span className="text-micro font-mono text-text-muted truncate">
                          {el.fontFamily} · {el.fontSize}px · {el.weight} · {el.color} · 透明度 {Math.round(el.opacity * 100)}%
                          {el.stroke.enabled ? ' · 描边' : ''}
                          {el.shadow.enabled ? ' · 阴影' : ''}
                          {el.background.enabled ? ' · 底衬' : ''}
                        </span>
                      ) : (
                        <span className="text-micro font-mono text-text-muted truncate">
                          宽度 {el.imageWidth ?? 12}% × {el.imageHeight ?? 12}% · 透明度 {Math.round(el.opacity * 100)}%
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                <div className="mt-micro flex items-start gap-micro text-micro text-text-muted leading-relaxed">
                  {shownTemplate?.mode === 'locked' ? (
                    <Lock className="w-3 h-3 mt-micro shrink-0" />
                  ) : (
                    <Pencil className="w-3 h-3 mt-micro shrink-0" />
                  )}
                  {shownTemplate?.mode === 'locked'
                    ? '锁定版：套用后只能换剧名，其余位置与样式全部焊死。'
                    : '可编辑版：进剪映是文本层，可改文字内容与字体，位置与样式仍锁定。'}
                </div>
              </div>
            </div>

            <div className="p-base pt-0 flex items-center justify-between gap-tight">
              <span className="text-micro text-text-muted flex items-center gap-micro">
                <Lock className="w-3 h-3" />
                模板是只读资产，没有编辑坐标 / 改字号颜色的入口
              </span>
              <div className="flex items-center gap-tight">
                <button
                  type="button"
                  onClick={() => setPreviewTemplate(null)}
                  className="px-base py-tight rounded-md border border-border-strong text-caption text-text-secondary hover:bg-surface-elevated transition-colors"
                >
                  关闭
                </button>
                <button
                  type="button"
                  disabled={!shownTemplate}
                  onClick={() => {
                    if (!shownTemplate) return;
                    setCanvasOrientation(shownTemplate.orientation);
                    applyTemplate(shownTemplate.id);
                    go('import');
                  }}
                  className={`u-glow-once px-base py-tight rounded-md text-caption font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                    shownTemplate
                      ? 'bg-brand-primary text-text-inverse hover:brightness-110'
                      : 'bg-surface-elevated text-text-muted border border-border-subtle opacity-60 cursor-not-allowed'
                  }`}
                >
                  用此模板新建项目
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---- 模板导入（页内弹层） ---- */}
      {isTemplateImportOpen && <TemplateImport />}

      {/* ---- 快照与重建（页内弹层） ---- */}
      {snapshotProject && (
        <SnapshotPanel
          projectId={snapshotProject.id}
          projectTitle={snapshotProject.title}
          onClose={() => setSnapshotProject(null)}
        />
      )}

      <div className="text-center text-caption text-text-muted py-snug">
        v1.5.0-desktop · 本地离线运行，素材不上传公网
      </div>

      {/* ---- 页面内轻提示（全局统一 toast） ---- */}
      <Toast message={toastMessage ?? ''} />
    </div>
  );
}
