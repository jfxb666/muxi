/**
 * 首启向导：四步把「能不能跑」「素材在哪」「要不要配 AI」一次问完，最后指到导入页。
 *
 * 不做全屏阻塞：右上角跳过、关闭按钮、Esc、点遮罩都能退出；退出即记 done，
 * 之后只在顶栏「引导」或开始页的次要入口里手动打开。
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, FolderSearch, RefreshCw, X } from 'lucide-react';
import { navigateTo } from '../../core/navigation';
import { desktop, type DesktopEnvCheckItem, type DesktopEnvCheckReport } from '../../desktop/bridge';
import { PathText } from '../ui/path-text';
import { StatusDot } from '../ui/status-dot';
import { useOnboardingStore } from './onboarding.store';

const ONBOARDING_KEY = 'onboarding';
/** 浏览器预览没有桌面壳，用 localStorage 记住「看过」，避免每次刷新都弹 */
const BROWSER_KEY = 'muxi.onboarding.done';

const STEP_LABEL = ['环境（已自动看）', '素材目录', 'AI 选配', '开始出片'];

type EnvStatus = 'idle' | 'loading' | 'ready' | 'error' | 'preview';

interface EnvState {
  status: EnvStatus;
  report?: DesktopEnvCheckReport;
}

const STATUS_RANK: Record<DesktopEnvCheckItem['status'], number> = { fail: 0, warn: 1, pass: 2 };

function SmallButton({ children, onClick, disabled, title }: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="shrink-0 inline-flex items-center gap-micro px-snug py-micro rounded-sm border border-border-subtle bg-surface-elevated text-caption text-text-secondary hover:text-text-primary hover:border-brand-primary/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed u-focus"
    >
      {children}
    </button>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="text-micro text-text-muted leading-relaxed">{children}</p>
  );
}

export function OnboardingPanel() {
  const isOpen = useOnboardingStore((s) => s.isOpen);
  const close = useOnboardingStore((s) => s.close);
  const [step, setStep] = useState(0);

  const [env, setEnv] = useState<EnvState>({ status: 'idle' });
  const [fixing, setFixing] = useState<string | null>(null);
  const [fixNote, setFixNote] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState<string | null>(null);

  const [materialRoot, setMaterialRoot] = useState('');
  const [dirNote, setDirNote] = useState<string | null>(null);

  /* 首启判定：没有 done 标记就自动展开一次 */
  useEffect(() => {
    let alive = true;
    const check = async () => {
      let done = false;
      try {
        if (desktop?.loadState) {
          const saved = (await desktop.loadState(ONBOARDING_KEY)) as { done?: boolean } | null;
          done = Boolean(saved?.done);
        } else {
          done = window.localStorage.getItem(BROWSER_KEY) === '1';
        }
      } catch {
        done = false;
      }
      if (alive && !done) useOnboardingStore.getState().open();
    };
    void check();
    return () => {
      alive = false;
    };
  }, []);

  const finish = useCallback(
    async (skipped: boolean) => {
      const payload = { done: true, at: new Date().toISOString(), skipped: skipped || undefined };
      try {
        if (desktop?.saveState) await desktop.saveState(ONBOARDING_KEY, payload);
        else window.localStorage.setItem(BROWSER_KEY, '1');
      } catch {
        /* 记不住也只是下次再弹一次，不挡使用 */
      }
      close();
    },
    [close]
  );

  const loadEnv = useCallback(async (force = false) => {
    if (!desktop?.envCheck) {
      setEnv({ status: 'preview' });
      return;
    }
    setEnv({ status: 'loading' });
    try {
      // 默认读启动后台那份缓存；只有主动点「重新体检」才真跑一遍
      const report = await desktop.envCheck(force ? { force: true } : {});
      setEnv({ status: 'ready', report });
    } catch {
      setEnv({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setStep(0);
    setFixNote(null);
    setGuideOpen(null);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && step === 0 && env.status === 'idle') void loadEnv();
  }, [isOpen, step, env.status, loadEnv]);

  useEffect(() => {
    if (!isOpen || step !== 1) return undefined;
    if (!desktop?.getConfig) return undefined;
    let alive = true;
    desktop
      .getConfig()
      .then((cfg) => {
        if (alive) setMaterialRoot(cfg.paths?.materialRoot ?? '');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isOpen, step]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void finish(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, finish]);

  if (!isOpen) return null;

  const runFix = async (item: DesktopEnvCheckItem) => {
    if (!desktop?.envFix) return;
    setFixing(item.id);
    setFixNote(null);
    try {
      const result = await desktop.envFix({ checkId: item.id });
      setFixNote(result.message || (result.ok ? '已处理' : '没修好，按下面的说明手动处理'));
      if (result.envReport) setEnv({ status: 'ready', report: result.envReport });
      else await loadEnv(false);
    } catch {
      setFixNote('修复没跑起来，按下面的说明手动处理');
    } finally {
      setFixing(null);
    }
  };

  const pickMaterial = async () => {
    if (!desktop?.pickDirectory) {
      setDirNote('选目录要在本机应用里操作，浏览器预览里点不动');
      return;
    }
    setDirNote(null);
    try {
      const picked = await desktop.pickDirectory({
        title: '选择素材目录',
        defaultPath: materialRoot || undefined,
      });
      if (!picked || picked.canceled || !picked.path) return;
      setMaterialRoot(picked.path);
      await desktop.setConfig({ paths: { materialRoot: picked.path } });
      setDirNote('已保存，导入页会默认用这个目录');
    } catch {
      setDirNote('没能保存，稍后到设置页再选一次');
    }
  };

  const report = env.report;
  const checks = report ? [...report.checks].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]) : [];
  // 最后一步只看真正会拦住生成的项；剪映版本、磁盘余量这类提醒不该吓人
  const blockingCount = report?.blocking
    ? report.blocking.length
    : (report?.checks ?? []).filter((item) => item.status === 'fail').length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-base select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="u-overlay-in absolute inset-0 bg-black/60" onClick={() => void finish(true)} />

      <div className="u-modal-in relative w-full max-w-[760px] max-h-[86vh] flex flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface-raised shadow-2xl">
        <div className="flex items-start justify-between gap-base px-comfortable pt-comfortable pb-base border-b border-border-subtle">
          <div className="flex flex-col gap-micro min-w-0">
            <h2 id="onboarding-title" className="text-title-section text-text-primary">
              第一次用，四步就能出片
            </h2>
            <Note>不确定的地方都可以跳过，之后在设置页里改也一样。</Note>
          </div>
          <div className="flex items-center gap-tight shrink-0">
            <button
              type="button"
              onClick={() => void finish(true)}
              className="text-caption text-text-muted hover:text-text-secondary rounded-sm px-micro py-micro u-focus"
            >
              跳过
            </button>
            <button
              type="button"
              onClick={() => void finish(true)}
              title="关闭引导"
              aria-label="关闭引导"
              className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors u-focus"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <ol className="flex items-center gap-tight px-comfortable py-snug border-b border-border-subtle bg-surface-base/40">
          {STEP_LABEL.map((label, index) => {
            const active = index === step;
            const past = index < step;
            return (
              <li key={label} className="flex items-center gap-tight min-w-0">
                <span
                  aria-hidden="true"
                  className={
                    'w-5 h-5 rounded-full text-micro flex items-center justify-center shrink-0 u-num ' +
                    (active
                      ? 'bg-brand-primary text-text-inverse font-semibold'
                      : past
                        ? 'bg-brand-primary/10 text-brand-primary'
                        : 'bg-surface-elevated text-text-muted')
                  }
                >
                  {index + 1}
                </span>
                <span
                  className={
                    'text-caption truncate ' +
                    (active ? 'text-text-primary font-medium' : past ? 'text-text-secondary' : 'text-text-muted')
                  }
                >
                  {label}
                </span>
                {index < STEP_LABEL.length - 1 ? (
                  <span className="w-3 h-px bg-border-subtle mx-micro shrink-0" aria-hidden="true" />
                ) : null}
              </li>
            );
          })}
        </ol>

        <div className="flex-1 overflow-y-auto px-comfortable py-base flex flex-col gap-snug">
          {step === 0 && (
            <section className="flex flex-col gap-snug">
              <div className="flex flex-col gap-micro">
                <h3 className="font-semibold text-body-lg text-text-primary">环境已经后台看过了</h3>
                <Note>开机时自动看一次，下面只是结果，不耽误出片。真正跑不了的项应用会自己先修；修不了的才需要你动手。</Note>
              </div>

              {env.status === 'preview' && (
                <div className="rounded-md border border-dashed border-border-subtle bg-surface-base/60 p-base flex flex-col gap-micro">
                  <span className="text-caption text-text-secondary">环境体检要在本机应用里运行</span>
                  <Note>浏览器预览里读不到本机信息，先往下走，装好应用后第一步会自动体检。</Note>
                </div>
              )}

              {env.status === 'loading' && (
                <div className="rounded-md border border-border-subtle bg-surface-base/60 p-base flex items-start gap-snug">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-text-muted mt-0.5 shrink-0" aria-hidden="true" />
                  <span className="flex flex-col gap-micro min-w-0">
                    <span className="text-caption text-text-secondary">正在后台体检，一般十几秒内出结果</span>
                    <Note>
                      第一次启动要逐个确认 ffmpeg、运行环境等，杀毒软件扫描会让它慢一点，属正常现象。
                      不用等：直接点下面的「下一步」也能继续，体检结果出来后会自动刷新到这里。
                    </Note>
                  </span>
                </div>
              )}

              {env.status === 'error' && (
                <div className="rounded-md border border-status-warning/40 bg-status-warning/10 p-base flex items-center justify-between gap-base">
                  <span className="text-caption text-status-warning">体检没跑起来，可以重试一次</span>
                  <SmallButton onClick={() => void loadEnv(true)}>
                    <RefreshCw className="w-3 h-3" />
                    重试
                  </SmallButton>
                </div>
              )}

              {env.status === 'ready' && report && (
                <>
                  <div className="flex items-center justify-between gap-base rounded-md border border-border-subtle bg-surface-base/50 px-base py-snug">
                    <span className="flex items-center gap-tight min-w-0">
                      <StatusDot status={report.summary.worst} />
                      <span className="text-caption text-text-secondary u-num">
                        {report.summary.pass} 项正常 · {report.summary.warn} 项提醒 · {blockingCount} 项要修
                      </span>
                    </span>
                    <SmallButton onClick={() => void loadEnv(true)}>
                      <RefreshCw className="w-3 h-3" />
                      重新体检
                    </SmallButton>
                  </div>

                  <ul className="rounded-md border border-border-subtle bg-surface-base/30 divide-y divide-border-subtle">
                    {checks.map((item) => {
                      const guideSteps = item.fix?.steps ?? [];
                      return (
                      <li key={item.id} className="flex items-start justify-between gap-base px-base py-snug">
                        <span className="flex items-start gap-tight min-w-0">
                          <span className="mt-1 shrink-0">
                            <StatusDot status={item.status} />
                          </span>
                          <span className="flex flex-col gap-micro min-w-0">
                            <span className="text-caption font-medium text-text-primary">{item.label}</span>
                            <span className="text-micro text-text-muted leading-relaxed break-words">{item.detail}</span>
                            {guideOpen === item.id && guideSteps.length > 0 ? (
                              <ol className="flex flex-col gap-micro mt-micro">
                                {guideSteps.map((text, index) => (
                                  <li key={text} className="text-micro text-text-secondary leading-relaxed">
                                    <span className="text-text-muted u-num mr-micro">{index + 1}.</span>
                                    {text}
                                  </li>
                                ))}
                              </ol>
                            ) : null}
                          </span>
                        </span>

                        {item.status !== 'pass' && item.fix ? (
                          <span className="flex items-center gap-micro shrink-0">
                            {item.fix.kind === 'auto' ? (
                              <SmallButton
                                onClick={() => void runFix(item)}
                                disabled={fixing === item.id}
                                title={item.fix.action}
                              >
                                {fixing === item.id ? '处理中…' : item.fix.label || '一键修复'}
                              </SmallButton>
                            ) : (
                              <>
                                {guideSteps.length > 0 ? (
                                  <SmallButton
                                    onClick={() => setGuideOpen(guideOpen === item.id ? null : item.id)}
                                  >
                                    {guideOpen === item.id ? '收起' : '怎么做'}
                                  </SmallButton>
                                ) : null}
                                {item.fix.url ? (
                                  <SmallButton onClick={() => void desktop?.openUrl(item.fix?.url ?? '')}>
                                    <ExternalLink className="w-3 h-3" />
                                    打开页面
                                  </SmallButton>
                                ) : null}
                              </>
                            )}
                          </span>
                        ) : null}
                      </li>
                      );
                    })}
                  </ul>
                </>
              )}

              {fixNote ? (
                <div className="rounded-md border border-border-subtle bg-surface-elevated px-base py-snug text-caption text-text-secondary">
                  {fixNote}
                </div>
              ) : null}
            </section>
          )}

          {step === 1 && (
            <section className="flex flex-col gap-snug">
              <div className="flex flex-col gap-micro">
                <h3 className="font-semibold text-body-lg text-text-primary">素材放在哪个文件夹</h3>
                <Note>一部剧的所有视频放进同一个文件夹，导入时选它就够了。之后可以在设置页改。</Note>
              </div>

              <div className="rounded-md border border-border-subtle bg-surface-base/40 px-base py-snug flex flex-col gap-tight">
                <span className="text-micro text-text-muted">当前素材目录</span>
                {materialRoot ? (
                  <PathText path={materialRoot} maxChars={64} />
                ) : (
                  <span className="text-caption text-text-muted">还没有设置</span>
                )}
                <div className="flex items-center gap-snug mt-micro">
                  <button
                    type="button"
                    onClick={() => void pickMaterial()}
                    className="ui-btn ui-btn--secondary"
                  >
                    <FolderSearch className="w-3.5 h-3.5" />
                    选一个文件夹
                  </button>
                  <span className="text-micro text-text-muted">选好会立刻保存</span>
                </div>
                {dirNote ? <Note>{dirNote}</Note> : null}
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="flex flex-col gap-snug">
              <div className="flex flex-col gap-micro">
                <h3 className="font-semibold text-body-lg text-text-primary">AI 是可选的</h3>
                <Note>不配 AI 也能出片：按本地规则挑片段、排顺序。配了 AI 会多帮忙看一遍哪些片段更抓人。</Note>
              </div>
              <div className="rounded-md border border-border-subtle bg-surface-base/40 px-base py-snug flex flex-col gap-micro">
                <span className="text-caption text-text-secondary">现在不配，不影响出片</span>
                <Note>要配的时候去设置页，填一个模型就行；随时可以加。</Note>
              </div>
              <button
                type="button"
                onClick={() => {
                  void finish(true);
                  navigateTo('settings');
                }}
                className="ui-btn ui-btn--secondary self-start"
              >
                稍后在设置里配
              </button>
            </section>
          )}

          {step === 3 && (
            <section className="flex flex-col gap-snug">
              <div className="flex flex-col gap-micro">
                <h3 className="font-semibold text-body-lg text-text-primary">可以开始了</h3>
                <Note>下一步是导入素材：选文件夹、确认集数、点开始。挑好数量后剩下的交给它。</Note>
              </div>
              {blockingCount > 0 ? (
                <div className="rounded-md border border-status-error/40 bg-status-error/10 px-base py-snug flex flex-col gap-micro">
                  <span className="text-caption text-status-error">还有 {blockingCount} 项会拦住出片</span>
                  <Note>可以先回第一步修，或者到设置页慢慢看；其余提醒不影响生成。</Note>
                </div>
              ) : report ? (
                <div className="rounded-md border border-status-success/30 bg-status-success/10 px-base py-snug flex items-center gap-tight">
                  <StatusDot status="pass" />
                  <span className="text-caption text-status-success">没发现会拦住生成的问题</span>
                </div>
              ) : (
                <div className="rounded-md border border-border-subtle bg-surface-base/60 px-base py-snug">
                  <Note>环境体检还没出结果，装好应用后第一步会自动跑一遍。</Note>
                </div>
              )}
            </section>
          )}
        </div>

        <div className="flex items-center justify-between gap-base px-comfortable py-snug border-t border-border-subtle">
          <button
            type="button"
            onClick={() => setStep((value) => Math.max(0, value - 1))}
            disabled={step === 0}
            className="ui-btn ui-btn--ghost disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            上一步
          </button>

          <div className="flex items-center gap-snug">
            <span className="text-micro text-text-muted u-num">第 {step + 1} / {STEP_LABEL.length} 步</span>
            {step < STEP_LABEL.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((value) => Math.min(STEP_LABEL.length - 1, value + 1))}
                className="ui-btn ui-btn--primary"
              >
                下一步
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void finish(false);
                  // 用规范路由直达工作台阶段 1：旧 'import' 在浏览器预览下没有对应 HTML（404），
                  // 桌面壳也只是靠 legacy 重定向兜底；'oneclick' 两处都能正确落地。
                  navigateTo('oneclick');
                }}
                className="ui-btn ui-btn--primary"
              >
                去导入素材
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
