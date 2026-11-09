import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AppTopbar } from '@components/app-topbar';
import { RingProgress } from '@components/motion';
import { navigateTo } from '../core/navigation';
import { TemplateImport } from '../components/template-import';
import { SnapshotPanel } from '../components/snapshot-panel';
import { desktop } from '../desktop/bridge';
import { ORIENTATION_LABEL, useStartStore } from '../stores/start.store';
import { EmptyState } from '../components/ui/empty-state';
import { PathText } from '../components/ui/path-text';
import { useUiMotionPresets } from '../components/ui/motion';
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
  ChevronRight,
  RefreshCw,
  FileVideo,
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
    desc: '回到最近一次打开的项目，接着理解与切片',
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

const templateFileName = (path: string) => path.replace(/\\/g, '/').split('/').pop() ?? path;

export default function StartPage() {
  const motionPresets = useUiMotionPresets();
  const isHelpOpen = useStartStore((s) => s.isHelpOpen);
  const toastMessage = useStartStore((s) => s.toastMessage);
  const toggleHelp = useStartStore((s) => s.toggleHelp);
  const showToast = useStartStore((s) => s.showToast);
  const hasLastProject = useStartStore((s) => s.hasLastProject);
  const newGlowKey = useStartStore((s) => s.newGlowKey);
  const triggerNewGlow = useStartStore((s) => s.triggerNewGlow);

  const projects = useStartStore((s) => s.projects);
  const isTemplateOpen = useStartStore((s) => s.isTemplateOpen);
  const isTemplateImportOpen = useStartStore((s) => s.isTemplateImportOpen);
  const setTemplateImportOpen = useStartStore((s) => s.setTemplateImportOpen);
  const setTemplateOpen = useStartStore((s) => s.setTemplateOpen);
  const openProject = useStartStore((s) => s.openProject);
  const duplicateProject = useStartStore((s) => s.duplicateProject);
  const removeProject = useStartStore((s) => s.removeProject);

  const lastProject = projects[0];
  /** 「继续上次项目」只在项目行真实存在时展示进度；hasLastProject 为真但项目库为空也如实显示「暂无上次项目」，不造回退数据 */
  const resumeProject = hasLastProject ? lastProject : undefined;
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [snapshotProject, setSnapshotProject] = useState<{ id: string; title: string } | null>(null);

  /** 模板区真实状态：读 config.template.video（有 = 产线将叠加此模板，无 = 未设置） */
  const [templateVideo, setTemplateVideo] = useState('');

  // 即将上线卡片的本地轻提示：同一时刻只允许一条，3 秒后自动收起
  const [upcomingToastKey, setUpcomingToastKey] = useState<string | null>(null);
  const upcomingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (upcomingTimer.current) clearTimeout(upcomingTimer.current);
    };
  }, []);

  // 模板抽屉每次打开时读一次 config，如实反映 template.video（导入弹层写回后重开即见新值）
  useEffect(() => {
    if (!isTemplateOpen || !desktop?.getConfig) return undefined;
    let alive = true;
    desktop
      .getConfig()
      .then((cfg) => {
        if (alive) setTemplateVideo(cfg.template?.video ?? '');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isTemplateOpen]);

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
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans select-none ">
      <AppTopbar title="开始" subtitle="MUXI 工作台" />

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
              <h2 className="font-semibold text-body-lg text-text-primary tracking-tight">项目入口</h2>
              <button
                type="button"
                onClick={() => setTemplateOpen(true)}
                className="flex items-center gap-micro text-caption text-text-secondary hover:text-brand-primary u-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-sm px-micro py-micro"
              >
                <LayoutTemplate className="w-3.5 h-3.5" />
                模板库
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>

            {/* 首屏入口卡：listStagger 错峰进场（30ms/张，子项 ≤200ms；reduced-motion 只剩 opacity）。
                hover 只做 border/亮度提升（u-card-hover 80ms），不做缩放晃动 */}
            <motion.div
              variants={motionPresets.listStagger}
              initial="hidden"
              animate="visible"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-base"
            >
              {ENTRIES.map((entry) => {
                const Icon = entry.icon;
                const isNewGlowCard = entry.key === 'new';
                const isResumeCard = entry.key === 'resume';
                return (
                  <motion.button
                    key={isNewGlowCard ? `new-${newGlowKey}` : entry.key}
                    variants={motionPresets.pageVariants}
                    type="button"
                    onClick={() => handleEntry(entry.key)}
                    className={`group u-card-hover border rounded-md flex flex-col gap-snug text-left shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base ${
                      entry.main
                        ? 'lg:col-span-2 p-comfortable bg-gradient-to-br from-brand-primary/[0.10] via-surface-raised to-surface-raised'
                        : 'p-base bg-surface-raised'
                    } ${isNewGlowCard && newGlowKey > 0 ? 'u-glow-once ' : ''}${
                      isResumeCard && !resumeProject
                        ? 'opacity-50 cursor-not-allowed '
                        : ''
                    }${
                      entry.main
                        ? 'border-brand-primary/60 hover:border-brand-primary'
                        : 'border-border-subtle hover:border-brand-primary/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-snug">
                      <div className="w-9 h-9 rounded-sm bg-brand-primary/15 text-brand-primary flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      {entry.main ? (
                        <span className="px-micro py-micro rounded-sm bg-brand-primary/15 text-brand-primary border border-brand-primary/30 text-caption font-medium">
                          推荐
                        </span>
                      ) : isResumeCard ? (
                        resumeProject ? (
                          <span className="flex items-center gap-micro">
                            <Clock className="w-3 h-3 text-text-muted" />
                            <span className="text-caption text-text-muted u-num">
                              {resumeProject.lastOpened}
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
                    {isResumeCard && resumeProject ? (
                      <div className="flex items-center justify-between gap-snug">
                        <div className="flex flex-col gap-micro min-w-0">
                          <span className="font-semibold text-body text-text-primary">
                            {entry.title}
                          </span>
                          <span className="text-caption leading-snug text-text-secondary truncate">
                            {`继续《${resumeProject.title}》· 已理解 ${resumeProject.understood}/${resumeProject.totalEpisodes} 集`}
                          </span>
                        </div>
                        <RingProgress
                          percent={Math.round(
                            (resumeProject.understood / resumeProject.totalEpisodes) * 100
                          )}
                          size={24}
                          strokeWidth={2}
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col gap-micro">
                        <span className={`font-semibold text-text-primary ${entry.main ? 'text-body-lg' : 'text-body'}`}>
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
                  </motion.button>
                );
              })}
            </motion.div>
          </section>

          {/* ---- 区块 A2：项目库（「继续上次项目」背后的列表） ---- */}
          <section className="flex flex-col gap-snug">
            <div className="flex items-baseline justify-between gap-base border-b border-border-subtle pb-tight">
              <h2 className="font-semibold text-body-lg text-text-primary tracking-tight">
                项目库
              </h2>
              <span className="text-caption text-text-muted u-num">
                共 {projects.length} 个项目 · 最近打开在前 · 复制为新项目 = 参数 / 素材引用 / 模板，不含已排好的切点
              </span>
            </div>

            {projects.length === 0 ? (
              <EmptyState
                icon={<LibraryBig className="w-5 h-5" />}
                title="项目库还是空的"
                description="点上方「新建项目」把一部剧的 mp4 放进来，这里会出现历史项目。"
                action={
                  <button
                    type="button"
                    onClick={() => handleEntry('new')}
                    className="ui-btn ui-btn--primary"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    新建项目
                  </button>
                }
              />
            ) : (
              <div className="bg-surface-raised border border-border-subtle rounded-md overflow-hidden">
                <div className="grid grid-cols-[minmax(0,1.5fr)_110px_90px_88px_250px] gap-snug px-base h-8 items-center text-caption text-text-muted border-b border-border-subtle bg-surface-elevated/40">
                  <span>剧名 / 模板版本</span>
                  <span>最后打开</span>
                  <span className="u-num text-right">条数</span>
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
                        <span className="px-micro rounded-sm border border-border-subtle">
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
                    <span className="text-caption text-text-secondary u-num text-right">
                      {p.cuts} 条
                    </span>
                    <span>
                      <span
                        className={`px-micro py-micro rounded-sm text-caption border ${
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
                            className="text-caption px-micro py-micro rounded-sm text-status-error hover:bg-status-error/10 transition-colors"
                          >
                            删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(null)}
                            className="text-caption px-micro py-micro rounded-sm text-text-secondary hover:bg-surface-elevated transition-colors"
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
                            className="text-caption px-micro py-micro rounded-sm text-text-secondary hover:text-brand-primary hover:bg-surface-elevated transition-colors"
                          >
                            打开
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateProject(p.id)}
                            title="复制项目参数、素材引用与模板选择；不复制已排好的切点，草稿名加「副本」"
                            className="text-caption px-micro py-micro rounded-sm text-text-secondary hover:text-brand-primary hover:bg-surface-elevated transition-colors"
                          >
                            复制
                          </button>
                          <button
                            type="button"
                            onClick={() => setSnapshotProject({ id: p.id, title: p.title })}
                            title="查看切点表版本与历史明文快照，基于某个版本整份重建（不覆盖旧草稿）"
                            className="text-caption px-micro py-micro rounded-sm text-brand-primary hover:bg-brand-primary/10 transition-colors flex items-center gap-micro"
                          >
                            <RefreshCw className="w-3 h-3" />
                            重建
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(p.id)}
                            className="text-caption px-micro py-micro rounded-sm text-status-error/80 hover:text-status-error hover:bg-status-error/10 transition-colors"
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
            <section className="bg-surface-raised border border-border-subtle rounded-md p-base space-y-snug shadow-sm">
              <div className="u-rise-in flex items-center justify-between gap-base">
                <h2 className="font-semibold text-body-lg text-text-primary">快速上手（4 步）</h2>
                <button
                  type="button"
                  onClick={() => toggleHelp(false)}
                  className="w-6 h-6 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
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
              <h2 className="font-semibold text-body-lg text-text-primary tracking-tight">即将上线</h2>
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
                      className="relative w-full bg-surface-raised/50 border border-dashed border-border-subtle rounded-md p-base flex flex-col gap-snug opacity-70 cursor-pointer text-left transition-colors hover:bg-surface-raised hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                    >
                      <span className="absolute top-micro right-micro px-micro py-micro text-caption rounded-sm bg-surface-elevated text-text-muted border border-border-subtle">
                        待开发
                      </span>
                      <div className="w-9 h-9 rounded-sm bg-surface-elevated text-text-secondary flex items-center justify-center border border-border-subtle">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex flex-col gap-micro">
                        <span className="font-semibold text-body text-text-secondary">{item.title}</span>
                        <span className="text-caption text-text-muted leading-snug">{item.desc}</span>
                      </div>
                    </button>
                    {upcomingToastKey === item.key && (
                      <div className="u-rise-in mt-micro px-snug py-micro rounded-sm bg-status-warning/10 border border-status-warning/30 text-status-warning text-caption flex items-center gap-tight">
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

      {/* ---- 模板抽屉（页内模块，不占路由）：真实状态 = config.template.video ---- */}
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
                  模板
                </span>
                <span className="text-caption text-text-muted">
                  可选 · 选好模板视频后，抠图与 Overlay 注入在产线运行时执行
                </span>
              </div>
              <button
                type="button"
                onClick={() => setTemplateOpen(false)}
                className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
                title="关闭模板"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-base flex flex-col gap-snug">
              {templateVideo.trim() ? (
                <div className="u-rise-in rounded-md border border-brand-primary/40 bg-brand-primary/5 px-snug py-snug flex flex-col gap-micro">
                  <span className="text-caption font-semibold text-text-primary flex items-center gap-micro">
                    <FileVideo className="w-3.5 h-3.5 text-brand-primary shrink-0" />
                    {templateFileName(templateVideo)}
                  </span>
                  {/* 真实状态 = config.template.video,路径用 PathText 中置省略,全文进 title */}
                  <PathText path={templateVideo} maxChars={52} />
                  <span className="text-caption text-text-secondary">产线将叠加此模板</span>
                  <span className="text-micro text-text-muted leading-relaxed">
                    抠图与注入在产线运行时执行；模板元素侵入字幕区（画面下方 78%–95%）会在产线硬校验报错。要更换或清除，进模板导入。
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTemplateOpen(false);
                      setTemplateImportOpen(true);
                    }}
                    className="self-start mt-micro px-snug py-micro rounded-sm bg-brand-primary text-text-inverse text-caption font-semibold hover:brightness-110 transition-all"
                  >
                    去导入页设置
                  </button>
                </div>
              ) : (
                <div className="u-rise-in rounded-md border border-dashed border-border-subtle bg-surface-base/60 p-base flex flex-col items-center gap-snug text-center">
                  <LayoutTemplate className="w-6 h-6 text-text-muted" />
                  <span className="text-caption font-semibold text-text-primary">未设置模板(可选)</span>
                  <span className="text-micro text-text-muted leading-relaxed max-w-[320px]">
                    不选模板也能出稿：产线将生成无模板叠加的草稿。需要固定版式（剧名角标、免责声明等）时，再选一个纯黑底模板视频。
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTemplateOpen(false);
                      setTemplateImportOpen(true);
                    }}
                    className="mt-micro px-snug py-micro rounded-sm bg-brand-primary text-text-inverse text-caption font-semibold hover:brightness-110 transition-all"
                  >
                    去导入页设置
                  </button>
                </div>
              )}
              <span className="text-micro text-text-muted leading-relaxed">
                模板真实状态来自 config.template.video；本页不保存模板预设或缩略图，抽图与注入全部在产线运行时执行。
              </span>
            </div>
          </aside>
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
