import React, { useEffect, useRef, useState } from 'react';
import { useAiStore, PLOT_STAGES, NARRATION_OVERLAY, type AiBlockMeta } from '../stores/ai.store';
import { useAppStore } from '../stores/app.store';
import { useStartStore, type TemplatePreset } from '../stores/start.store';
import { navigateTo } from '../core/navigation';
import { TemplateOverlay } from './template-overlay';
import {
  ArrowUpRight,
  Check,
  FileText,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';

const STATE_STYLE: Record<
  string,
  { text: string; dot: string; label: (meta: AiBlockMeta, batchDone: number, total: number) => string }
> = {
  idle: {
    text: 'text-text-muted',
    dot: 'bg-text-muted',
    label: () => '未运行',
  },
  running: {
    text: 'text-brand-primary',
    dot: 'bg-brand-primary',
    label: (_m, done, total) => `运行中（第 ${Math.min(done + 1, total)}/${total} 批）`,
  },
  done: {
    text: 'text-status-success',
    dot: 'bg-status-success',
    label: (m) => `已完成（${m.doneAt}）`,
  },
  failed: {
    text: 'text-status-error',
    dot: 'bg-status-error',
    label: (m) => `失败（${m.error}）`,
  },
};

function StatePill({ meta, batchDone, total }: { meta: AiBlockMeta; batchDone: number; total: number }) {
  const style = STATE_STYLE[meta.state];
  return (
    <span className={`flex items-center gap-micro text-micro font-medium ${style.text}`}>
      {meta.state === 'running' ? (
        <Loader2 className="w-3 h-3 animate-spin" />
      ) : (
        <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
      )}
      <span className="truncate max-w-[220px]" title={meta.state === 'failed' ? meta.error : undefined}>
        {style.label(meta, batchDone, total)}
      </span>
    </span>
  );
}

function BlockShell({
  title,
  icon,
  meta,
  batchDone,
  total,
  action,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  meta: AiBlockMeta;
  batchDone: number;
  total: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-surface-base/60 border border-border-subtle rounded-xl p-snug flex flex-col gap-snug">
      <div className="flex items-start justify-between gap-base">
        <div className="flex flex-col gap-micro min-w-0">
          <span className="flex items-center gap-micro text-caption font-semibold text-text-primary">
            {icon}
            {title}
          </span>
          <StatePill meta={meta} batchDone={batchDone} total={total} />
        </div>
        {action}
      </div>

      {meta.state === 'failed' && (
        <div className="u-slide-in-left rounded-md border border-status-error/30 bg-status-error/5 px-snug py-micro flex items-start justify-between gap-snug">
          <span className="text-micro text-status-error leading-relaxed">{meta.error}</span>
          <div className="flex items-center gap-micro shrink-0">
            <button
              type="button"
              onClick={() => useAiStore.getState().retryBatch()}
              className="px-micro py-micro rounded border border-status-error/40 text-status-error text-micro hover:bg-status-error/10 transition-colors"
            >
              重试本批
            </button>
            <button
              type="button"
              onClick={() => useAiStore.getState().skipBatch()}
              className="px-micro py-micro rounded border border-border-subtle text-text-muted text-micro hover:text-text-primary transition-colors"
            >
              跳过
            </button>
          </div>
        </div>
      )}

      {children}
    </section>
  );
}

function NarrationPreview({ template, text }: { template: TemplatePreset | null; text: string }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(420);

  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const update = () => setWidth(node.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const scale = width / 1280;

  return (
    <div className="flex flex-col gap-micro">
      <div ref={frameRef} className="relative w-full aspect-video rounded-md overflow-hidden border border-border-subtle bg-[hsl(20_10%_12%)]">
        {template && template.orientation === 'landscape' ? (
          <TemplateOverlay
            elements={template.elements}
            orientation={template.orientation}
            className="absolute inset-0"
          />
        ) : (
          <>
            <img
              src="https://images.unsplash.com/photo-1485846234645-a62644f84728?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=800&q=70"
              alt="样例画面"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/5 to-black/30" />
          </>
        )}

        {/* 模板角标位置提示（模板元素一般在上方/右上） */}
        <span className="absolute left-1 top-1 px-micro py-micro rounded bg-black/60 text-micro text-brand-primary border border-brand-primary/30">
          {template ? '模板角标 · 上方' : '未套用模板 · 仅预览旁白'}
        </span>

        {/* 旁白：真实百分比坐标（中部偏下 68%），与模板角标避让 */}
        <span
          style={{
            position: 'absolute',
            left: `${NARRATION_OVERLAY.x}%`,
            top: `${NARRATION_OVERLAY.y}%`,
            transform: 'translate(-50%, -50%)',
            fontFamily: 'chironHeiHK, var(--font-body)',
            fontSize: `${Math.max(NARRATION_OVERLAY.fontSize * scale, 8)}px`,
            fontWeight: NARRATION_OVERLAY.weight,
            lineHeight: 1.25,
            color: NARRATION_OVERLAY.color,
            WebkitTextStroke: `${NARRATION_OVERLAY.stroke.width * scale}px ${NARRATION_OVERLAY.stroke.color}`,
            textShadow: `0 ${2 * scale}px ${NARRATION_OVERLAY.shadow.blur * scale}px ${NARRATION_OVERLAY.shadow.color}`,
            whiteSpace: 'nowrap',
            maxWidth: '92%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          <span
            aria-hidden
            style={{
              position: 'absolute',
              inset: `${-NARRATION_OVERLAY.background.paddingY * scale}px ${-NARRATION_OVERLAY.background.paddingX * scale}px`,
              background: NARRATION_OVERLAY.background.color,
              opacity: NARRATION_OVERLAY.background.opacity,
              borderRadius: `${6 * scale}px`,
              zIndex: -1,
            }}
          />
          {text}
        </span>

        {/* 5 秒时长条 */}
        <span className="absolute right-1 bottom-1 flex items-center gap-micro px-micro py-micro rounded bg-black/60 text-micro text-text-secondary border border-border-subtle">
          <span className="w-1.5 h-1.5 rounded-full bg-brand-primary" />
          0–5s · 文本层
        </span>
      </div>
      <span className="text-micro text-text-muted leading-snug">
        预览按真实坐标 · 旁白 x50% / y68%（中部偏下）· 模板角标在上方或右上，两者不重叠
      </span>
    </div>
  );
}

export function AiWorkbench() {
  const ai = useAiStore();
  const cuts = useAppStore((s) => s.timelineCuts);
  const appliedTemplate = useStartStore(
    (s) => s.templates.find((t) => t.id === s.appliedTemplateId) ?? null,
  );
  const [addingStyle, setAddingStyle] = useState(false);
  const [styleDraft, setStyleDraft] = useState('');

  if (!ai.open) return null;

  const percent = Math.min(100, Math.round((ai.batchDone / Math.max(ai.batchesTotal, 1)) * 100));
  const appliedCount = ai.candidates.filter((c) => c.applied).length;

  const jumpToEpisode = (episode: string) => {
    useAppStore.setState({ selectedEpisodeId: episode, currentStep: 2 });
    ai.setOpen(false);
    navigateTo('understand');
  };

  const jumpToCutRow = (index: string) => {
    const row = cuts.find((cut) => cut.index === index);
    if (row) {
      useAppStore.getState().flashRow(row.id);
      document.getElementById(`row-${row.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <div className="fixed inset-0 z-40">
      {/* 遮罩 200ms 淡入 */}
      <div
        className="absolute inset-0 bg-surface-base/55 u-overlay-in"
        onClick={() => ai.setOpen(false)}
      />

      <aside className="absolute right-0 top-0 bottom-0 w-[480px] max-w-[92vw] bg-surface-raised border-l border-border-strong shadow-2xl u-drawer-in flex flex-col">
        {/* 顶部：作用域 + 批次进度 */}
        <header className="px-base py-snug border-b border-border-subtle flex flex-col gap-snug shrink-0">
          <div className="flex items-start justify-between gap-base">
            <div className="flex flex-col gap-micro min-w-0">
              <span className="text-body font-semibold text-text-primary flex items-center gap-micro">
                <Sparkles className="w-4 h-4 text-brand-primary" />
                AI 工作台
              </span>
              <span className="text-caption text-text-muted">
                作用域 · 本项目未移除的 {ai.scopeEpisodes} 集 · 分 {ai.batchesTotal} 批执行
              </span>
            </div>
            <button
              type="button"
              onClick={() => ai.setOpen(false)}
              className="u-focus w-6 h-6 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
              aria-label="关闭 AI 工作台"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-col gap-micro">
            <div className="flex items-center justify-between text-micro font-mono text-text-muted u-num">
              <span>{ai.batchRunning ? '批次执行中' : ai.batchDone >= ai.batchesTotal ? '全部批次已结束' : '尚未开始'}</span>
              <span className="tabular-nums">
                {ai.batchDone}/{ai.batchesTotal} 批 · {percent}%
              </span>
            </div>
            <div className="h-1 rounded-full bg-surface-base overflow-hidden">
              <div
                className="h-full rounded-full bg-brand-primary"
                style={{ width: `${percent}%`, transition: 'width 240ms ease-out' }}
              />
            </div>
          </div>
        </header>

        {/* 三个区块并列（纵向排列，每块独立四态） */}
        <div className="flex-1 overflow-y-auto p-snug flex flex-col gap-snug">
          {/* 1. AI 高光 */}
          <BlockShell
            title="AI 高光"
            icon={<Sparkles className="w-3.5 h-3.5 text-brand-primary" />}
            meta={ai.highlight}
            batchDone={ai.batchDone}
            total={ai.batchesTotal}
            action={
              <div className="flex items-center gap-micro shrink-0">
                <button
                  type="button"
                  onClick={ai.applyAllCandidates}
                  disabled={appliedCount === 0}
                  className={`px-micro py-micro rounded text-micro border transition-colors ${
                    appliedCount === 0
                      ? 'border-border-subtle text-text-muted opacity-50 cursor-not-allowed'
                      : 'border-brand-primary/40 text-brand-primary hover:bg-brand-primary/10'
                  }`}
                >
                  批量应用
                </button>
                <button
                  type="button"
                  onClick={ai.runHighlight}
                  disabled={ai.highlight.state === 'running'}
                  className="u-focus px-snug py-micro rounded-md bg-brand-primary text-text-inverse text-micro font-semibold flex items-center gap-micro hover:brightness-110 active:scale-[0.985] transition-all disabled:opacity-60"
                >
                  <Play className="w-3 h-3" />
                  {ai.highlight.state === 'done' ? '重新运行' : '运行'}
                </button>
              </div>
            }
          >
            {ai.highlight.state === 'idle' && (
              <p className="text-micro text-text-muted leading-relaxed">
                尚未运行。按批读取 ASR 台词，输出台词、时间点、推荐理由与分数的高光候选。
              </p>
            )}

            {ai.candidates.length > 0 && ai.highlight.state !== 'idle' && (
              <div className="flex flex-col gap-micro">
                {ai.candidates.slice(0, 8).map((candidate, index) => (
                  <div
                    key={candidate.id}
                    className="u-row-in rounded-md border border-border-subtle bg-surface-raised px-snug py-micro flex flex-col gap-micro"
                    style={{ animationDelay: `${index * 40}ms` }}
                  >
                    <div className="flex items-start justify-between gap-snug">
                      <span className="text-micro text-text-primary leading-snug">
                        <span className="font-mono text-text-muted mr-micro">{candidate.episode} · {candidate.timecode}</span>
                        “{candidate.line}”
                      </span>
                      <span className="font-mono text-micro text-brand-primary shrink-0 u-num">{candidate.score}</span>
                    </div>
                    <div className="text-micro text-text-muted truncate">{candidate.reason}</div>
                    <div className="flex items-center justify-between gap-micro pt-micro">
                      <div className="flex items-center gap-micro">
                        <button
                          type="button"
                          onClick={() => ai.applyCandidate(candidate.id)}
                          className={`px-micro py-micro rounded text-micro border transition-colors ${
                            candidate.applied
                              ? 'border-status-success/40 text-status-success bg-status-success/10'
                              : 'border-brand-primary/40 text-brand-primary hover:bg-brand-primary/10'
                          }`}
                        >
                          {candidate.applied ? '已回填' : '回填到切点表'}
                        </button>
                        <button
                          type="button"
                          onClick={() => ai.promoteCandidate(candidate.id)}
                          className={`px-micro py-micro rounded text-micro border transition-colors ${
                            candidate.materialLevel
                              ? 'border-status-warning/40 text-status-warning'
                              : 'border-border-subtle text-text-muted hover:text-text-primary'
                          }`}
                        >
                          {candidate.materialLevel ? '素材级 · 可复用' : '提升到素材级'}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => jumpToCutRow(candidate.rowIndex)}
                        className="text-micro text-text-muted hover:text-brand-primary flex items-center gap-micro"
                      >
                        <ArrowUpRight className="w-3 h-3" />
                        第 {candidate.rowIndex} 条
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </BlockShell>

          {/* 2. AI 分析剧情 */}
          <BlockShell
            title="AI 分析剧情"
            icon={<FileText className="w-3.5 h-3.5 text-brand-primary" />}
            meta={ai.plot}
            batchDone={ai.batchDone}
            total={ai.batchesTotal}
            action={
              <button
                type="button"
                onClick={ai.rerunPlot}
                disabled={ai.plot.state === 'running'}
                className="u-focus px-snug py-micro rounded-md bg-surface-elevated border border-border-subtle text-caption text-text-secondary flex items-center gap-micro hover:text-brand-primary transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${ai.plot.state === 'running' ? 'animate-spin' : ''}`} />
                {ai.plot.state === 'running' ? '分析中' : '重新分析'}
              </button>
            }
          >
            {ai.plot.cached && ai.plot.state === 'done' && (
              <span className="u-fade-in self-start px-micro py-micro rounded bg-brand-primary/10 border border-brand-primary/25 text-micro text-brand-primary">
                复用缓存 · 按素材指纹命中
              </span>
            )}
            <div className="flex flex-col gap-micro">
              {PLOT_STAGES.map((stage, index) => (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => jumpToEpisode(stage.episode)}
                  disabled={ai.plot.state !== 'done'}
                  className={`u-row-in text-left rounded-md border border-border-subtle bg-surface-raised px-snug py-micro flex flex-col gap-micro hover:border-brand-primary/50 hover:bg-surface-elevated transition-colors disabled:opacity-50 disabled:hover:border-border-subtle ${
                    ai.plot.state === 'running' ? 'u-skeleton' : ''
                  }`}
                  style={{ animationDelay: `${index * 20}ms` }}
                >
                  <span className="flex items-center justify-between gap-base">
                    <span className="text-micro font-semibold text-text-primary">{stage.label}</span>
                    <span className="text-micro font-mono text-text-muted">{stage.detail}</span>
                  </span>
                  {stage.lines.map((line) => (
                    <span key={line} className="text-micro text-text-muted leading-snug truncate">
                      {line}
                    </span>
                  ))}
                  <span className="text-micro text-brand-primary">跳到 {stage.episode} ›</span>
                </button>
              ))}
            </div>
          </BlockShell>

          {/* 3. AI 加高光旁白 */}
          <BlockShell
            title="AI 加高光旁白"
            icon={<Wand2 className="w-3.5 h-3.5 text-brand-primary" />}
            meta={ai.narration}
            batchDone={ai.batchDone}
            total={ai.batchesTotal}
            action={
              <div className="flex items-center gap-micro shrink-0">
                {ai.narrationLines.length > 0 && (
                  <button
                    type="button"
                    onClick={ai.applyNarrationToDraft}
                    className={`px-micro py-micro rounded text-micro border flex items-center gap-micro transition-colors ${
                      ai.narrationApplied
                        ? 'border-status-success/40 text-status-success bg-status-success/10'
                        : 'border-brand-primary/40 text-brand-primary hover:bg-brand-primary/10'
                    }`}
                  >
                    {ai.narrationApplied ? <Check className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    {ai.narrationApplied ? '已写入草稿' : '应用到草稿'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={ai.runNarration}
                  disabled={ai.narration.state === 'running'}
                  className="u-focus px-snug py-micro rounded-md bg-brand-primary text-text-inverse text-micro font-semibold flex items-center gap-micro hover:brightness-110 active:scale-[0.985] transition-all disabled:opacity-60"
                >
                  <Play className="w-3 h-3" />
                  {ai.narration.state === 'done' ? '重新生成' : '生成'}
                </button>
              </div>
            }
          >
            <p className="text-micro text-text-muted leading-relaxed">
              一条高光配一句旁白，挂在每条成片的开头高光上：约 5 秒，落画面中部偏下，避开模板角标。
              <span className="text-text-secondary"> 会作为文本层写进草稿，打开剪映能看到、能改字，位置不跑。</span>
            </p>

            {/* 风格预设选择器 */}
            <div className="flex flex-col gap-micro">
              <span className="text-micro text-text-muted">风格预设 · 选一套即批量出稿</span>
              <div className="flex flex-wrap items-center gap-micro">
                {ai.narrationStyles.map((style) => {
                  const active = ai.narrationStyleId === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => ai.setNarrationStyle(style.id)}
                      className={`px-snug py-micro rounded-md border text-micro transition-colors ${
                        active
                          ? 'border-brand-primary text-brand-primary bg-brand-primary/10'
                          : 'border-border-subtle text-text-secondary hover:text-text-primary hover:border-brand-primary/40'
                      }`}
                    >
                      {style.name}
                      <span className={`ml-micro text-micro ${active ? 'text-brand-primary/80' : 'text-text-muted'}`}>
                        {style.hint}
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setAddingStyle((open) => !open)}
                  className="px-snug py-micro rounded-md border border-dashed border-border-strong text-micro text-text-muted hover:text-brand-primary hover:border-brand-primary/50 flex items-center gap-micro transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  新增风格
                </button>
              </div>
              {addingStyle && (
                <div className="u-expand-in flex items-center gap-micro">
                  <input
                    value={styleDraft}
                    onChange={(event) => setStyleDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && styleDraft.trim()) {
                        ai.addNarrationStyle(styleDraft);
                        setStyleDraft('');
                        setAddingStyle(false);
                      }
                    }}
                    placeholder="新风格名称，如「反转版」"
                    className="flex-1 bg-surface-raised border border-border-subtle rounded-md px-snug py-micro text-micro text-text-primary focus:outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary/40"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!styleDraft.trim()) return;
                      ai.addNarrationStyle(styleDraft);
                      setStyleDraft('');
                      setAddingStyle(false);
                    }}
                    className="px-snug py-micro rounded-md bg-brand-primary text-text-inverse text-micro font-semibold hover:brightness-110 transition-all"
                  >
                    新增
                  </button>
                </div>
              )}
            </div>

            {/* 真实坐标预览：模板角标 vs 旁白避让 */}
            <NarrationPreview
              template={appliedTemplate}
              text={ai.narrationLines[0]?.text ?? '开场三秒，直接把冲突摆到台面上'}
            />

            <span className="text-micro text-text-muted leading-snug">
              样式锁死：中部偏下 y68% · 字号 30（1280 基准）· 白色 + 3px 描边 · 5 秒 · 可改写文字
            </span>

            {ai.narrationLines.length > 0 && (
              <div className="flex flex-col gap-micro">
                {ai.narrationLines.map((line, index) => (
                  <div
                    key={line.id}
                    className="u-row-in flex flex-col gap-micro"
                    style={{ animationDelay: `${index * 40}ms` }}
                  >
                    <div className="flex items-center justify-between gap-snug">
                      <span className="text-micro font-mono text-text-muted">
                        第 {line.rowIndex} 条 · {line.episode} · {line.timecode}
                      </span>
                      <span className="text-micro text-text-muted u-num">
                        {line.text.length} 字 · 候选 {line.optionIndex + 1}/{line.options.length}
                      </span>
                    </div>
                    <textarea
                      value={line.text}
                      onChange={(event) => ai.editNarrationText(line.id, event.target.value)}
                      rows={2}
                      className="w-full bg-surface-raised border border-border-subtle rounded-md px-snug py-micro text-micro text-text-primary resize-none focus:outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary/40"
                    />
                    <div className="flex items-center justify-between gap-micro">
                      <button
                        type="button"
                        onClick={() => ai.cycleNarrationOption(line.id)}
                        className="px-micro py-micro rounded text-micro border border-border-subtle text-text-secondary hover:text-brand-primary hover:border-brand-primary/40 transition-colors"
                      >
                        换一句候选
                      </button>
                      <span className="text-micro text-text-muted">挂在开头高光 · 约 5 秒</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {ai.narrationApplied && (
              <span className="u-fade-in self-start px-micro py-micro rounded bg-status-success/10 border border-status-success/30 text-micro text-status-success">
                已写入草稿：{ai.narrationLines.length} 条 · 各自开头前 5 秒 · 文本层（样式锁死，可改字）
              </span>
            )}

            {ai.narration.state === 'idle' && (
              <p className="text-micro text-text-muted">尚未生成。先在高光区块回填候选，再点「生成」。</p>
            )}
          </BlockShell>
        </div>

        <footer className="px-base py-snug border-t border-border-subtle text-micro text-text-muted leading-relaxed shrink-0">
          全部在本机运行，模型取自设置里绑定的模型；已完成批次不重复运行。
        </footer>
      </aside>
    </div>
  );
}
