import React, { useRef, useState } from 'react';
import { WorkflowHeader } from '@components/workflow-header';
import { SettingsDrawer } from '@components/settings-drawer';
import { DraftModal } from '@components/draft-modal';
import { navigateTo } from '../core/navigation';
import { Skeleton } from '../components/ui/skeleton';
import { useUnderstandStore } from '../stores/understand.store';
import {
  Square,
  Volume2,
  Sparkles,
  ChevronRight,
  RotateCcw,
  FileText,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react';

/* 内容媒体（剧集分镜缩略图）一级 / 二级真实素材回退，避免加载失败时空框 */
const CARD_IMAGES = {
  start: {
    primary:
      'https://images.unsplash.com/photo-1777146464379-c527ae8c92f0?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w4NjY5NDB8MHwxfHNlYXJjaHwxfHxjaW5lbWF0aWMlMjBkcmFtYSUyMHNjZW5lJTIwd29tYW4lMjBjbG9zZSUyMHVwfGVufDF8MHx8fDE3OTM4ODA0Mjl8MA&ixlib=rb-4.1.0&q=80&w=400',
    fallback:
      'https://images.unsplash.com/photo-1736262709302-63248af6b05e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
  },
  end: {
    primary:
      'https://images.unsplash.com/photo-1784118392765-18ed1927ee03?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w4NjY5NDB8MHwxfHNlYXJjaHwyfHxjaW5lbWF0aWMlMjBkcmFtYSUyMHNjZW5lJTIwd29tYW4lMjBjbG9zZSUyMHVwfGVufDF8MHx8fDE3OTM4ODA0Mjl8MA&ixlib=rb-4.1.0&q=80&w=400',
    fallback:
      'https://images.unsplash.com/photo-1574027418597-ae941baf6b61?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
  },
} as const;

type CardKey = keyof typeof CARD_IMAGES;

const WAVEFORM_BARS = Array.from({ length: 48 }, (_, i) => i);

export default function UnderstandPage() {
  /* ---- 状态：全部来自本页专属 store（快照可按字段注入） ---- */
  const currentStep = useUnderstandStore((s) => s.currentStep);
  const demoState = useUnderstandStore((s) => s.demoState);
  const isSettingsOpen = useUnderstandStore((s) => s.isSettingsOpen);
  const isDraftModalOpen = useUnderstandStore((s) => s.isDraftModalOpen);

  const understandProgress = useUnderstandStore((s) => s.understandProgress);
  const isUnderstandRunning = useUnderstandStore((s) => s.isUnderstandRunning);
  const isUnderstandStopped = useUnderstandStore((s) => s.isUnderstandStopped);
  const understandNotice = useUnderstandStore((s) => s.understandNotice);

  const isManualPickMode = useUnderstandStore((s) => s.isManualPickMode);
  const isStartWaveformOpen = useUnderstandStore((s) => s.isStartWaveformOpen);
  const isEndWaveformOpen = useUnderstandStore((s) => s.isEndWaveformOpen);
  const card1SelectedState = useUnderstandStore((s) => s.card1SelectedState);
  const card2SelectedState = useUnderstandStore((s) => s.card2SelectedState);

  const selectedEpisodeId = useUnderstandStore((s) => s.selectedEpisodeId);
  const activeSubtitleId = useUnderstandStore((s) => s.activeSubtitleId);
  const subtitleLines = useUnderstandStore((s) => s.subtitleLines);
  const unusedEpisodes = useUnderstandStore((s) => s.unusedEpisodes);
  const episodeFilter = useUnderstandStore((s) => s.episodeFilter);

  const settingsMaterialPath = useUnderstandStore((s) => s.settingsMaterialPath);
  const settingsDraftPath = useUnderstandStore((s) => s.settingsDraftPath);
  const settingsJianyingVersion = useUnderstandStore((s) => s.settingsJianyingVersion);
  const settingsLogRetentionDays = useUnderstandStore((s) => s.settingsLogRetentionDays);
  const aiTestStatus = useUnderstandStore((s) => s.aiTestStatus);
  const aiTestMessage = useUnderstandStore((s) => s.aiTestMessage);
  const aiModelListOpen = useUnderstandStore((s) => s.aiModelListOpen);
  const rolePickModel = useUnderstandStore((s) => s.rolePickModel);
  const roleCopyModel = useUnderstandStore((s) => s.roleCopyModel);
  const roleSubtitleModel = useUnderstandStore((s) => s.roleSubtitleModel);

  const setCurrentStep = useUnderstandStore((s) => s.setCurrentStep);
  const setDemoState = useUnderstandStore((s) => s.setDemoState);
  const toggleSettings = useUnderstandStore((s) => s.toggleSettings);
  const toggleDraftModal = useUnderstandStore((s) => s.toggleDraftModal);
  const stopUnderstand = useUnderstandStore((s) => s.stopUnderstand);
  const reunderstand = useUnderstandStore((s) => s.reunderstand);
  const clearNotice = useUnderstandStore((s) => s.clearNotice);
  const toggleManualPickMode = useUnderstandStore((s) => s.toggleManualPickMode);
  const toggleWaveform = useUnderstandStore((s) => s.toggleWaveform);
  const toggleCardSelection = useUnderstandStore((s) => s.toggleCardSelection);
  const selectSubtitle = useUnderstandStore((s) => s.selectSubtitle);
  const selectEpisode = useUnderstandStore((s) => s.selectEpisode);
  const setEpisodeFilter = useUnderstandStore((s) => s.setEpisodeFilter);
  const resetPicks = useUnderstandStore((s) => s.resetPicks);
  const testAiConnection = useUnderstandStore((s) => s.testAiConnection);
  const fetchAiModels = useUnderstandStore((s) => s.fetchAiModels);
  const setRoleModel = useUnderstandStore((s) => s.setRoleModel);

  const timelineRef = useRef<HTMLDivElement>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  /* Demo-state bridge: entering the 确认弹窗 demo view must always surface the draft modal.
     依赖只挂 demoState：切换进「确认弹窗」时自动打开，用户关闭后不会被立即重新打开。 */
  React.useEffect(() => {
    if (demoState === 'modal' && !isDraftModalOpen) {
      toggleDraftModal(true);
    }
  }, [demoState]);

  /* 抽屉 / 弹窗的键盘关闭路径（与 X 按钮、底部「保存并关闭 / 取消」按钮并行） */
  React.useEffect(() => {
    if (!isSettingsOpen && !isDraftModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        toggleSettings(false);
        toggleDraftModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSettingsOpen, isDraftModalOpen, toggleSettings, toggleDraftModal]);

  const handleStepJump = (step: 1 | 2 | 3) => {
    setCurrentStep(step);
    if (step === 1) navigateTo('import');
    if (step === 2) navigateTo('understand');
    if (step === 3) navigateTo('cut');
  };

  const handleNextStep = () => {
    setCurrentStep(3);
    navigateTo('cut');
  };

  /** 点击卡片 / 时间轴「微调」→ 选中对应台词并让时间轴滚动到该行 */
  const focusSubtitle = (id: string) => {
    selectSubtitle(id);
    const node = timelineRef.current?.querySelector<HTMLElement>(`[data-sub="${id}"]`);
    if (!node) return;
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  const resolveCardImage = (key: CardKey) => {
    if (brokenImages[`${key}-fallback`]) return null;
    if (brokenImages[key]) return CARD_IMAGES[key].fallback;
    return CARD_IMAGES[key].primary;
  };

  const handleImageError = (key: CardKey) => {
    setBrokenImages((prev) => {
      if (!prev[key]) return { ...prev, [key]: true };
      if (!prev[`${key}-fallback`]) return { ...prev, [`${key}-fallback`]: true };
      return prev;
    });
  };

  const episodesList = Array.from({ length: 50 }, (_, i) => {
    const num = i + 1;
    return `E${num < 10 ? '0' + num : num}`;
  });

  /* 排片归属：集列表按筛选条件收敛，未进入 15 条排片的集灰显可辨识 */
  const visibleEpisodes = episodesList.filter((ep) =>
    episodeFilter === 'all'
      ? true
      : episodeFilter === 'unused'
        ? unusedEpisodes.includes(ep)
        : !unusedEpisodes.includes(ep),
  );
  const isCurrentEpisodeUnused = unusedEpisodes.includes(selectedEpisodeId);

  const isLoadingMode = demoState === 'loading';
  const isStopDisabled = !isLoadingMode && !isUnderstandRunning;

  /* 字体栈来自 fonts.css 的 --font-body（Manrope → chironHeiHK），页面根不覆盖为系统默认 sans，避免 CJK 回落到系统字体 */
  const confirmLeave = () => {
    if (isManualPickMode && !window.confirm('离开当前页？未保存的改动会丢失。')) return;
    navigateTo('start');
  };

  return (
    <div className="h-screen w-full bg-surface-base text-text-primary flex flex-col antialiased select-none overflow-hidden u-page-in">
      {/* Universal Header */}
      <WorkflowHeader
        currentStep={currentStep}
        demoState={demoState}
        onStepChange={handleStepJump}
        onDemoStateChange={setDemoState}
        onOpenSettings={() => toggleSettings(true)}
        onBackToStart={() => navigateTo('start')}
        confirmLeave={confirmLeave}
      />

      {/* Main Workspace Frame */}
      <main className="layout-safe w-full flex-1 flex flex-col p-base gap-base min-h-0 overflow-hidden">
        {/* 并发理解进度条带（仅加载态可见） */}
        {isLoadingMode && (
          <div className="flex items-center gap-base bg-surface-raised border border-border-subtle rounded-xl px-base py-tight shadow-sm shrink-0">
            <div className="relative flex-1 h-1 bg-surface-base overflow-hidden rounded-full">
              <div className="absolute inset-y-0 left-0 w-2/5 bg-brand-primary rounded-full animate-pulse" />
            </div>
            <span className="text-caption font-mono text-brand-primary shrink-0 whitespace-nowrap">
              正在并发理解 {understandProgress}/50 集…
            </span>
          </div>
        )}

        {/* 预检兜底标注：开跑前预检的结论随理解结果一起显示 */}
        {!isLoadingMode && (
          <div className="shrink-0 flex items-start gap-snug bg-status-warning/[0.06] border border-status-warning/25 rounded-md px-snug py-micro">
            <AlertCircle className="w-3.5 h-3.5 text-status-warning mt-micro shrink-0" />
            <span className="text-micro text-text-secondary leading-relaxed">
              预检兜底已生效：E08/E23/E31/E47 对齐裁切 2px（副本单独存放、不可删） · 片尾 2 等比缩放留边 · E26
              人声包络 3.7% 不可收口（已回退字幕分组判定） · E02/E07/E14 帧率不同，切点按源片时间码。
            </span>
          </div>
        )}

        {/* 操作反馈条（停止 / 重新挑选 / 模式切换后的可见结果） */}
        {understandNotice !== '' && (
          <div className="shrink-0 flex items-center justify-between gap-base bg-surface-elevated text-text-secondary border border-border-subtle px-snug py-tight rounded-md shadow-sm">
            <span className="flex items-center gap-tight text-caption">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-brand-primary" />
              <span>{understandNotice}</span>
            </span>
            <button
              type="button"
              onClick={clearNotice}
              title="关闭提示"
              className="w-5 h-5 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-border-subtle transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-elevated"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Top Control Bar */}
        <section className="shrink-0 bg-surface-raised border border-border-subtle rounded-xl px-base py-tight flex items-center justify-between shadow-sm">
          {/* Left: Progress info & Stop button */}
          <div className="flex items-center gap-base">
            <div className="flex items-center gap-tight">
              <span className="text-caption text-text-muted">当前进度：</span>
              <span className="text-body font-mono font-semibold text-brand-primary">
                {isLoadingMode
                  ? `正在理解第 ${understandProgress}/50 集 (模型并发中)`
                  : `已理解 ${understandProgress}/50 集`}
              </span>
            </div>

            {/* 并发进程状态（由 isUnderstandRunning / isUnderstandStopped 驱动） */}
            <span className="flex items-center gap-micro text-caption">
              {isUnderstandRunning ? (
                <>
                  <RefreshCw className="w-3 h-3 text-brand-primary animate-spin" />
                  <span className="font-mono text-brand-primary">并发进程运行中</span>
                </>
              ) : isUnderstandStopped ? (
                <>
                  <Square className="w-3 h-3 text-text-muted fill-current" />
                  <span className="font-mono text-text-muted">已手动停止</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3 h-3 text-status-success" />
                  <span className="font-mono text-text-muted">并发进程已暂停</span>
                </>
              )}
            </span>

            <button
              type="button"
              onClick={stopUnderstand}
              disabled={isStopDisabled}
              className="px-snug py-micro bg-surface-base text-text-secondary border border-border-subtle rounded text-caption flex items-center gap-micro font-medium transition-all duration-150 hover:bg-surface-elevated hover:text-status-error active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-surface-base disabled:hover:text-text-secondary"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>停止</span>
            </button>
          </div>

          {/* Right: Auto/Manual Pick Mode Switcher */}
          <div className="flex items-center gap-tight">
            <span className="text-caption text-text-muted mr-micro">切点挑选模式</span>
            <div className="flex items-center bg-surface-base rounded-md p-micro border border-border-subtle">
              <button
                type="button"
                onClick={() => toggleManualPickMode(false)}
                className={`px-snug py-micro rounded text-caption font-medium transition-all duration-150 flex items-center gap-micro focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base ${
                  !isManualPickMode
                    ? 'bg-surface-elevated text-brand-primary font-semibold shadow-sm'
                    : 'text-text-muted hover:text-text-secondary'
                }`}
              >
                <span>自动挑选</span>
                <span className="w-1.5 h-1.5 rounded-full bg-brand-primary inline-block"></span>
              </button>
              <button
                type="button"
                onClick={() => toggleManualPickMode(true)}
                className={`px-snug py-micro rounded text-caption font-medium transition-all duration-150 focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base ${
                  isManualPickMode
                    ? 'bg-surface-elevated text-brand-primary font-semibold shadow-sm'
                    : 'text-text-muted hover:text-text-secondary'
                }`}
              >
                手动挑选
              </button>
            </div>
          </div>
        </section>

        {/* Dual Cards Section: Top Half */}
        <div className="relative shrink-0">
          {/* 并发识别 spinner 覆层（加载态）：背景层不拦截交互，仅停止按钮可点 */}
          {isLoadingMode && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-surface-base/60 backdrop-blur-[2px] pointer-events-none">
              <div className="flex flex-col items-center gap-tight">
                <RefreshCw className="w-6 h-6 text-brand-primary animate-spin" />
                <span className="text-caption font-mono text-brand-primary">模型并发识别中…</span>
                <button
                  type="button"
                  onClick={stopUnderstand}
                  className="pointer-events-auto mt-micro px-snug py-tight bg-surface-elevated text-text-secondary border border-border-subtle rounded-md text-caption font-medium transition-all duration-150 hover:text-status-error hover:bg-surface-raised active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                >
                  停止本次理解
                </button>
              </div>
            </div>
          )}

          <section className="grid grid-cols-2 gap-base relative">
            {/* Left Card: 精彩开头 */}
            <div
              onClick={() => focusSubtitle('sub-3')}
              className={`bg-surface-base border rounded-xl p-base flex flex-col justify-between shadow-sm transition-all cursor-pointer group ${
                activeSubtitleId === 'sub-3'
                  ? 'border-brand-primary ring-1 ring-brand-primary/40'
                  : 'border-border-subtle hover:border-border-strong'
              }`}
            >
              <div>
                {/* Card Header & Badge */}
                <div className="flex items-center justify-between pb-tight border-b border-border-subtle">
                  <div className="flex items-center gap-tight">
                    <span className="font-semibold text-body text-text-primary flex items-center gap-micro">
                      <Sparkles className="w-4 h-4 text-brand-primary" />
                      精彩开头
                    </span>
                    {isManualPickMode && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCardSelection(1);
                        }}
                        className={`px-micro py-micro rounded text-caption font-semibold border transition-all duration-150 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base ${
                          card1SelectedState === 'selected'
                            ? 'bg-brand-primary/20 text-brand-primary border-brand-primary/40'
                            : 'bg-surface-raised text-text-muted border-border-subtle hover:text-text-secondary'
                        }`}
                      >
                        {card1SelectedState === 'selected' ? '已选' : '候选'}
                      </button>
                    )}
                  </div>
                  <span className="text-caption font-mono text-text-muted">F7 @ 12.5s</span>
                </div>

                {/* Main Card Body (Thumbnail + Complete 2-line dialogue) */}
                <div className="flex gap-base mt-snug">
                  {/* 4:3 Thumbnail */}
                  <div className="w-24 aspect-[4/3] rounded-lg overflow-hidden bg-surface-raised border border-border-subtle shrink-0 relative">
                    {resolveCardImage('start') ? (
                      <img
                        src={resolveCardImage('start') as string}
                        alt="精彩开头镜头缩略图"
                        onError={() => handleImageError('start')}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-text-muted">
                        <FileText className="w-4 h-4" />
                      </div>
                    )}
                    <span className="absolute bottom-1 right-1 px-micro py-micro bg-surface-base/80 rounded text-caption font-mono text-text-secondary">
                      EP12
                    </span>
                  </div>

                  {/* Dialogue Text (2 complete lines) + Reason */}
                  <div className="flex-1 flex flex-col justify-between">
                    <div>
                      <p className="text-body font-medium text-text-primary leading-relaxed">
                        「你是我见过最倔强的人，
                        <br />
                        但今天你绝对走不出这扇门！」
                      </p>
                      <p className="text-caption text-text-muted mt-micro">
                        推荐理由：情绪爆发点，前3秒留存率历史均值 78%
                      </p>
                    </div>

                    {/* Bottom tags & Audition button */}
                    <div className="flex items-center justify-between pt-micro">
                      <span className="px-snug py-micro bg-brand-primary/10 text-brand-primary rounded text-caption font-mono font-medium border border-brand-primary/20">
                        用于第 3 条
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleWaveform('start');
                        }}
                        className="px-snug py-micro bg-surface-raised text-text-primary rounded text-caption border border-border-subtle flex items-center gap-micro font-medium transition-all duration-150 hover:bg-surface-elevated active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-brand-primary" />
                        <span>{isStartWaveformOpen ? '收起波形' : '听这一句'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* In-place Expandable Waveform Panel */}
              {isStartWaveformOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mt-snug pt-snug border-t border-border-subtle"
                >
                  <div className="flex items-center justify-between text-caption font-mono text-text-muted mb-micro">
                    <span>← 前 5s 铺垫</span>
                    <span className="text-brand-primary font-semibold">当前句音频波形 (12.5s)</span>
                    <span>后 5s 衔接 →</span>
                  </div>
                  {/* SVG Mock Waveform */}
                  <div className="w-full h-10 bg-surface-raised rounded-md border border-border-subtle flex items-center px-base gap-micro">
                    {WAVEFORM_BARS.map((i) => {
                      const isCenter = i >= 18 && i <= 30;
                      const h = isCenter ? 24 + ((i * 7) % 14) : 6 + ((i * 3) % 12);
                      return (
                        <div
                          key={i}
                          style={{ height: `${h}px` }}
                          className={`flex-1 rounded-full transition-colors ${
                            isCenter ? 'bg-brand-primary' : 'bg-border-strong'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-end gap-tight mt-tight">
                    <button
                      type="button"
                      onClick={() => toggleWaveform('start')}
                      className="px-snug py-micro bg-surface-raised text-text-secondary rounded text-caption border border-border-subtle transition-all duration-150 hover:bg-surface-elevated hover:text-text-primary active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                    >
                      收起波形
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right Card: 最佳结尾 */}
            <div
              onClick={() => focusSubtitle('sub-8')}
              className={`bg-surface-base border rounded-xl p-base flex flex-col justify-between shadow-sm transition-all cursor-pointer group ${
                activeSubtitleId === 'sub-8'
                  ? 'border-brand-primary ring-1 ring-brand-primary/40'
                  : 'border-border-subtle hover:border-border-strong'
              }`}
            >
              <div>
                {/* Card Header & Badge */}
                <div className="flex items-center justify-between pb-tight border-b border-border-subtle">
                  <div className="flex items-center gap-tight">
                    <span className="font-semibold text-body text-text-primary flex items-center gap-micro">
                      <Sparkles className="w-4 h-4 text-brand-primary" />
                      最佳结尾
                    </span>
                    {isManualPickMode && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCardSelection(2);
                        }}
                        className={`px-micro py-micro rounded text-caption font-semibold border transition-all duration-150 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base ${
                          card2SelectedState === 'selected'
                            ? 'bg-brand-primary/20 text-brand-primary border-brand-primary/40'
                            : 'bg-surface-raised text-text-muted border-border-subtle hover:text-text-secondary'
                        }`}
                      >
                        {card2SelectedState === 'selected' ? '已选' : '候选'}
                      </button>
                    )}
                  </div>
                  <span className="text-caption font-mono text-text-muted">F38 @ 54.1s</span>
                </div>

                {/* Main Card Body */}
                <div className="flex gap-base mt-snug">
                  {/* 4:3 Thumbnail */}
                  <div className="w-24 aspect-[4/3] rounded-lg overflow-hidden bg-surface-raised border border-border-subtle shrink-0 relative">
                    {resolveCardImage('end') ? (
                      <img
                        src={resolveCardImage('end') as string}
                        alt="最佳结尾镜头缩略图"
                        onError={() => handleImageError('end')}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-text-muted">
                        <FileText className="w-4 h-4" />
                      </div>
                    )}
                    <span className="absolute bottom-1 right-1 px-micro py-micro bg-surface-base/80 rounded text-caption font-mono text-text-secondary">
                      EP12
                    </span>
                  </div>

                  {/* Dialogue Text (2 complete lines) + Reason */}
                  <div className="flex-1 flex flex-col justify-between">
                    <div>
                      <p className="text-body font-medium text-text-primary leading-relaxed">
                        「再见了，
                        <br />
                        这里本来就没有任何值得我留恋的东西。」
                      </p>
                      <p className="text-caption text-text-muted mt-micro">
                        推荐理由：戛然而止留悬念，引发追剧点击欲望
                      </p>
                    </div>

                    {/* Bottom tags & Audition button */}
                    <div className="flex items-center justify-between pt-micro">
                      <span className="px-snug py-micro bg-brand-primary/10 text-brand-primary rounded text-caption font-mono font-medium border border-brand-primary/20">
                        用于第 3 条
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleWaveform('end');
                        }}
                        className="px-snug py-micro bg-surface-raised text-text-primary rounded text-caption border border-border-subtle flex items-center gap-micro font-medium transition-all duration-150 hover:bg-surface-elevated active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-brand-primary" />
                        <span>{isEndWaveformOpen ? '收起波形' : '听这一句'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* In-place Expandable Waveform Panel */}
              {isEndWaveformOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mt-snug pt-snug border-t border-border-subtle"
                >
                  <div className="flex items-center justify-between text-caption font-mono text-text-muted mb-micro">
                    <span>← 前 5s 铺垫</span>
                    <span className="text-brand-primary font-semibold">断句结尾波形 (54.1s)</span>
                    <span>后 5s 留白 →</span>
                  </div>
                  {/* SVG Mock Waveform */}
                  <div className="w-full h-10 bg-surface-raised rounded-md border border-border-subtle flex items-center px-base gap-micro">
                    {WAVEFORM_BARS.map((i) => {
                      const isCenter = i >= 20 && i <= 34;
                      const h = isCenter ? 26 + ((i * 5) % 12) : 5 + ((i * 4) % 10);
                      return (
                        <div
                          key={i}
                          style={{ height: `${h}px` }}
                          className={`flex-1 rounded-full transition-colors ${
                            isCenter ? 'bg-brand-primary' : 'bg-border-strong'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-end gap-tight mt-tight">
                    <button
                      type="button"
                      onClick={() => toggleWaveform('end')}
                      className="px-snug py-micro bg-surface-raised text-text-secondary rounded text-caption border border-border-subtle transition-all duration-150 hover:bg-surface-elevated hover:text-text-primary active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                    >
                      收起波形
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Subtitle Timeline Area: Bottom Half */}
        <section className="flex-1 ui-card flex overflow-hidden shadow-sm min-h-0">
          {/* Left fixed episode list (E01..E50) */}
          <aside className="w-[168px] bg-surface-raised border-r border-border-strong flex flex-col shrink-0 min-h-0">
            <div className="px-snug py-tight border-b border-border-subtle text-caption font-semibold text-text-muted">
              集列表
            </div>
            {/* 计数 chip：全部 / 已用 / 未用，选中用琥珀描边（非实心） */}
            <div className="px-micro py-micro border-b border-border-subtle grid grid-cols-3 gap-micro text-micro">
              {(['all', 'used', 'unused'] as const).map((f) => {
                const count =
                  f === 'all'
                    ? episodesList.length
                    : f === 'unused'
                      ? unusedEpisodes.length
                      : episodesList.length - unusedEpisodes.length;
                const isSelected = episodeFilter === f;
                const label = f === 'all' ? '全部' : f === 'used' ? '已用' : '未用';
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setEpisodeFilter(f)}
                    aria-pressed={isSelected}
                    className={`u-t-fade py-micro rounded border text-center flex flex-col items-center justify-center leading-tight font-medium transition-colors active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${
                      isSelected
                        ? 'border-brand-primary bg-brand-primary/10 text-brand-primary'
                        : 'border-border-subtle bg-surface-base text-text-secondary hover:border-border-strong'
                    }`}
                  >
                    <span className="text-micro">{label}</span>
                    <span className="u-num font-mono text-caption">{count}</span>
                  </button>
                );
              })}
            </div>
            {/* 列表底部统计 */}
            <div className="text-caption text-text-muted px-snug py-micro border-b border-border-subtle whitespace-nowrap">
              已用 <span className="u-num font-mono">{episodesList.length - unusedEpisodes.length}</span> 集
              <span className="mx-micro text-border-strong">/</span>
              未用 <span className="u-num font-mono">{unusedEpisodes.length}</span> 集
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border-subtle/50 font-mono text-caption">
              {visibleEpisodes.length === 0 ? (
                <div className="px-snug py-tight text-text-muted text-caption font-body leading-relaxed">
                  无符合条件的集
                </div>
              ) : (
                visibleEpisodes.map((ep, idx) => {
                  const isSelected = ep === selectedEpisodeId;
                  const isUnused = unusedEpisodes.includes(ep);
                  return (
                    <button
                      key={ep}
                      type="button"
                      onClick={() => selectEpisode(ep)}
                      style={{ animationDelay: `${Math.min(idx, 11) * 30}ms` }}
                      className={`u-row-in w-full py-micro px-snug text-left transition-colors flex items-center justify-between focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${
                        isSelected
                          ? 'bg-brand-primary text-text-inverse font-bold'
                          : isUnused
                            ? 'opacity-45 hover:opacity-70 transition-opacity duration-[80ms] hover:bg-surface-elevated'
                            : 'hover:bg-surface-elevated hover:text-text-primary'
                      }`}
                    >
                      <span className={isUnused && !isSelected ? 'text-text-muted' : undefined}>{ep}</span>
                      {isSelected ? (
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-text-inverse" />
                      ) : isUnused ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-text-muted/50 shrink-0"></span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Subtitle Rows sorted by timecode */}
          <div className="flex-1 min-w-0 flex flex-col min-h-0">
            <div className="px-snug py-tight border-b border-border-subtle flex items-center justify-between gap-snug shrink-0">
              <span className="text-caption font-semibold text-text-muted">台词 / 分句</span>
              <span className="text-micro font-mono text-text-muted u-num">
                {selectedEpisodeId} · {subtitleLines.length} 句
              </span>
            </div>
            <div ref={timelineRef} className="flex-1 min-h-0 overflow-y-auto p-snug space-y-micro">
            {/* 未进入排片集的台词提示（仅当当前选中集未使用） */}
            {!isLoadingMode && isCurrentEpisodeUnused && (
              <div className="u-rise-in mb-micro px-snug py-tight rounded-md bg-surface-raised border border-border-subtle text-caption text-text-muted flex items-center gap-micro">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-status-warning" />
                <span>本集（{selectedEpisodeId}）未进入最终排片，台词仅作参考</span>
              </div>
            )}
            {isLoadingMode ? (
              /* 加载态：全站统一骨架（静态底 + 扫光），不再用透明度脉冲 */
              <Skeleton rows={7} />
            ) : subtitleLines.length === 0 ? (
              /* 空态：本集未返回台词，提供重新理解的出口 */
              <div className="ui-empty min-h-40">
                <AlertCircle className="w-6 h-6 text-status-warning" />
                <span className="ui-text-caption">本集尚未返回台词，无法定位切点</span>
                <button type="button" onClick={reunderstand} className="ui-btn ui-btn--primary">
                  <RotateCcw className="w-3.5 h-3.5" />
                  重新理解本集
                </button>
              </div>
            ) : (
              subtitleLines.map((sub) => {
                const isActive = sub.id === activeSubtitleId;
                return (
                  <div
                    key={sub.id}
                    data-sub={sub.id}
                    onClick={() => selectSubtitle(sub.id)}
                    className={`p-snug rounded-md border transition-all cursor-pointer flex items-center justify-between gap-base ${
                      isActive
                        ? 'bg-brand-primary/15 border-brand-primary text-text-primary font-medium shadow-sm'
                        : 'bg-surface-base border-border-subtle text-text-secondary hover:bg-surface-raised hover:text-text-primary'
                    }`}
                  >
                    <div className="flex items-center gap-base min-w-0">
                      <span className="font-mono text-caption text-brand-primary shrink-0 font-medium">
                        {sub.timecode}
                      </span>
                      <span className="text-body truncate">{sub.text}</span>
                    </div>

                    <div className="flex items-center gap-snug shrink-0">
                      {sub.id === 'sub-3' && (
                        <span className="px-micro py-micro bg-brand-primary/20 text-brand-primary rounded text-caption font-mono">
                          匹配卡片开头
                        </span>
                      )}
                      {sub.id === 'sub-8' && (
                        <span className="px-micro py-micro bg-brand-primary/20 text-brand-primary rounded text-caption font-mono">
                          匹配卡片结尾
                        </span>
                      )}
                      <button
                        type="button"
                        title="把上方卡片定位到这句台词"
                        onClick={(e) => {
                          e.stopPropagation();
                          focusSubtitle(sub.id);
                        }}
                        className="px-micro py-micro rounded text-caption text-text-muted transition-colors hover:text-brand-primary hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                      >
                        微调
                      </button>
                    </div>
                  </div>
                );
              })
            )}
            </div>
          </div>
        </section>

        {/* Bottom Bar */}
        <footer className="shrink-0 w-full ui-card px-base py-tight flex items-center justify-between shadow-sm">
          <button
            type="button"
            onClick={resetPicks}
            title="退出手动挑选并恢复模型推荐"
            className="ui-btn ui-btn--secondary"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重新挑选</span>
          </button>

          <button
            type="button"
            onClick={handleNextStep}
            className="ui-btn ui-btn--primary ui-btn--md"
          >
            <span>生成切点</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </footer>
      </main>

      {/* Settings Drawer Overlay */}
      <SettingsDrawer
        isOpen={isSettingsOpen}
        onClose={() => toggleSettings(false)}
        materialPath={settingsMaterialPath}
        draftPath={settingsDraftPath}
        jianyingVersion={settingsJianyingVersion}
        logRetentionDays={settingsLogRetentionDays}
        aiTestStatus={aiTestStatus}
        aiTestMessage={aiTestMessage}
        aiModelListOpen={aiModelListOpen}
        rolePickModel={rolePickModel}
        roleCopyModel={roleCopyModel}
        roleSubtitleModel={roleSubtitleModel}
        onTestConnection={testAiConnection}
        onFetchModels={fetchAiModels}
        onSetRoleModel={setRoleModel}
      />

      {/* Draft Modal Overlay */}
      <DraftModal
        isOpen={isDraftModalOpen}
        onClose={() => toggleDraftModal(false)}
        onConfirm={() => {
          toggleDraftModal(false);
          setDemoState('normal');
        }}
      />
    </div>
  );
}
