/**
 * 开始页：一个主按钮（新建项目）+ 三步上手 + 项目库。
 * 顶栏由 desktop/index.tsx 统一挂（本页不再自带页头）。
 * 所有展示值都来自 real 数据：版本来自 appInfo()，示例入口来自 appInfo().sampleReady，
 * 项目列表来自 start.store；读不到就明确空态，不兜底。
 */
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { RingProgress } from '@components/motion';
import { navigateTo } from '../core/navigation';
import { TemplateImport } from '../components/template-import';
import { SnapshotPanel } from '../components/snapshot-panel';
import { desktop, type DesktopAppInfo } from '../desktop/bridge';
import { ORIENTATION_LABEL, useStartStore } from '../stores/start.store';
import { EmptyState } from '../components/ui/empty-state';
import { PathText } from '../components/ui/path-text';
import { useUiMotionPresets } from '../components/ui/motion';
import { useOnboardingStore } from '../components/onboarding/onboarding.store';
import { Toast } from '../components/ui/toast';
import {
  ArrowRight,
  Clock,
  Download,
  FileVideo,
  FolderOpen,
  LayoutTemplate,
  LibraryBig,
  PlayCircle,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';

/** 三步上手：每一步都落到真实页面，不写还没有的能力 */
const GUIDE_STEPS = [
  {
    key: 'jianying',
    title: '装好剪映',
    desc: '电脑上先装好剪映专业版，出片后直接在剪映里打开继续修。',
    action: '去设置里检查',
    page: 'settings',
    icon: Download,
  },
  {
    key: 'material',
    title: '把素材放进文件夹',
    desc: '一部剧的所有视频放进同一个文件夹，导入时选它就行。',
    action: '去导入素材',
    page: 'import',
    icon: FolderOpen,
  },
  {
    key: 'generate',
    title: '点一键出片',
    desc: '挑好数量点一下，片段和顺序自动排好，出来就是能剪的草稿。',
    action: '去导入素材',
    page: 'import',
    icon: Sparkles,
  },
];

const templateFileName = (path: string) => path.replace(/\\/g, '/').split('/').pop() ?? path;

export default function StartPage() {
  const motionPresets = useUiMotionPresets();
  const toastMessage = useStartStore((s) => s.toastMessage);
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
  const openOnboarding = useOnboardingStore((s) => s.open);

  const lastProject = projects[0];
  /** 只在项目行真实存在时展示进度；hasLastProject 为真但列表为空也如实说没有，不造数据 */
  const resumeProject = hasLastProject ? lastProject : undefined;

  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [snapshotProject, setSnapshotProject] = useState<{ id: string; title: string } | null>(null);
  /** 模板区真实状态：读 config.template.video（有 = 出片时会叠加，无 = 未设置） */
  const [templateVideo, setTemplateVideo] = useState('');

  useEffect(() => {
    if (!desktop?.appInfo) return undefined;
    let alive = true;
    desktop
      .appInfo()
      .then((info) => {
        if (alive) setAppInfo(info);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // 模板抽屉每次打开读一次配置，如实反映当前模板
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

  const go = (page: string) => {
    navigateTo(page);
  };

  const startNewProject = () => {
    triggerNewGlow();
    go('import');
  };

  const handleResume = () => {
    if (!resumeProject) {
      showToast('还没有打开过的项目');
      return;
    }
    openProject(resumeProject.id);
    go('understand');
  };

  const sampleDir = appInfo?.sampleDir ?? '';
  const sampleReady = Boolean(appInfo?.sampleReady && sampleDir);

  const openSample = async () => {
    if (!sampleReady) {
      showToast('示例素材未随包安装');
      return;
    }
    if (!desktop?.openPath) {
      showToast('打开文件夹要在本机应用里操作');
      return;
    }
    try {
      const result = await desktop.openPath(sampleDir);
      const ok = typeof result === 'boolean' ? result : result?.ok !== false;
      if (!ok) showToast('没能打开示例文件夹');
    } catch {
      showToast('没能打开示例文件夹');
    }
  };

  const understoodPercent =
    resumeProject && resumeProject.totalEpisodes > 0
      ? Math.round((resumeProject.understood / resumeProject.totalEpisodes) * 100)
      : 0;

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans select-none">
      <main className="layout-safe flex-1 flex flex-col p-base gap-comfortable">
        <div className="layout-content flex flex-col gap-comfortable">
          {/* ---- hero：标题 / 一句话说明 / 唯一主按钮 + 继续上次项目 ---- */}
          <section className="relative overflow-hidden rounded-lg border border-border-subtle bg-surface-raised">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-br from-brand-primary/[0.12] via-transparent to-transparent"
            />
            <div className="relative grid gap-comfortable p-comfortable lg:grid-cols-[minmax(0,1fr)_300px] lg:items-center">
              <div className="flex flex-col gap-base min-w-0">
                <span className="inline-flex w-fit items-center gap-2 rounded-full border border-brand-primary/25 bg-brand-primary/10 px-3 py-1 text-caption font-medium text-brand-primary">
                  短剧切片工作台
                </span>
                <h1 className="ui-title-page text-text-primary">从一堆素材，到一套能直接剪的草稿</h1>
                <p className="text-body text-text-secondary leading-relaxed max-w-[60ch]">
                  整季视频一次导入，自动挑出能用的片段、排好顺序，导出剪映草稿。全程在这台电脑上跑，素材不上传。
                </p>

                <div className="flex flex-wrap items-center gap-snug mt-tight">
                  <button
                    type="button"
                    onClick={() => go('oneclick')}
                    className="ui-btn ui-btn--primary ui-btn--lg u-press"
                  >
                    <Sparkles className="w-4 h-4" />
                    进入工作台
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={startNewProject}
                    className={
                      'ui-btn ui-btn--secondary ui-btn--md u-press ' + (newGlowKey > 0 ? 'u-glow-once' : '')
                    }
                  >
                    <FolderOpen className="w-4 h-4" />
                    新建项目
                  </button>
                  <button
                    type="button"
                    onClick={() => void openSample()}
                    disabled={!sampleReady}
                    title={sampleReady ? '打开随包自带的示例素材' : '示例素材未随包安装'}
                    className="ui-btn ui-btn--secondary ui-btn--md u-press disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <PlayCircle className="w-4 h-4" />
                    示例项目
                  </button>
                  {!sampleReady && (
                    <span className="text-micro text-text-muted">示例素材未随包安装</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-snug text-micro text-text-muted mt-micro">
                  <span>本地离线运行 · 素材不上传公网</span>
                  {appInfo?.version ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="u-num">v{appInfo.version}</span>
                    </>
                  ) : null}
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={openOnboarding}
                    className="text-text-muted hover:text-brand-primary rounded-sm u-focus"
                  >
                    重新打开引导
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleResume}
                disabled={!resumeProject}
                className="flex flex-col gap-snug text-left rounded-md border border-border-subtle bg-surface-base/60 p-base u-card-hover disabled:cursor-default disabled:hover:bg-surface-base/60 disabled:hover:border-border-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
              >
                <span className="flex items-center justify-between gap-snug">
                  <span className="text-caption text-text-muted">继续上次项目</span>
                  {resumeProject ? (
                    <span className="flex items-center gap-micro text-micro text-text-muted">
                      <Clock className="w-3 h-3" />
                      <span className="u-num">{resumeProject.lastOpened}</span>
                    </span>
                  ) : null}
                </span>
                {resumeProject ? (
                  <>
                    <span className="font-semibold text-body text-text-primary truncate">
                      《{resumeProject.title}》
                    </span>
                    <span className="flex items-center justify-between gap-snug">
                      <span className="text-caption text-text-secondary u-num">
                        已理解 {resumeProject.understood}/{resumeProject.totalEpisodes} 集
                      </span>
                      <RingProgress percent={understoodPercent} size={24} strokeWidth={2} />
                    </span>
                  </>
                ) : (
                  <span className="flex flex-col gap-micro">
                    <span className="font-semibold text-body text-text-secondary">还没有打开过的项目</span>
                    <span className="text-caption text-text-muted leading-relaxed">
                      新建项目后，这里会显示最近打开的那一部。
                    </span>
                  </span>
                )}
              </button>
            </div>
          </section>

          {/* ---- 三步上手 ---- */}
          <section className="flex flex-col gap-snug">
            <div className="flex items-baseline justify-between gap-base border-b border-border-subtle pb-tight">
              <h2 className="font-semibold text-body-lg text-text-primary tracking-tight">三步上手</h2>
              <span className="text-caption text-text-muted">第一次用，按这个顺序来</span>
            </div>

            <motion.div
              variants={motionPresets.listStagger}
              initial="hidden"
              animate="visible"
              className="grid grid-cols-1 md:grid-cols-3 gap-base"
            >
              {GUIDE_STEPS.map((step, index) => {
                const Icon = step.icon;
                return (
                  <motion.button
                    key={step.key}
                    variants={motionPresets.pageVariants}
                    type="button"
                    onClick={() => go(step.page)}
                    className="group u-card-hover u-press flex flex-col gap-snug text-left rounded-md border border-border-subtle bg-surface-raised p-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                  >
                    <span className="flex items-center justify-between gap-snug">
                      <span className="w-8 h-8 rounded-sm bg-brand-primary/15 text-brand-primary flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="text-micro text-text-muted u-num">第 {index + 1} 步</span>
                    </span>
                    <span className="flex flex-col gap-micro">
                      <span className="font-semibold text-body text-text-primary">{step.title}</span>
                      <span className="text-caption text-text-secondary leading-relaxed">{step.desc}</span>
                    </span>
                    <span className="inline-flex items-center gap-micro text-caption text-text-muted group-hover:text-brand-primary transition-colors">
                      {step.action}
                      <ArrowRight className="w-3 h-3" />
                    </span>
                  </motion.button>
                );
              })}
            </motion.div>
          </section>

          {/* ---- 项目库 ---- */}
          <section className="flex flex-col gap-snug">
            <div className="flex items-baseline justify-between gap-base border-b border-border-subtle pb-tight">
              <h2 className="font-semibold text-body-lg text-text-primary tracking-tight">项目库</h2>
              <div className="flex items-center gap-base">
                <span className="text-caption text-text-muted u-num">共 {projects.length} 个项目</span>
                <button
                  type="button"
                  onClick={() => setTemplateOpen(true)}
                  className="flex items-center gap-micro text-caption text-text-secondary hover:text-brand-primary rounded-sm px-micro py-micro u-focus"
                >
                  <LayoutTemplate className="w-3.5 h-3.5" />
                  模板库
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            {projects.length === 0 ? (
              <EmptyState
                icon={<LibraryBig className="w-5 h-5" />}
                title="项目库还是空的"
                description="点上方「新建项目」，把一部剧的视频放进来，这里就会出现历史项目。"
              />
            ) : (
              <div className="bg-surface-raised border border-border-subtle rounded-md overflow-hidden">
                <div className="grid grid-cols-[minmax(0,1.5fr)_110px_90px_88px_250px] gap-snug px-base h-8 items-center text-caption text-text-muted border-b border-border-subtle bg-surface-elevated/40">
                  <span>剧名 / 版本信息</span>
                  <span>最后打开</span>
                  <span className="u-num text-right">条数</span>
                  <span>状态</span>
                  <span className="text-right">操作</span>
                </div>
                {projects.map((p, idx) => (
                  <div
                    key={p.id}
                    className="u-row-in grid grid-cols-[minmax(0,1.5fr)_110px_90px_88px_250px] gap-snug px-base py-tight items-center border-b border-border-subtle last:border-b-0 hover:bg-surface-elevated/60 transition-colors"
                    style={{ animationDelay: idx * 30 + 'ms' }}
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
                    <span className="text-caption text-text-muted u-num">{p.lastOpened}</span>
                    <span className="text-caption text-text-secondary u-num text-right">{p.cuts} 条</span>
                    <span>
                      <span
                        className={
                          'px-micro py-micro rounded-sm text-caption border ' +
                          (p.status === '已出稿'
                            ? 'text-status-success border-status-success/30 bg-status-success/10'
                            : 'text-brand-primary border-brand-primary/30 bg-brand-primary/10')
                        }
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
        </div>
      </main>

      {/* ---- 模板抽屉（页内模块，不占路由） ---- */}
      {isTemplateOpen && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div className="u-overlay-in absolute inset-0 bg-black/55" onClick={() => setTemplateOpen(false)} />
          <aside className="u-drawer-in relative w-[520px] max-w-[92vw] h-full bg-surface-raised border-l border-border-subtle flex flex-col">
            <div className="flex items-center justify-between px-base py-snug border-b border-border-subtle">
              <div className="flex flex-col gap-micro">
                <span className="font-semibold text-body text-text-primary flex items-center gap-micro">
                  <LayoutTemplate className="w-4 h-4 text-brand-primary" />
                  模板
                </span>
                <span className="text-caption text-text-muted">可选 · 选好模板后，出片时会自动叠加上去</span>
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
                  <PathText path={templateVideo} maxChars={52} />
                  <span className="text-caption text-text-secondary">出片时会叠加这个模板</span>
                  <span className="text-micro text-text-muted leading-relaxed">
                    模板元素如果压到字幕区（画面下方 78%–95%），出片会直接报错。要更换或清除，进模板导入。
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
                  <span className="text-caption font-semibold text-text-primary">未设置模板（可选）</span>
                  <span className="text-micro text-text-muted leading-relaxed max-w-[320px]">
                    不选模板也能出稿：生成的是没有叠加的干净草稿。需要固定版式（剧名角标、免责声明等）时，再选一个纯黑底模板视频。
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
                模板在导入页设置；本页只做确认，不保存模板预设或缩略图。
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

      {/* ---- 页面内轻提示（全局统一 toast） ---- */}
      <Toast message={toastMessage ?? ''} />
    </div>
  );
}
