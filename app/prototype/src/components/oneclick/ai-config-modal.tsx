/**
 * U3 阶段2:AI 识别配置模态(计划 §10,v6 文案逐字)。
 * 识别方式两卡 = llmEnabled(全片精看=开,推荐 / 台词快扫=关,快);未配 Key 提示降级不阻断。
 * 识别范围 / 预计消耗 / 逐批进度读取 store.analyzeResult(无逐集识别态,不造数据)。
 * 识别语言与「清理记忆」当前主进程无对应键/IPC,如实标「未启用」,不造假开关。
 */
import { useState } from 'react';
import { Check, Circle, Loader2, X } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { useTaskStore } from '../../stores/task.store';
import { analyzeHintText, gridRowsFromTags, type AiAnalyzeBatches } from '../../utils/oneclick-material';
import { HintLine } from '../settings/help';
import { ParamField, type ProjectConfigApi } from '../settings/project-config';

/** v6 识别方式两卡文案(逐字) */
const MODE_CARDS = [
  {
    key: 'deep',
    label: '全片精看',
    badge: '推荐',
    value: true,
    desc: '画面、台词、声音逐帧精看,高光最全,耗时较长。适合:动作打斗、玄幻特效、战争军旅、灾难末日',
  },
  {
    key: 'quick',
    label: '台词快扫',
    badge: '快',
    value: false,
    desc: '只扫台词字幕,出点飞快。适合:逆袭、打脸、甜宠、虐恋、复仇、家庭伦理',
  },
] as const;

export function AiConfigModal({ api }: { api: ProjectConfigApi }) {
  const aiModalOpen = useOneclickStore((s) => s.aiModalOpen);
  const setAiModalOpen = useOneclickStore((s) => s.setAiModalOpen);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const analyzeResult = useOneclickStore((s) => s.analyzeResult);
  const tags = useOneclickStore((s) => s.tags);
  const demoId = useOneclickStore((s) => s.demoId);
  const [runError, setRunError] = useState('');

  if (!aiModalOpen) return null;

  const config = api.data?.config ?? {};
  const schema = api.data?.schema ?? [];
  const deepMode = config.llmEnabled !== false;
  const episodeCount = gridRowsFromTags(tags ?? { episodes: [] } as never).length;

  const runAnalyze = async () => {
    const s = useOneclickStore.getState();
    setRunError('');
    if (!desktop?.aiAnalyze) {
      setRunError('桌面端不可用,无法开始识别。');
      return;
    }
    if (s.analyzing || !s.materialDir || s.demoId) return;
    s.setAnalyzing(true);
    try {
      // 与 material-grid 同一闭环:缺台词表时先跑素材分析(探测→OCR→合并),再跑 AI 识别
      const reasonText = s.tags?.reason || s.analyzeResult?.reason || '';
      if (desktop.analysisRun && reasonText.includes('台词表')) {
        const taskId = useTaskStore.getState().start('analysis', s.projectName || '素材分析');
        const analysis = await desktop.analysisRun();
        if (!analysis.ok) {
          const cancelled = /取消|cancel/i.test(analysis.reason || '');
          useTaskStore.getState().finish('analysis', cancelled ? 'cancelled' : 'failed', analysis.reason);
          setRunError(analysis.reason || '素材分析失败');
          return;
        }
        useTaskStore.getState().finish('analysis', 'done');
        void taskId;
      }
      const result = (await desktop.aiAnalyze()) as AiAnalyzeBatches;
      useOneclickStore.getState().setAnalyzeResult(result);
      const refreshed = await desktop.materialTags();
      useOneclickStore.getState().setTags(refreshed);
    } catch (error) {
      setRunError(`识别失败:${String((error as Error)?.message || error)}`);
    } finally {
      useOneclickStore.getState().setAnalyzing(false);
    }
  };

  const modeCard = (card: (typeof MODE_CARDS)[number]) => {
    const selected = card.value === deepMode;
    return (
      <button
        key={card.key}
        type="button"
        aria-pressed={selected}
        onClick={() => void api.commit({ llmEnabled: card.value }, '识别方式')}
        className={`flex flex-col gap-micro rounded-md border p-snug text-left u-t-hover ${
          selected
            ? 'border-border-strong bg-surface-base shadow-[inset_0_1px_0_hsl(0_0%_100%/0.04)]'
            : 'border-border-subtle bg-surface-base opacity-80 hover:border-border-strong hover:opacity-100'
        }`}
      >
        <span className="flex items-center gap-snug">
          <span className="flex items-center gap-micro text-caption font-semibold text-text-primary">
            {selected ? (
              <Check aria-hidden="true" className="h-3.5 w-3.5 text-brand-primary" />
            ) : (
              <Circle aria-hidden="true" className="h-3.5 w-3.5 text-text-muted" />
            )}
            {card.label}
          </span>
          <span className="rounded-sm border border-border-subtle bg-surface-raised px-micro text-micro font-medium text-text-secondary">
            {card.badge}
          </span>
        </span>
        <span className="text-micro text-text-secondary leading-relaxed">{card.desc}</span>
      </button>
    );
  };

  const cached = analyzeResult?.batchesCached ?? 0;
  const called = analyzeResult?.batchesCalled ?? 0;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-base"
      role="dialog"
      aria-modal="true"
      aria-label="AI 识别配置"
      data-testid="ai-config-modal"
      onClick={() => setAiModalOpen(false)}
    >
      <div
        className="relative flex max-h-[88vh] w-[640px] max-w-[94vw] flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-raised shadow-[var(--shadow-overlay)]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-center justify-between gap-base border-b border-border-subtle px-base py-snug">
          <span className="text-h3 font-semibold text-text-primary">AI 识别配置</span>
          <button type="button" aria-label="关闭" className="ui-btn ui-btn--secondary" onClick={() => setAiModalOpen(false)}>
            <X className="size-4" />
          </button>
        </header>

        <div className="flex flex-col gap-base overflow-y-auto px-base py-snug">
          <section className="flex flex-col gap-tight">
            <span className="text-caption font-semibold text-text-primary">识别方式</span>
            <div className="grid grid-cols-2 gap-snug">{MODE_CARDS.map(modeCard)}</div>
            {!deepMode ? (
              <HintLine tone="warn">台词快扫在本版对应关闭 AI 语义分析:退回机制级均匀铺条,结果会如实标注「未使用 LLM」。</HintLine>
            ) : null}
            {api.ready && !api.keyMasked ? (
              <HintLine tone="warn">未配 Key · 全片精看将降级为本地规则(不阻断)</HintLine>
            ) : null}
          </section>

          <section className="flex flex-col gap-tight">
            <span className="text-caption font-semibold text-text-primary">识别范围</span>
            {episodeCount > 0 ? (
              <HintLine>将识别全部 {episodeCount} 集;本次将新识别未分析的分集;已分析的批次自动复用缓存,只有新批次消耗模型调用。</HintLine>
            ) : (
              <HintLine>导入素材后按分集识别;已分析的批次自动复用缓存。</HintLine>
            )}
          </section>

          <section className="flex flex-col gap-tight">
            <span className="text-caption font-semibold text-text-primary">旁白</span>
            {['withNarration', 'narrationToDraft'].map((key) => {
              const item = schema.find((s) => s.key === key);
              if (!item) return null;
              return (
                <ParamField
                  key={key}
                  item={item}
                  value={config[key]}
                  onCommit={(next) => void api.commit({ [key]: next }, item.label)}
                />
              );
            })}
          </section>

          <section className="flex flex-col gap-tight">
            <span className="text-caption text-text-secondary">识别语言 · 未启用(当前跟随素材字幕语言)</span>
            <span className="text-caption text-text-secondary">清理记忆(缓存) · 未启用</span>
            <HintLine>缓存按批自动复用:改过台词的批次会自动重跑,无需手动清理。</HintLine>
          </section>

          <section className="flex flex-col gap-tight">
            <span className="text-caption font-semibold text-text-primary">预计消耗</span>
            {analyzeResult?.ok ? (
              analyzeResult.used ? (
                <HintLine tone="ok">上次识别:缓存复用 {cached} 批 + 模型调用 {called} 次(自有 Key 额度)。</HintLine>
              ) : (
                <HintLine tone="ok">上次识别:本地规则,0 次模型调用 0 消耗。</HintLine>
              )
            ) : (
              <HintLine>以实际运行为准:命中缓存的批次 0 次调用;未命中批次每批 1 次模型调用(自有 Key 额度);本地规则 0 次。</HintLine>
            )}
          </section>

          <section className="flex flex-col gap-tight">
            <span className="text-caption font-semibold text-text-primary">进度</span>
            {analyzing ? (
              <p className="flex items-center gap-snug text-caption text-text-secondary">
                <Loader2 className="size-3 animate-spin" aria-hidden="true" /> 识别中…(按批推进,完成后显示批次明细)
              </p>
            ) : analyzeResult?.ok ? (
              <HintLine tone="ok">{analyzeHintText(analyzeResult) ?? analyzeResult.reason ?? '识别完成。'}</HintLine>
            ) : analyzeResult ? (
              <HintLine tone="error">{analyzeResult.reason || '上次识别未完成,可重试。'}</HintLine>
            ) : (
              <HintLine>尚未识别。</HintLine>
            )}
            {runError ? <HintLine tone="error">{runError}</HintLine> : null}
          </section>
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-snug border-t border-border-subtle px-base py-snug">
          <button type="button" className="ui-btn ui-btn--secondary" onClick={() => setAiModalOpen(false)}>
            关闭
          </button>
          <button
            type="button"
            className="ui-btn ui-btn--primary"
            disabled={analyzing || Boolean(demoId)}
            title={demoId ? '演示数据不参与真实分析' : undefined}
            onClick={() => void runAnalyze()}
          >
            {analyzing ? '识别中…' : '开始识别'}
          </button>
        </footer>
      </div>
    </div>
  );
}
