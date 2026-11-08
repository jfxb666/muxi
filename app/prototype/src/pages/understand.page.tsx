import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { WorkflowHeader } from '@components/workflow-header';
import { SettingsDrawer } from '@components/settings-drawer';
import { navigateTo } from '../core/navigation';
import { Skeleton } from '../components/ui/skeleton';
import { EmptyState } from '../components/ui/empty-state';
import { PathText } from '../components/ui/path-text';
import { useUiMotionPresets } from '../components/ui/motion';
import { useUnderstandStore } from '../stores/understand.store';
import {
  episodesOf,
  formatClipped,
  planEndpointCards,
  sentenceBars,
  subsOfEpisode,
} from '../utils/transcript-mapping';
import { AlertCircle, ChevronRight, RefreshCw } from 'lucide-react';

/**
 * 理解与选点屏(M2):数据全部来自 M1 产线产物(desktop.pipelineArtifacts)。
 * 集列表 ← offsets.files,台词表 ← subs_abs.tsv,切点候选 ← plan.tsv(机制级排条);
 * 句分布图为字幕句密度实算(非语音波形)。置信度 / 剧情三段 / 高光候选等内容级能力
 * M1/M2 未实现,一律「未接 / —」,不造数。原 E12 固定演示台词、假波形、demoState 已删。
 */
export default function UnderstandPage() {
  /* ---- 状态：全部来自本页专属 store（快照可按字段注入） ---- */
  const motionPresets = useUiMotionPresets();
  const currentStep = useUnderstandStore((s) => s.currentStep);
  const isSettingsOpen = useUnderstandStore((s) => s.isSettingsOpen);
  const artifacts = useUnderstandStore((s) => s.artifacts);
  const loadStatus = useUnderstandStore((s) => s.loadStatus);
  const loadError = useUnderstandStore((s) => s.loadError);
  const selectedEpisodeId = useUnderstandStore((s) => s.selectedEpisodeId);
  const activeSubtitleId = useUnderstandStore((s) => s.activeSubtitleId);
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
  const toggleSettings = useUnderstandStore((s) => s.toggleSettings);
  const loadFromArtifacts = useUnderstandStore((s) => s.loadFromArtifacts);
  const selectSubtitle = useUnderstandStore((s) => s.selectSubtitle);
  const selectEpisode = useUnderstandStore((s) => s.selectEpisode);
  const setEpisodeFilter = useUnderstandStore((s) => s.setEpisodeFilter);
  const testAiConnection = useUnderstandStore((s) => s.testAiConnection);
  const fetchAiModels = useUnderstandStore((s) => s.fetchAiModels);
  const setRoleModel = useUnderstandStore((s) => s.setRoleModel);

  const timelineRef = useRef<HTMLDivElement>(null);

  /* 挂载即读取产线产物(浏览器直开时 store 记「未接:需桌面应用」) */
  useEffect(() => {
    void loadFromArtifacts();
  }, [loadFromArtifacts]);

  /* 设置抽屉的键盘关闭路径(与 X 按钮并行) */
  useEffect(() => {
    if (!isSettingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') toggleSettings(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSettingsOpen, toggleSettings]);

  /* ---- 派生:纯函数换算,不造数 ---- */
  const episodes = episodesOf(artifacts);
  const cards = planEndpointCards(artifacts);
  const selectedN = Number(selectedEpisodeId);
  const subs = Number.isFinite(selectedN) ? subsOfEpisode(artifacts, selectedN) : [];
  const selectedEpisode = episodes.find((ep) => String(ep.n) === selectedEpisodeId) ?? null;
  const bars = sentenceBars(subs, selectedEpisode?.dur ?? null);
  const usedEpisodes = episodes.filter((ep) => ep.usedCount > 0).length;
  const visibleEpisodes = episodes.filter((ep) =>
    episodeFilter === 'all'
      ? true
      : episodeFilter === 'unused'
        ? ep.usedCount === 0
        : ep.usedCount > 0,
  );

  /* 产物已就绪且产线跑过(ok)。刷新拉取中仍保留旧内容,只有 error 才降级 */
  const hasArtifacts = artifacts !== null;
  const pipelineRan = hasArtifacts && artifacts.ok && loadStatus !== 'error';
  const isRefreshing = loadStatus === 'loading' && hasArtifacts;
  const missing = artifacts?.missing ?? [];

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

  const handleGoImport = () => {
    setCurrentStep(1);
    navigateTo('import');
  };

  /* 字体栈来自 fonts.css 的 --font-body（Manrope → chironHeiHK），页面根不覆盖为系统默认 sans，避免 CJK 回落到系统字体 */

  /** 台词行 data-sub 定位 id(与渲染处同一构造规则) */
  const subIdOf = (index: number) => `sub-${selectedN}-${index}`;

  /** 点击候选卡 → 选中「开头句文本一致」的台词行并滚动到位(纯文本匹配,机制级联动) */
  const focusSubtitleByOpen = (openText: string) => {
    const target = openText.trim();
    if (!target) return;
    const index = subs.findIndex((sub) => sub.text.trim() === target);
    if (index < 0) return;
    const id = subIdOf(index);
    selectSubtitle(id);
    const node = timelineRef.current?.querySelector<HTMLElement>(`[data-sub="${id}"]`);
    if (!node) return;
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  return (
    <div className="h-screen w-full bg-surface-base text-text-primary flex flex-col antialiased select-none overflow-hidden u-page-in">
      {/* Universal Header（demoState 演示态已删:页内不再持有,共享头部的演示切换对本页为 no-op） */}
      <WorkflowHeader
        currentStep={currentStep}
        onStepChange={handleStepJump}
        onOpenSettings={() => toggleSettings(true)}
        onBackToStart={() => navigateTo('start')}
      />

      {/* Main Workspace Frame */}
      <main className="layout-safe w-full flex-1 flex flex-col p-base gap-base min-h-0 overflow-hidden">
        {!pipelineRan ? (
          /* ---- 非就绪态:首次加载 / 未接桌面壳 / 尚未运行产线(空态走 EmptyState,不造数) ---- */
          <div className="flex-1 flex items-center justify-center">
            {!hasArtifacts && (loadStatus === 'none' || loadStatus === 'loading') ? (
              <div className="ui-card px-base py-base flex flex-col items-center gap-snug min-w-80">
                <RefreshCw className="w-5 h-5 text-brand-primary animate-spin" />
                <span className="ui-text-caption text-text-secondary">正在读取产线产物…</span>
                <Skeleton rows={2} className="w-56" />
              </div>
            ) : loadStatus === 'error' ? (
              <div className="min-w-80 max-w-[520px]">
                <EmptyState
                  icon={<AlertCircle className="w-6 h-6 text-status-error" />}
                  title="读取产线产物失败"
                  description={loadError || '未接:需桌面应用——理解页数据来自本机产线产物,浏览器直开无法读取'}
                />
              </div>
            ) : (
              <div className="min-w-80 max-w-[520px]">
                <EmptyState
                  icon={<AlertCircle className="w-6 h-6 text-status-warning" />}
                  title="尚未运行产线"
                  description={`理解页数据来自产线产物（plan / offsets / subs_abs）${artifacts?.error ? ` · ${artifacts.error}` : ''}`}
                  action={
                    <button type="button" onClick={handleGoImport} className="ui-btn ui-btn--primary">
                      去导入页运行产线
                    </button>
                  }
                />
              </div>
            )}
          </div>
        ) : (
          <>
            {/* 产物来源行(workDir 真实路径,PathText 中置省略)+ 手动刷新 */}
            <div className="shrink-0 flex items-center justify-between gap-base min-w-0">
              <span className="text-caption text-text-muted truncate min-w-0 flex items-baseline gap-micro">
                产物目录：
                <PathText path={artifacts?.workDir ?? ''} maxChars={64} />
              </span>
              <button
                type="button"
                onClick={() => void loadFromArtifacts()}
                disabled={isRefreshing}
                className="shrink-0 px-snug py-micro bg-surface-raised text-text-secondary rounded-sm text-caption border border-border-subtle flex items-center gap-micro font-medium transition-all duration-150 hover:bg-surface-elevated hover:text-text-primary active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>刷新产物</span>
              </button>
            </div>

            {/* 产物缺失提示(来自 bridge 的 missing 列表,真实数据) */}
            {missing.length > 0 && (
              <div className="shrink-0 flex items-start gap-snug bg-status-warning/[0.06] border border-status-warning/25 rounded-md px-snug py-micro">
                <AlertCircle className="w-3.5 h-3.5 text-status-warning mt-micro shrink-0" />
                <span className="text-micro text-text-secondary leading-relaxed">
                  产物缺失：{missing.join('、')}
                </span>
              </div>
            )}

            {/* 切点候选(机制级) ← plan.tsv:无图、无推荐理由/置信度,仅切点字段 */}
            <section className="shrink-0 ui-card flex flex-col overflow-hidden shadow-sm">
              <div className="px-snug py-tight border-b border-border-subtle flex items-center justify-between gap-snug">
                <span className="text-caption font-semibold text-text-muted">切点候选（机制级）</span>
                <span className="text-micro font-mono text-text-muted u-num">
                  {cards.length} 条 · 无内容级判断
                </span>
              </div>
              {/* 首屏列表走 W1 listStagger(30ms 错峰,子项 ≤200ms;reduced-motion 只剩 opacity) */}
              <motion.div
                variants={motionPresets.listStagger}
                initial="hidden"
                animate="visible"
                className="max-h-56 overflow-y-auto p-snug grid grid-cols-2 gap-snug content-start"
              >
                {cards.length === 0 ? (
                  <div className="col-span-2 min-h-24">
                    <EmptyState
                      icon={<AlertCircle className="w-5 h-5 text-status-warning" />}
                      title="未生成切点"
                      description="产线 plan.tsv 尚未输出切点;运行产线后这里显示机制级候选"
                    />
                  </div>
                ) : (
                  cards.map((card) => (
                    <motion.button
                      key={card.no}
                      variants={motionPresets.pageVariants}
                      type="button"
                      onClick={() => focusSubtitleByOpen(card.open)}
                      title="定位到开头句所在台词行"
                      className="text-left rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-micro cursor-pointer transition-colors hover:border-border-strong hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
                    >
                      <span className="flex items-center justify-between gap-snug">
                        <span className="text-caption font-semibold text-text-primary truncate">
                          第 <span className="u-num font-mono">{card.no}</span> 条 · {card.title || '—'}
                        </span>
                        <span className="text-micro font-mono text-text-muted shrink-0 u-num">
                          {card.startPoint}
                        </span>
                      </span>
                      <span className="text-caption text-text-primary leading-relaxed">
                        <span className="text-text-muted">开头句：</span>
                        {card.open || '—'}
                      </span>
                      <span className="text-caption text-text-secondary leading-relaxed">
                        <span className="text-text-muted">结尾句：</span>
                        {card.endq || '—'}
                      </span>
                      <span className="text-micro font-mono text-text-muted u-num">终点 {card.endPoint}</span>
                    </motion.button>
                  ))
                )}
              </motion.div>
            </section>

            {/* 句分布图 ← subs_abs 按选中集实算(明确标注非语音波形,不造波形数据) */}
            <section className="shrink-0 ui-card px-snug py-tight flex flex-col gap-micro shadow-sm">
              <div className="flex items-center justify-between gap-snug flex-wrap">
                <span className="text-caption font-semibold text-text-muted">
                  句分布图 ·{' '}
                  <span className="font-mono">
                    {(selectedEpisode?.name ?? selectedEpisodeId) || '未选集'}
                  </span>
                </span>
                <span className="text-micro font-mono text-text-muted">
                  字幕句分布（非语音波形）· 48 桶 · {subs.length} 句
                </span>
              </div>
              {subs.length === 0 ? (
                <div className="h-10 rounded-md bg-surface-raised border border-border-subtle flex items-center justify-center">
                  <span className="text-caption text-text-muted">本集无字幕数据，无法生成句分布</span>
                </div>
              ) : (
                <div
                  aria-hidden="true"
                  className="w-full h-12 bg-surface-raised rounded-md border border-border-subtle flex items-end gap-micro px-base py-micro"
                >
                  {bars.map((value, index) => (
                    <div
                      key={index}
                      style={{ height: `${Math.max(2, Math.round(value * 36))}px` }}
                      className={`flex-1 rounded-full transition-colors ${
                        value > 0 ? 'bg-brand-primary/40 hover:bg-brand-primary/75' : 'bg-border-subtle'
                      }`}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Subtitle Timeline Area: Left episodes (real offsets.files) + Right rows (subs_abs) */}
            <section className="flex-1 ui-card flex overflow-hidden shadow-sm min-h-0">
              {/* Left fixed episode list */}
              <aside className="w-[168px] bg-surface-raised border-r border-border-strong flex flex-col shrink-0 min-h-0">
                <div className="px-snug py-tight border-b border-border-subtle text-caption font-semibold text-text-muted">
                  集列表
                </div>
                {/* 计数 chip：全部 / 已用 / 未用,实算自 plan 行引用 */}
                <div className="px-micro py-micro border-b border-border-subtle grid grid-cols-3 gap-micro text-micro">
                  {(['all', 'used', 'unused'] as const).map((f) => {
                    const count =
                      f === 'all'
                        ? episodes.length
                        : f === 'unused'
                          ? episodes.length - usedEpisodes
                          : usedEpisodes;
                    const isSelected = episodeFilter === f;
                    const label = f === 'all' ? '全部' : f === 'used' ? '已用' : '未用';
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setEpisodeFilter(f)}
                        aria-pressed={isSelected}
                        className={`u-t-fade py-micro rounded-sm border text-center flex flex-col items-center justify-center leading-tight font-medium transition-colors active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${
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
                  已用 <span className="u-num font-mono">{usedEpisodes}</span> 集
                  <span className="mx-micro text-border-strong">/</span>
                  未用 <span className="u-num font-mono">{episodes.length - usedEpisodes}</span> 集
                </div>
                {/* 集列表同样走 listStagger:筛选切换(全/已/未)重挂载后重放错峰入场 */}
                <motion.div
                  key={episodeFilter}
                  variants={motionPresets.listStagger}
                  initial="hidden"
                  animate="visible"
                  className="flex-1 min-h-0 overflow-y-auto divide-y divide-border-subtle/50 font-mono text-caption"
                >
                  {episodes.length === 0 ? (
                    <div className="px-snug py-tight text-text-muted text-caption font-body leading-relaxed">
                      无集数据（产物缺 offsets.json）
                    </div>
                  ) : visibleEpisodes.length === 0 ? (
                    <div className="px-snug py-tight text-text-muted text-caption font-body leading-relaxed">
                      无符合条件的集
                    </div>
                  ) : (
                    visibleEpisodes.map((ep) => {
                      const epId = String(ep.n);
                      const isSelected = epId === selectedEpisodeId;
                      const isUnused = ep.usedCount === 0;
                      return (
                        <motion.button
                          key={epId}
                          variants={motionPresets.pageVariants}
                          type="button"
                          onClick={() => selectEpisode(epId)}
                          className={`w-full py-micro px-snug text-left transition-colors flex items-center justify-between gap-micro focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${
                            isSelected
                              ? 'bg-brand-primary text-text-inverse font-bold'
                              : isUnused
                                ? 'opacity-45 hover:opacity-70 transition-opacity duration-[80ms] hover:bg-surface-elevated'
                                : 'hover:bg-surface-elevated hover:text-text-primary'
                          }`}
                        >
                          <span
                            className={`truncate ${isUnused && !isSelected ? 'text-text-muted' : undefined}`}
                            title={ep.name}
                          >
                            {ep.name}
                          </span>
                          {isSelected ? (
                            <span className="inline-block w-1.5 h-1.5 rounded-full bg-text-inverse shrink-0" />
                          ) : isUnused ? (
                            <span className="w-1.5 h-1.5 rounded-full bg-text-muted/50 shrink-0"></span>
                          ) : null}
                        </motion.button>
                      );
                    })
                  )}
                </motion.div>
              </aside>

              {/* Right Subtitle Rows sorted by timecode */}
              <div className="flex-1 min-w-0 flex flex-col min-h-0">
                <div className="px-snug py-tight border-b border-border-subtle flex items-center justify-between gap-snug shrink-0">
                  <span className="text-caption font-semibold text-text-muted">台词 / 分句</span>
                  <span className="text-micro font-mono text-text-muted u-num truncate">
                    {selectedEpisode?.name ?? (selectedEpisodeId || '未选集')} · {subs.length} 句
                  </span>
                </div>
                <div ref={timelineRef} className="flex-1 min-h-0 overflow-y-auto p-snug space-y-micro">
                  {/* 本集未被任何切点引用(实算自 plan 行):台词仅作参考 */}
                  {selectedEpisode && selectedEpisode.usedCount === 0 && (
                    <div className="mb-micro px-snug py-tight rounded-md bg-surface-raised border border-border-subtle text-caption text-text-muted flex items-center gap-micro">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-status-warning" />
                      <span>本集未被任何切点引用（plan.tsv 无起/终点落在该集），台词仅作参考</span>
                    </div>
                  )}
                  {subs.length === 0 ? (
                    /* 空态:产线 subs_abs.tsv 未输出该集(不做假数据) */
                    <EmptyState
                      icon={<AlertCircle className="w-6 h-6 text-status-warning" />}
                      title="本集无字幕数据"
                      description="subs_abs.tsv 未输出该集;运行产线后按集展示真实分句"
                    />
                  ) : (
                    subs.map((sub, index) => {
                      const id = subIdOf(index);
                      const isActive = id === activeSubtitleId;
                      return (
                        <div
                          key={id}
                          data-sub={id}
                          onClick={() => selectSubtitle(id)}
                          className={`h-8 px-snug rounded-md border transition-all cursor-pointer flex items-center gap-base ${
                            isActive
                              ? 'bg-brand-primary/15 border-brand-primary/50 text-text-primary font-medium shadow-sm'
                              : 'bg-surface-base border-border-subtle text-text-secondary hover:bg-surface-raised hover:text-text-primary'
                          }`}
                        >
                          {/* 时间码取文件内 a(分:秒.s)等宽右对齐;03_merge 不输出置信度,不设 conf 列 */}
                          <span className="font-mono text-caption text-brand-primary shrink-0 font-medium w-16 text-right u-num">
                            {formatClipped(sub.a)}
                          </span>
                          <span className="text-body truncate">{sub.text}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </section>

            {/* Bottom Bar */}
            <footer className="shrink-0 w-full ui-card px-base py-tight flex items-center justify-end shadow-sm">
              <button
                type="button"
                onClick={handleNextStep}
                className="ui-btn ui-btn--primary ui-btn--md"
              >
                <span>生成切点</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </footer>
          </>
        )}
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
    </div>
  );
}
