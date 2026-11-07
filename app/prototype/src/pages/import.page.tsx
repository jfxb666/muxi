import React, { useState } from 'react';
import { WorkflowHeader } from '@components/workflow-header';
import { SettingsDrawer } from '@components/settings-drawer';
import { DraftModal } from '@components/draft-modal';
import { ComposePreview } from '../components/compose-preview';
import { Preflight } from '../components/preflight';
import { VideoPreview } from '../components/video-preview';
import { PipelineRun } from '../components/pipeline-run';
import { Toast } from '../components/ui/toast';
import { navigateTo } from '../core/navigation';
import { useAppStore } from '../stores/app.store';
import { useStartStore, templateElementCount } from '../stores/start.store';
import { useSettingsStore } from '../stores/settings.store';
import { desktop } from '../desktop/bridge';
import {
  UploadCloud,
  FolderOpen,
  FileVideo,
  Plus,
  X,
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Check,
  CheckCircle2,
  Lock,
  Type,
  Sparkles,
  Monitor,
  ShieldCheck,
  Eye,
} from 'lucide-react';

type WizardStep = 1 | 2 | 3 | 4;

const WIZARD_STEPS: { id: WizardStep; label: string }[] = [
  { id: 1, label: '素材导入' },
  { id: 2, label: '探测与转码' },
  { id: 3, label: '画布尺寸' },
  { id: 4, label: '素材版权确认' },
];

/** 画布尺寸只读：跟随素材原生尺寸并统一取最大档（不提供缩放选择入口） */
const nativeCanvas = '1280×720';

export default function ImportPage() {
  const store = useAppStore();
  const endingAllocation = useSettingsStore((s) => s.endingAllocation);
  const appliedTemplateId = useStartStore((s) => s.appliedTemplateId);
  const templates = useStartStore((s) => s.templates);
  const clearAppliedTemplate = useStartStore((s) => s.clearAppliedTemplate);
  const appliedOverrides = useStartStore((s) => s.appliedOverrides);
  const setAppliedOverride = useStartStore((s) => s.setAppliedOverride);
  const appliedTemplate = templates.find((t) => t.id === appliedTemplateId) ?? null;
  const [dragActive, setDragActive] = useState(false);
  const [toast, setToast] = useState('');
  const [templateOpen, setTemplateOpen] = useState(true);
  /**
   * 桌面端：原生目录选择 + 主进程列分集 / ffprobe 探测。
   * 浏览器预览时保持既有的演示数据（nativeProbe 停在 idle）。
   */
  const [materialDir, setMaterialDir] = useState('');
  const [nativeProbe, setNativeProbe] = useState<{
    state: 'idle' | 'probing' | 'done' | 'error';
    message: string;
    percent: number;
    total: number;
    episodes: number;
  }>({ state: 'idle', message: '', percent: 0, total: 0, episodes: 0 });

  React.useEffect(() => {
    if (!desktop?.onProgress) return undefined;
    return desktop.onProgress((event) => {
      if (event.task !== 'probe-directory') return;
      setNativeProbe((prev) => {
        // 只接管本页发起的那次探测
        if (prev.state !== 'probing') return prev;
        if (event.phase === 'done') {
          return { ...prev, state: 'done', percent: 100, total: event.total ?? prev.total };
        }
        return {
          ...prev,
          state: 'probing',
          percent: event.percent,
          total: event.total ?? prev.total,
          message: `正在探测 ${event.current ?? 0}/${event.total ?? 0} · ${event.file ?? ''}`,
        };
      });
    });
  }, []);

  const chooseMaterialFolder = async () => {
    // 浏览器预览没有主进程，保持原有「演示数据 → 下一步」行为
    if (!desktop?.pickDirectory || !desktop?.probeDirectory) {
      goToStep(2);
      return;
    }
    const picked = await desktop.pickDirectory({
      title: '选择素材目录',
      defaultPath: materialDir || undefined,
    });
    if (picked.canceled || !picked.path) return;

    setMaterialDir(picked.path);
    setNativeProbe({
      state: 'probing',
      message: '正在列出分集文件…',
      percent: 0,
      total: 0,
      episodes: 0,
    });

    const result = await desktop.probeDirectory(picked.path);
    if (!result.ok) {
      setNativeProbe({
        state: 'error',
        message: result.error || '目录不可访问',
        percent: 0,
        total: 0,
        episodes: 0,
      });
      return;
    }

    setNativeProbe({
      state: 'done',
      message: `已列出 ${result.episodes.length} 个分集 · ${result.dir}`,
      percent: 100,
      total: result.episodes.length,
      episodes: result.episodes.length,
    });
    goToStep(2);
  };

  const flashToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2200);
  };

  const handleAddEnding = () => {
    store.addEndingSlot();
    flashToast(`已新增片尾 ${store.endingSlots.length + 1}，分配预览已自动均分`);
  };

  const handleRemoveEnding = (id: string, name: string) => {
    store.removeEndingSlot(id);
    flashToast(`已移除 ${name}，分配预览已重新均分`);
  };

  // Demo-state bridge: entering the 确认弹窗 demo view must always surface the draft modal
  React.useEffect(() => {
    if (store.demoState === 'modal' && !store.isDraftModalOpen) {
      store.toggleDraftModal(true);
    }
  }, [store.demoState, store.isDraftModalOpen, store.toggleDraftModal]);

  // Quick navigation handler using runtime transitionTo
  const handleNextStep = () => {
    store.setCurrentStep(2);
    navigateTo('understand');
  };

  const handleStepJump = (step: 1 | 2 | 3) => {
    store.setCurrentStep(step);
    if (step === 1) navigateTo('import');
    if (step === 2) navigateTo('understand');
    if (step === 3) navigateTo('cut');
  };

  // Mock detected episodes
  const episodes = [
    { ep: 'E01', duration: '01:12', resolution: '1280×720', fps: '24fps', copy: true },
    { ep: 'E02', duration: '01:08', resolution: '854×480', fps: '30fps', copy: false },
    { ep: 'E03', duration: '01:15', resolution: '1280×720', fps: '25fps', copy: true },
    { ep: 'E04', duration: '01:04', resolution: '1280×720', fps: '24fps', copy: false },
    { ep: 'E05', duration: '00:59', resolution: '1280×720', fps: '30fps', copy: true },
    { ep: 'E06', duration: '01:10', resolution: '1280×720', fps: '24fps', copy: true },
    { ep: 'E07', duration: '01:02', resolution: '854×480', fps: '25fps', copy: false },
    { ep: 'E08', duration: '01:18', resolution: '1280×720', fps: '24fps', copy: true },
  ];

  const skippedEpisodes = ['E03', 'E17', 'E42'];

  const isReady = store.hasMaterialSelected && store.endingSlots.length > 0;
  const isErrorMode = store.demoState === 'error';
  const isLoadingMode = store.demoState === 'loading';
  const isPartialMode = store.demoState === 'partial';

  // Loading demo visual belongs to the probe step
  const effectiveStep: WizardStep = isLoadingMode ? 2 : store.importStep;

  // Any explicit step navigation leaves the loading demo view so the click always yields a visible result
  const goToStep = (step: WizardStep) => {
    if (isLoadingMode) store.setDemoState('normal');
    store.setImportStep(step);
  };

  const canProceed = !(effectiveStep === 1 && !store.hasMaterialSelected);
  const canStartUnderstand =
    store.copyrightConfirmed && store.hasMaterialSelected && !isErrorMode;
  const [composeOpen, setComposeOpen] = useState(false);
  const [preflightOpen, setPreflightOpen] = useState(false);
  /** 素材预览：当前预览的集 + 实测媒体信息（本地文件时用真实值覆盖探测值） */
  const [previewEp, setPreviewEp] = useState<(typeof episodes)[number] | null>(null);
  const [previewMedia, setPreviewMedia] = useState<{ width: number; height: number; duration: number } | null>(null);

  // 有未保存改动时先确认再离开
  const hasUnsaved = store.importStep > 1 || store.copyrightConfirmed;
  const confirmLeave = () => {
    if (hasUnsaved && !window.confirm('离开当前页？未保存的改动会丢失。')) return;
    navigateTo('start');
  };

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans select-none u-page-in">
      {/* Universal Workflow Header */}
      <WorkflowHeader
        currentStep={1}
        demoState={store.demoState}
        onStepChange={handleStepJump}
        onDemoStateChange={store.setDemoState}
        onOpenSettings={() => store.toggleSettings(true)}
        onBackToStart={() => navigateTo('start')}
        confirmLeave={confirmLeave}
      />

      {/* Main Workspace Frame (1440x900 viewport target, responsive max-w-[1440px]) */}
      <main className="layout-safe flex-1 flex flex-col p-base gap-base">
        {/* Import Wizard Step Indicator */}
        <div className="ui-card px-base py-tight flex items-center gap-tight shadow-sm">
          {WIZARD_STEPS.map((step, idx) => {
            const isCurrent = effectiveStep === step.id;
            const isDone = effectiveStep > step.id;
            return (
              <React.Fragment key={step.id}>
                {idx > 0 && (
                  <span
                    className={`w-tight h-[2px] shrink-0 rounded-full ${
                      effectiveStep > idx ? 'bg-brand-primary' : 'bg-border-subtle'
                    }`}
                  />
                )}
                <button
                  type="button"
                  onClick={() => goToStep(step.id)}
                  className={`relative overflow-hidden flex-1 flex items-center justify-center gap-tight rounded-md px-snug py-tight transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base ${
                    isCurrent
                      ? 'bg-surface-elevated border border-brand-primary/50'
                      : isDone
                        ? 'hover:bg-surface-elevated/70'
                        : 'hover:bg-surface-elevated/70 opacity-80'
                  }`}
                >
                  {/* 当前步琥珀填充从左向右 240ms 扫过 */}
                  {isCurrent && (
                    <span
                      key={`sweep-${step.id}-${effectiveStep}`}
                      className="u-sweep-x pointer-events-none absolute inset-0 bg-brand-primary/10"
                    />
                  )}
                  <span
                    className={`relative w-6 h-6 rounded-full flex items-center justify-center text-micro font-semibold font-mono shrink-0 ${
                      isCurrent
                        ? 'bg-brand-primary text-text-inverse'
                        : isDone
                          ? 'bg-brand-primary/20 text-brand-primary'
                          : 'bg-surface-base text-text-muted border border-border-subtle'
                    }`}
                  >
                    {isDone ? <Check key={`done-${step.id}`} className="w-3.5 h-3.5 u-check-pop" /> : step.id}
                  </span>
                  <span
                    className={`relative text-caption whitespace-nowrap ${
                      isCurrent ? 'text-text-primary font-semibold' : isDone ? 'text-text-secondary' : 'text-text-muted'
                    }`}
                  >
                    {step.label}
                  </span>
                </button>
              </React.Fragment>
            );
          })}

          <span className="ml-auto text-micro font-mono text-text-muted">
            第 {effectiveStep} / 4 步
          </span>
        </div>

        {/* 模板已套用：显示元素数量与模式；锁定版不可改，可编辑版只允许改文字内容 */}
        {appliedTemplate && (
          <div className="bg-surface-raised border border-brand-primary/30 rounded-xl px-base py-tight shadow-sm">
            <div className="flex items-center justify-between gap-base">
              <div className="flex items-center gap-tight min-w-0">
                <Lock className="w-4 h-4 text-brand-primary shrink-0" />
                <span className="text-caption text-text-primary font-semibold truncate">
                  模板《{appliedTemplate.name}》已套用
                </span>
                <span className="text-caption text-text-muted shrink-0 u-num">
                  · {templateElementCount(appliedTemplate)} 个元素 ·{' '}
                  {appliedTemplate.mode === 'editable' ? '可编辑版' : '锁定版'}
                </span>
              </div>
              <div className="flex items-center gap-snug shrink-0">
                <button
                  type="button"
                  onClick={() => setTemplateOpen((v) => !v)}
                  className="text-caption text-text-secondary hover:text-brand-primary flex items-center gap-micro transition-colors"
                >
                  {templateOpen ? '收起元素清单' : '查看元素清单'}
                  {templateOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={clearAppliedTemplate}
                  className="text-caption text-text-muted hover:text-text-primary transition-colors"
                >
                  解除套用
                </button>
              </div>
            </div>

            {templateOpen && (
              <div className="u-expand-in pt-snug mt-snug border-t border-border-subtle flex flex-col gap-micro">
                <span className="text-micro text-text-muted">
                  {appliedTemplate.orientation === 'landscape' ? '横屏版式' : '竖屏版式'} ·{' '}
                  {appliedTemplate.elements.length} 个元素（一套模板只对应一种画幅）
                </span>
                {appliedTemplate.elements.map((el, i) => (
                  <div
                    key={el.id}
                    className="u-lock-in bg-surface-base border border-border-subtle rounded-md px-snug py-micro flex items-center gap-snug"
                    style={{ animationDelay: `${i * 20}ms` }}
                  >
                    <span className="flex items-center gap-micro w-[154px] shrink-0">
                      {appliedTemplate.mode === 'locked' || el.bindTitle ? (
                        <Lock className="w-3 h-3 text-text-muted" />
                      ) : (
                        <Type className="w-3 h-3 text-brand-primary" />
                      )}
                      <span className="text-micro text-text-primary truncate">{el.label}</span>
                      {el.bindTitle && (
                        <span className="text-micro px-micro rounded bg-brand-primary/15 text-brand-primary">
                          剧名变量
                        </span>
                      )}
                    </span>
                    <span className="text-micro font-mono text-text-muted w-[86px] shrink-0">
                      {el.kind === 'text' ? '文本' : '图片'} {el.anchor}
                    </span>

                    {appliedTemplate.mode === 'editable' && el.kind === 'text' && !el.bindTitle ? (
                      <input
                        value={appliedOverrides[el.id] ?? el.content}
                        onChange={(e) => setAppliedOverride(el.id, e.target.value)}
                        className="flex-1 min-w-0 bg-surface-elevated border border-border-subtle rounded px-micro py-micro text-micro text-text-primary focus:outline-none focus:border-brand-primary"
                        title="可编辑版：仅允许修改文字内容，位置与样式随模板锁定"
                      />
                    ) : (
                      <span className="flex-1 min-w-0 text-micro text-text-secondary truncate">
                        {el.bindTitle
                          ? '绑定剧名变量（自动取项目剧名）'
                          : el.kind === 'image'
                            ? '图片元素（跟随模板）'
                            : el.content}
                      </span>
                    )}

                    {el.kind === 'text' && (
                      <span className="text-micro font-mono text-text-muted shrink-0">
                        {el.fontSize}px · {el.weight}
                      </span>
                    )}
                  </div>
                ))}
                <span className="text-micro text-text-muted">
                  元素仅覆盖正片全程，片尾段不叠加；套用后模式不可更改。
                  {appliedTemplate.mode === 'locked' ? '锁定版只能换剧名。' : '可编辑版只允许改文字内容。'}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Partial Success Warning Banner (when in partial mode) */}
        {isPartialMode && (
          <div className="bg-status-warning/10 text-status-warning border border-status-warning/30 px-base py-tight rounded-md flex flex-col gap-micro shadow-sm animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-tight text-caption font-medium">
                <AlertTriangle className="w-4 h-4 text-status-warning shrink-0" />
                <span>3 集无法读取或格式异常，已自动跳过转码</span>
              </div>
              <button
                type="button"
                onClick={store.togglePartialWarning}
                className="text-caption flex items-center gap-micro text-status-warning/80 hover:text-status-warning hover:underline"
              >
                <span>{store.isPartialWarningExpanded ? '收起集号' : '展开查看集号'}</span>
                {store.isPartialWarningExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
            {store.isPartialWarningExpanded && (
              <div className="flex items-center gap-tight pt-micro border-t border-status-warning/20 text-micro font-mono text-status-warning/90">
                <span>跳过集号详情：</span>
                {skippedEpisodes.map((ep) => (
                  <span key={ep} className="px-micro py-micro bg-status-warning/20 rounded border border-status-warning/30">
                    {ep}
                  </span>
                ))}
                <span className="text-text-muted ml-snug">(建议检查原片是否被其他播放器占用锁定)</span>
              </div>
            )}
          </div>
        )}

        {/* Work Area Split: Left 60% Material / Right 40% Endings */}
        <div className="flex-1 flex gap-base min-h-[580px]">
          {/* Left 60%: Step-conditional Work Area */}
          <section className="w-[60%] flex flex-col gap-base">
            {isErrorMode ? (
              /* Error Mode: Full Red Card Replacement */
              <div className="flex-1 bg-surface-raised border-2 border-status-error/40 rounded-xl p-comfortable flex flex-col items-center justify-center text-center gap-base shadow-xl">
                <div className="w-12 h-12 rounded-full bg-status-error/10 text-status-error flex items-center justify-center">
                  <AlertCircle className="w-7 h-7" />
                </div>
                <div className="max-w-[480px]">
                  <h3 className="text-body font-semibold text-status-error mb-micro">素材目录不可访问</h3>
                  <p className="text-caption text-text-muted font-mono leading-relaxed mb-snug">
                    D:\Dramas\EP01 无法读取，请检查路径权限或驱动器是否脱机
                  </p>
                  <p className="text-caption text-text-secondary">
                    可能原因：Windows 防病毒软件受限、U盘或网络驱动器意外断开。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => store.setDemoState('normal')}
                  className="px-base py-tight bg-brand-primary text-text-inverse rounded-md text-caption font-semibold hover:brightness-110 active:scale-[0.98] transition-all flex items-center gap-micro"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  重新选择素材目录
                </button>
              </div>
            ) : effectiveStep === 1 ? (
              /* ── Step 1 · 选择素材目录 ── */
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                }}
                className={`flex-1 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-base transition-all ${
                  dragActive
                    ? 'border-brand-primary bg-surface-elevated/60 shadow-lg'
                    : 'border-border-strong bg-surface-raised/40 hover:bg-surface-raised hover:border-brand-primary/60'
                }`}
              >
                <div className="w-14 h-14 rounded-xl bg-surface-elevated text-brand-primary flex items-center justify-center border border-border-subtle shadow-sm">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <div className="text-body font-semibold text-text-primary">拖入素材文件夹 / 批量选择文件</div>
                <div className="text-caption text-text-muted">
                  支持整季短剧文件夹拖入，自动按集号排序识别（MP4 / MOV）
                </div>
                <button
                  type="button"
                  onClick={() => void chooseMaterialFolder()}
                  className="mt-micro px-base py-tight bg-brand-primary text-text-inverse rounded-md text-caption font-semibold flex items-center gap-tight hover:brightness-110 active:scale-[0.98] transition-all shadow-sm focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                >
                  <FolderOpen className="w-4 h-4" />
                  选择文件夹
                </button>
                {nativeProbe.state === 'idle' ? (
                  <div className="flex items-center gap-snug text-caption text-text-muted font-mono">
                    <span className="text-text-secondary">已识别 50 集 · 共 52:48</span>
                    <span className="text-border-strong">|</span>
                    <span className="text-text-muted">{store.settingsMaterialPath}</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-micro text-caption font-mono max-w-[560px]">
                    <div className="flex items-center gap-snug">
                      {nativeProbe.state === 'probing' && (
                        <RefreshCw className="w-3 h-3 text-brand-primary animate-spin [animation-iteration-count:1]" />
                      )}
                      {nativeProbe.state === 'done' && <CheckCircle2 className="w-3 h-3 text-status-success" />}
                      {nativeProbe.state === 'error' && <AlertCircle className="w-3 h-3 text-status-error" />}
                      <span
                        className={
                          nativeProbe.state === 'error'
                            ? 'text-status-error'
                            : nativeProbe.state === 'done'
                              ? 'text-text-secondary'
                              : 'text-brand-primary'
                        }
                      >
                        {nativeProbe.message}
                      </span>
                      {nativeProbe.state === 'probing' && <span className="text-text-muted">{nativeProbe.percent}%</span>}
                    </div>
                    {materialDir && (
                      <span className="text-text-muted break-all text-center">{materialDir}</span>
                    )}
                  </div>
                )}
                {/* 第 1 步就能逐集预览：点任一集打开预览抽屉（播放器与剪辑页共用） */}
                <div className="flex flex-wrap items-center justify-center gap-micro max-w-[560px]">
                  <span className="text-micro text-text-muted">快速预览</span>
                  {episodes.slice(0, 6).map((ep) => (
                    <button
                      key={ep.ep}
                      type="button"
                      onClick={() => {
                        setPreviewMedia(null);
                        setPreviewEp(ep);
                      }}
                      className="u-press flex items-center gap-micro px-snug py-micro rounded-md border border-border-subtle bg-surface-elevated text-micro font-mono text-text-secondary hover:text-brand-primary hover:border-brand-primary/50 transition-colors"
                      title={`预览 ${ep.ep} · ${ep.duration} · ${ep.resolution}`}
                    >
                      <Eye className="w-3 h-3" />
                      {ep.ep}
                    </button>
                  ))}
                </div>
              </div>
            ) : effectiveStep === 2 ? (
              /* ── Step 2 · 探测与转码(探测表 + 「生成切点 → 建稿」真跑区块) ── */
              <>
              <div className="flex-1 bg-surface-base border border-border-subtle rounded-xl overflow-hidden flex flex-col shadow-sm">
                {/* 预检兜底标注：开跑前预检的结论会落到结果里 */}
                <div className="px-base py-tight border-b border-status-warning/25 bg-status-warning/[0.06] flex items-start gap-snug">
                  <ShieldCheck className="w-3.5 h-3.5 text-status-warning mt-micro shrink-0" />
                  <span className="text-micro text-text-secondary leading-relaxed flex-1 min-w-0">
                    预检 4 项警告已按兜底执行：E08/E23/E31/E47 对齐裁切 2px（副本单独存放、不可删） · 片尾 2 等比缩放留边 ·
                    E26 人声包络 3.7% 不可收口（回退字幕分组） · E02/E07/E14 帧率不同，切点按源片时间码。
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreflightOpen(true)}
                    className="text-micro text-brand-primary hover:underline shrink-0"
                  >
                    重看预检
                  </button>
                </div>
                {/* Table Subtitle hint */}
                <div className="px-base py-tight bg-surface-raised border-b border-border-subtle flex flex-col gap-micro">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-tight">
                      <span className="text-caption font-semibold text-text-primary">探测结果表</span>
                    </div>
                    {isLoadingMode && (
                      <div className="flex items-center gap-tight text-micro text-brand-primary font-mono">
                        <RefreshCw className="w-3 h-3 animate-spin" />
                        正在探测音轨与分辨率 12/50...
                      </div>
                    )}
                  </div>
                  <div className="text-micro text-text-muted">共 33 集将生成副本，不改原片</div>

                  {isLoadingMode && (
                    <div className="h-[3px] w-full bg-surface-elevated rounded-full overflow-hidden mt-micro">
                      <div
                        className="h-full bg-brand-primary rounded-full transition-all duration-500"
                        style={{ width: '38%' }}
                      />
                    </div>
                  )}
                </div>

                {/* Table Headers */}
                <div className="grid grid-cols-12 px-base py-tight bg-surface-base border-b border-border-subtle text-caption font-semibold text-text-muted">
                  <div className="col-span-2">集号</div>
                  <div className="col-span-2">时长</div>
                  <div className="col-span-3">分辨率</div>
                  <div className="col-span-2">帧率</div>
                  <div className="col-span-3 text-right">转码处理</div>
                </div>

                {/* Table Scroll Rows */}
                <div className="flex-1 overflow-y-auto divide-y divide-border-subtle font-mono text-caption">
                  {episodes.map((ep, idx) => (
                    <div
                      key={ep.ep}
                      style={isLoadingMode ? { animationDelay: `${idx * 60}ms`, animationFillMode: 'backwards' } : undefined}
                      className={`grid grid-cols-12 px-base py-tight items-center transition-colors cursor-default ${
                        idx % 2 === 0 ? 'bg-surface-base' : 'bg-surface-raised'
                      } hover:bg-surface-elevated ${isLoadingMode ? 'animate-in fade-in duration-300' : ''}`}
                    >
                      <div className="col-span-2 font-medium text-text-primary flex items-center gap-micro">
                        <FileVideo className="w-3.5 h-3.5 text-text-muted" />
                        <span>{ep.ep}</span>
                      </div>
                      <div className="col-span-2 text-text-secondary">{ep.duration}</div>
                      <div className="col-span-3 text-text-muted">{ep.resolution}</div>
                      <div className="col-span-2 text-text-muted">{ep.fps}</div>
                      <div className="col-span-3 flex items-center justify-end gap-snug">
                        {ep.copy ? (
                          <span className="px-snug py-micro rounded bg-surface-elevated text-text-muted border border-border-subtle text-micro font-sans">
                            将生成副本
                          </span>
                        ) : (
                          <span className="text-text-muted text-micro font-sans">— 原画直出</span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewMedia(null);
                            setPreviewEp(ep);
                          }}
                          className="u-press flex items-center gap-micro px-snug py-micro rounded border border-border-subtle bg-surface-elevated text-micro font-sans text-text-secondary hover:text-brand-primary hover:border-brand-primary/50 transition-colors shrink-0"
                          title={`预览 ${ep.ep} · 播放器与剪辑页共用`}
                        >
                          <Eye className="w-3 h-3" />
                          预览
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <PipelineRun materialDir={materialDir} />
              </>
            ) : effectiveStep === 3 ? (
              /* ── Step 3 · 画布尺寸 ── */
              <div className="flex-1 bg-surface-base border border-border-subtle rounded-xl p-base flex flex-col gap-base shadow-sm overflow-y-auto">
                <div className="flex items-center gap-tight">
                  <Monitor className="w-4 h-4 text-brand-primary" />
                  <h3 className="font-semibold text-body text-text-primary">画布尺寸</h3>
                  <span className="text-caption text-text-muted">（自动读取素材原生尺寸，取最大档）</span>
                </div>

                <div className="bg-surface-raised border border-border-subtle rounded-lg px-base py-comfortable flex flex-col gap-tight">
                  <span className="text-caption text-text-muted">画布 = 素材原生尺寸（取最大档）</span>
                  <div className="flex items-baseline gap-snug">
                    <span className="font-mono text-h1 font-semibold text-text-primary u-num">1280×720</span>
                    <span className="text-caption text-text-secondary font-mono">16:9</span>
                  </div>
                  <span className="text-caption text-text-muted leading-relaxed">宽 1280 · 高 720 · 比例 16:9</span>
                </div>

                <div className="bg-surface-raised border border-border-subtle rounded-md p-snug text-caption text-text-secondary leading-relaxed">
                  画布尺寸只读，不提供任何缩放入口。混档素材统一输出到本剧最大档 1280×720，低档片段
                  <span className="text-brand-primary"> 补边（letterbox）</span>、不缩放、不裁切，原片文件不做任何改动。
                </div>

                <div className="bg-surface-raised border border-border-subtle rounded-md px-snug py-tight text-caption font-mono text-text-muted flex items-center gap-tight">
                  <span>预计输出：</span>
                  <span>50 集 → 15 条切片，统一</span>
                  <span className="text-brand-primary">1280×720</span>
                </div>
              </div>
            ) : (
              /* ── Step 4 · 素材版权确认 ── */
              <div className="flex-1 bg-surface-base border border-border-subtle rounded-xl p-base flex flex-col gap-base shadow-sm overflow-y-auto">
                <div className="flex items-center gap-tight">
                  <ShieldCheck className="w-4 h-4 text-brand-primary" />
                  <h3 className="font-semibold text-body text-text-primary">素材版权与授权确认</h3>
                </div>

                <p className="text-caption text-text-secondary leading-relaxed">
                  本工具仅在本地读取与转码，不上传原片至公网。请确认你拥有该短剧素材的剪辑与分发授权。
                </p>

                <button
                  type="button"
                  onClick={store.toggleCopyright}
                  className={`w-full text-left px-base py-snug rounded-lg border flex items-center gap-snug transition-all focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base ${
                    store.copyrightConfirmed
                      ? 'border-brand-primary bg-brand-primary/10'
                      : 'border-border-subtle bg-surface-raised hover:border-border-strong'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-sm border shrink-0 flex items-center justify-center ${
                      store.copyrightConfirmed ? 'border-brand-primary bg-brand-primary' : 'border-border-strong bg-surface-base'
                    }`}
                  >
                    {store.copyrightConfirmed && <Check className="w-3 h-3 text-text-inverse" />}
                  </span>
                  <span className="text-caption text-text-primary">
                    我确认素材来源合法、拥有切片与发布授权
                  </span>
                </button>

                {store.copyrightConfirmed ? (
                  <div className="bg-status-success/10 text-status-success border border-status-success/20 px-snug py-tight rounded-md flex items-center gap-tight text-caption animate-in fade-in duration-200">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    已确认，可开始 AI 理解选点
                  </div>
                ) : (
                  <div className="text-caption text-status-warning flex items-center gap-micro">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    还需要：确认素材版权
                  </div>
                )}

                <div className="flex flex-col gap-tight border-t border-border-subtle pt-snug">
                  <div className="flex items-center justify-between text-caption">
                    <span className="text-text-muted">素材目录</span>
                    <span className="font-mono text-text-secondary">{store.settingsMaterialPath}</span>
                  </div>
                  <div className="flex items-center justify-between text-caption">
                    <span className="text-text-muted">片尾段数</span>
                    <span className="font-mono text-text-secondary">{store.endingSlots.length} 段</span>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Right 40%: Ending Material Slots & Distribution Preview */}
          <section className="w-[40%] bg-surface-base border border-border-subtle rounded-xl p-base flex flex-col justify-between shadow-sm">
            <div className="space-y-base">
              {/* Header */}
              <div className="flex items-center justify-between border-b border-border-subtle pb-tight">
                <div>
                  <h3 className="font-semibold text-body text-text-primary">片尾素材</h3>
                  <p className="text-caption text-text-muted">从片尾素材库引用，可增删与拖拽重排</p>
                </div>
                <span className="text-caption font-mono text-brand-primary px-snug py-micro bg-brand-primary/10 rounded-md border border-brand-primary/20">
                  当前已载入 {store.endingSlots.length} 段
                </span>
              </div>

              {/* Ending Grid Slots (3/4/6 slots flexible) */}
              <div className="grid grid-cols-2 gap-snug">
                {store.endingSlots.map((slot) => (
                  <div
                    key={slot.id}
                    className="relative group bg-surface-raised hover:bg-surface-elevated border border-border-subtle rounded-lg p-micro flex flex-col gap-micro transition-all shadow-sm"
                  >
                    {/* Thumbnail slot */}
                    <div className="relative w-full h-[90px] rounded-md overflow-hidden bg-surface-base border border-border-subtle">
                      <img
                        src={slot.thumb}
                        alt={slot.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                      <span className="absolute bottom-1 left-1 px-micro py-micro bg-surface-base/80 backdrop-blur-sm rounded text-micro text-text-secondary font-mono">
                        {slot.subtitle}
                      </span>
                    </div>

                    {/* Meta info & Remove Button */}
                    <div className="flex items-center justify-between px-micro py-micro">
                      <span className="font-medium text-caption text-text-primary">{slot.name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveEnding(slot.id, slot.name)}
                        className="w-5 h-5 rounded hover:bg-status-error/20 hover:text-status-error text-text-muted flex items-center justify-center transition-colors"
                        title="删除该片尾"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                {/* Add Ending Slot Button */}
                <button
                  type="button"
                  onClick={handleAddEnding}
                  className="h-[126px] border border-dashed border-border-strong hover:border-brand-primary rounded-lg flex flex-col items-center justify-center text-text-muted hover:text-brand-primary bg-surface-raised/30 hover:bg-surface-raised transition-colors gap-micro"
                >
                  <Plus className="w-5 h-5" />
                  <span className="text-caption font-medium">添加片尾</span>
                  <span className="text-micro text-text-muted">支持 MP4/MOV 格式</span>
                </button>
              </div>

              {/* 片尾引用规则（不写死任何比例） */}
              <div className="bg-surface-raised border border-border-subtle rounded-lg p-snug space-y-tight">
                <div className="flex items-center justify-between">
                  <span className="text-caption font-semibold text-text-primary flex items-center gap-micro">
                    <Sparkles className="w-3.5 h-3.5 text-brand-primary" />
                    片尾引用规则
                  </span>
                  <span className="text-micro text-text-muted">
                    {endingAllocation === 'auto' ? '自动均分' : '手动指定'}
                  </span>
                </div>

                <div className="p-snug bg-surface-base rounded-md border border-border-subtle text-caption leading-relaxed text-text-secondary">
                  按当前段数自动均分，除不尽余数从第 1 条起依次多分一条，同片尾不相邻；也可在设置里改手动。
                </div>

                <div className="text-micro text-text-muted leading-normal">
                  当前载入 {store.endingSlots.length} 段片尾，实际分配按段数推导，不出现固定比例。
                </div>
              </div>
            </div>

            {/* Subtle storage advice */}
            <div className="text-micro text-text-muted text-center pt-tight border-t border-border-subtle">
              本地磁盘剩余空间：148.2 GB · 满足 50 集高码率无损缓存
            </div>
          </section>
        </div>

        {/* Bottom Full-width Action Bar */}
        <footer className="w-full bg-surface-raised border border-border-subtle rounded-xl px-base py-tight flex items-center justify-between gap-base shadow-md">
          {/* Left status hint + fixed read-only summary（画布 / 版权 / 片尾段数） */}
          <div className="flex items-center gap-comfortable min-w-0">
            <div className="flex items-center gap-snug text-caption font-mono">
              <span className={`flex items-center gap-micro ${store.hasMaterialSelected ? 'text-text-secondary' : 'text-status-warning'}`}>
                <Monitor className="w-3.5 h-3.5" />
                画布 {store.canvasSize}
              </span>
              <span className="text-border-strong">·</span>
              <span
                className={`flex items-center gap-micro ${
                  store.copyrightConfirmed ? 'text-status-success' : 'text-status-warning'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                版权 {store.copyrightConfirmed ? '已确认' : '未确认'}
              </span>
              <span className="text-border-strong">·</span>
              <span
                className={`flex items-center gap-micro ${
                  store.endingSlots.length > 0 ? 'text-text-secondary' : 'text-status-warning'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                片尾 {store.endingSlots.length} 段
              </span>
            </div>
          </div>

          {/* Right step navigation */}
          <div className="flex items-center gap-snug shrink-0">
            {effectiveStep >= 2 && (
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="px-snug py-tight rounded-md text-caption font-semibold bg-surface-raised text-text-secondary border border-border-subtle hover:text-brand-primary hover:border-brand-primary/40 transition-all flex items-center gap-micro"
                title="模板 × 成片抽样帧：检查字位、边缘裁切、字幕避让（只提示不阻塞）"
              >
                <Eye className="w-3.5 h-3.5" />
                合成预览
              </button>
            )}
            {effectiveStep >= 2 && (
              <button
                type="button"
                onClick={() => setPreflightOpen(true)}
                className="px-snug py-tight rounded-md text-caption font-semibold bg-surface-raised text-text-secondary border border-border-subtle hover:text-brand-primary hover:border-brand-primary/40 transition-all flex items-center gap-micro"
                title="开跑前预检清单与自动兜底"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                预检
              </button>
            )}
            {effectiveStep > 1 && (
              <button
                type="button"
                onClick={() => goToStep((effectiveStep - 1) as WizardStep)}
                className="px-base py-tight rounded-md text-caption font-semibold bg-surface-raised text-text-primary border border-border-subtle hover:bg-surface-elevated active:scale-[0.98] transition-all flex items-center gap-micro focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
              >
                上一步
              </button>
            )}

            {effectiveStep < 4 ? (
              <button
                type="button"
                disabled={!canProceed}
                onClick={() => store.setImportStep((effectiveStep + 1) as WizardStep)}
                className={`px-comfortable py-tight rounded-md text-caption font-semibold flex items-center gap-micro transition-all ${
                  canProceed
                    ? 'bg-brand-primary text-text-inverse hover:brightness-110 active:scale-[0.98] shadow-sm cursor-pointer'
                    : 'bg-surface-elevated text-text-muted border border-border-subtle cursor-not-allowed opacity-50'
                }`}
              >
                <span>下一步</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!canStartUnderstand}
                onClick={() => setPreflightOpen(true)}
                className={`px-comfortable py-tight rounded-md text-caption font-semibold flex items-center gap-micro transition-all ${
                  canStartUnderstand
                    ? 'bg-brand-primary text-text-inverse hover:brightness-110 active:scale-[0.98] shadow-sm cursor-pointer'
                    : 'bg-surface-elevated text-text-muted border border-border-subtle cursor-not-allowed opacity-50'
                }`}
              >
                <span>开始理解视频</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {effectiveStep === 4 && !store.copyrightConfirmed && (
              <span className="text-micro text-status-warning font-mono">
                还需要：确认素材版权
              </span>
            )}
          </div>
        </footer>
      </main>

      {/* 轻提示：与开始页 / 片尾库同一套 toast */}
      <Toast message={toast} />

      {/* 建稿前合成预览：模板 × 抽样帧 */}
      {composeOpen && (
        <ComposePreview from="import" onClose={() => setComposeOpen(false)} />
      )}

      {/* 开跑前预检：确认后进入理解 */}
      {preflightOpen && (
        <Preflight from="import" onClose={() => setPreflightOpen(false)} onContinue={handleNextStep} />
      )}

      {/* Settings Drawer Overlay */}
      <SettingsDrawer
        isOpen={store.isSettingsOpen}
        onClose={() => store.toggleSettings(false)}
        materialPath={store.settingsMaterialPath}
        draftPath={store.settingsDraftPath}
        jianyingVersion={store.settingsJianyingVersion}
        logRetentionDays={store.settingsLogRetentionDays}
        aiTestStatus={store.aiTestStatus}
        aiTestMessage={store.aiTestMessage}
        aiModelListOpen={store.aiModelListOpen}
        rolePickModel={store.rolePickModel}
        roleCopyModel={store.roleCopyModel}
        roleSubtitleModel={store.roleSubtitleModel}
        onTestConnection={store.testAiConnection}
        onFetchModels={store.fetchAiModels}
        onSetRoleModel={store.setRoleModel}
      />

      {/* Draft Modal Confirmation Overlay */}
      <DraftModal
        isOpen={store.isDraftModalOpen}
        onClose={() => store.toggleDraftModal(false)}
        onConfirm={() => {
          store.toggleDraftModal(false);
          alert('剪映工程草稿写入成功！已生成 15 条切片工程。');
        }}
      />

      {/* 素材预览抽屉：与剪辑页共用 VideoPreview（这里没有切点条，改为集信息 + 转码前后对比） */}
      {previewEp && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/40 u-overlay-in lg:hidden"
            onClick={() => setPreviewEp(null)}
            aria-hidden="true"
          />
          <aside className="u-drawer-in fixed inset-y-0 right-0 z-40 w-full max-w-[440px] bg-surface-raised border-l border-border-subtle shadow-xl flex flex-col gap-base p-base overflow-y-auto">
            <div className="flex items-center justify-between gap-snug shrink-0">
              <div className="flex items-center gap-tight min-w-0">
                <Eye className="w-4 h-4 text-brand-primary shrink-0" />
                <span className="font-semibold text-caption text-text-primary truncate">
                  {previewEp.ep} 预览
                </span>
                <span className="text-micro font-mono px-micro py-micro rounded border border-border-subtle text-text-muted shrink-0">
                  {previewEp.copy ? '待转码' : '原画直出'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewEp(null)}
                className="u-press w-7 h-7 rounded-md border border-border-subtle bg-surface-elevated flex items-center justify-center text-text-muted hover:text-text-primary transition-colors shrink-0"
                title="关闭预览"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <VideoPreview
              key={previewEp.ep}
              orientation={appliedTemplate?.orientation ?? 'landscape'}
              template={appliedTemplate}
              title={`${previewEp.ep} · 素材预览`}
              autoLoadDemo
              demoLabel="示例视频"
              onMediaInfo={setPreviewMedia}
              showOverlayToggles
              note="空格 播放/暂停 · ←/→ 逐帧 · J/L ±1 秒 · 载入本地文件后显示真实分辨率与时长"
            />

            <div className="grid grid-cols-3 gap-snug shrink-0">
              {[
                { label: '分辨率', value: previewMedia?.width ? `${previewMedia.width}×${previewMedia.height}` : previewEp.resolution },
                { label: '帧率', value: previewEp.fps },
                {
                  label: '时长',
                  value: previewMedia?.duration
                    ? `${Math.floor(previewMedia.duration / 60)}:${String(Math.floor(previewMedia.duration % 60)).padStart(2, '0')}`
                    : previewEp.duration,
                },
              ].map((item) => (
                <div key={item.label} className="bg-surface-base border border-border-subtle rounded-lg px-snug py-tight">
                  <div className="text-micro text-text-muted">{item.label}</div>
                  <div className="text-caption font-mono text-text-primary truncate">{item.value}</div>
                </div>
              ))}
            </div>
            <p className="text-micro text-text-muted -mt-snug">
              {previewMedia?.width
                ? '本地文件实测值；帧率仍取探测结果（浏览器不解码帧率）'
                : '探测结果值；载入本地文件后分辨率与时长改为实测'}
            </p>

            {previewEp.copy && (
              <div className="shrink-0 bg-surface-base border border-border-subtle rounded-xl p-snug flex flex-col gap-snug">
                <div className="flex items-center justify-between gap-snug">
                  <span className="text-caption font-semibold text-text-primary">转码前后抽样帧</span>
                  <span className="text-micro font-mono text-text-muted">
                    {previewEp.resolution} → 1280×720
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-snug">
                  {[
                    { label: '转码前', style: { filter: 'contrast(0.92) saturate(0.88) brightness(0.94)' } },
                    { label: '转码后', style: { filter: 'contrast(1.06) saturate(1.05) brightness(1.02)' } },
                  ].map((item) => (
                    <figure key={item.label} className="flex flex-col gap-micro min-w-0">
                      <img
                        src="https://images.unsplash.com/photo-1714201624928-d77515c6ffc8?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80"
                        alt={item.label}
                        className="w-full aspect-video object-cover rounded-md border border-border-subtle"
                        style={item.style}
                      />
                      <figcaption className="text-micro text-text-muted flex items-center justify-between font-mono">
                        <span>{item.label}</span>
                        <span>{item.label === '转码前' ? '854×480' : '1280×720'}</span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
                <p className="text-micro text-text-muted leading-relaxed">
                  抽样帧对比为模拟：原型不接 ffmpeg，用同一张帧做亮度/对比度近似表现转码差异；真实转码在探测步骤执行。
                </p>
              </div>
            )}
          </aside>
        </>
      )}
    </div>
  );
}
