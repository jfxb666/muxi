/**
 * ② AI 识别页(v5 五步):识别方式双卡 / 识别范围与增量承诺 / 旁白 / 进度与取消。
 * 与 AiConfigModal(已并入本页)同口径:llmEnabled 全片精看=开(推荐)/台词快扫=关;
 * 识别范围/预计消耗读 store.analyzeResult(无逐集识别态,不造数据)。
 * 吸底主按钮 [开始识别] 走 utils/oneclick-analyze 共享闭环;完成自动承接③(仅本页发起且停留,§4 规则)。
 */
import React, { useEffect, useRef } from 'react';
import { Check, Circle, Loader2, Sparkles } from 'lucide-react';
import { useOneclickStore } from '../../stores/oneclick.store';
import { desktop } from '../../desktop/bridge';
import {
  cancelAnalyzeFlow,
  runAnalyzeFlow,
} from '../../utils/oneclick-analyze';
import { analyzeHintText, gridRowsFromTags } from '../../utils/oneclick-material';
import { pushToast } from '../ui/toast';
import { HintLine, SectionCard } from '../settings/help';
import { ParamField, useProjectConfig } from '../settings/project-config';

/** 识别方式两卡文案(与原 AiConfigModal 逐字一致) */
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

export function RecognizeStep(): JSX.Element {
  const api = useProjectConfig();
  const tags = useOneclickStore((s) => s.tags);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const analyzeProgress = useOneclickStore((s) => s.analyzeProgress);
  const analyzeResult = useOneclickStore((s) => s.analyzeResult);
  const demoId = useOneclickStore((s) => s.demoId);
  const projectName = useOneclickStore((s) => s.projectName);
  const setAnalyzeProgress = useOneclickStore((s) => s.setAnalyzeProgress);
  const startedHereRef = useRef(false);
  const prevAnalyzingRef = useRef(false);

  // 识别批次进度:主进程 desktop:progress(task='ai-analyze') 逐批回传
  useEffect(() => {
    if (!desktop?.onProgress) return undefined;
    return desktop.onProgress((event) => {
      if (event.task !== 'ai-analyze') return;
      setAnalyzeProgress({
        current: event.current ?? 0,
        total: event.total ?? 0,
        percent: event.percent ?? 0,
      });
    });
  }, [setAnalyzeProgress]);

  // 识别触发统一走 muxi:analyze 事件(素材页入口/任务中心重试/本页吸底按钮同一入口);
  // 本页监听到发起即标记 startedHere,完成后允许自动承接③
  useEffect(() => {
    const handler = () => {
      startedHereRef.current = true;
      void runAnalyzeFlow();
    };
    window.addEventListener('muxi:analyze', handler);
    return () => window.removeEventListener('muxi:analyze', handler);
  }, []);

  // 自动承接(§4):仅本页发起且仍停留在②时,识别成功完成 → 进③;后台完成只 Toast 不跳页
  useEffect(() => {
    if (prevAnalyzingRef.current && !analyzing && startedHereRef.current) {
      startedHereRef.current = false;
      const s = useOneclickStore.getState();
      if (s.analyzeResult?.ok) {
        if (s.stage === 2) {
          s.setStage(3);
          pushToast('识别完成,已进入高光预览', 'success');
        } else {
          // 后台完成:只提醒不跳页(§4 自动承接规则)
          pushToast('识别完成,高光预览已就绪', 'success');
        }
      }
    }
    prevAnalyzingRef.current = analyzing;
  }, [analyzing]);

  const config = api.data?.config ?? {};
  const deepMode = config.llmEnabled !== false;
  const episodes = gridRowsFromTags(tags ?? ({ episodes: [] } as never));
  const analyzedCount = episodes.filter((row) => row.pointCount > 0).length;
  const pendingCount = episodes.length - analyzedCount;

  const modeCard = (card: (typeof MODE_CARDS)[number]) => {
    const selected = card.value === deepMode;
    return (
      <button
        key={card.key}
        type="button"
        aria-pressed={selected}
        disabled={analyzing}
        onClick={() => void api.commit({ llmEnabled: card.value }, '识别方式')}
        className={`flex flex-col gap-micro rounded-md border p-snug text-left u-t-hover u-focus ${
          selected
            ? 'border-brand-primary/60 bg-brand-primary/10'
            : 'border-border-subtle bg-surface-base hover:border-border-strong'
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
        <span className="text-micro leading-relaxed text-text-secondary">{card.desc}</span>
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-base" data-testid="recognize-step">
      <section
        className="flex flex-col gap-base rounded-xl border border-border-subtle bg-surface-raised/60 p-base"
        aria-label="识别范围"
      >
        <header className="flex items-center justify-between gap-snug">
          <h2 className="text-h3 font-semibold text-text-primary">② AI 识别</h2>
          <span className="text-caption text-text-muted">{projectName || '未选择工程'}</span>
        </header>
        {episodes.length > 0 ? (
          <>
            <HintLine tone="ok">
              将识别全部 {episodes.length} 集:新识别 {pendingCount} 集,已识别 {analyzedCount} 集不重复处理(批次缓存自动复用)。
            </HintLine>
            {analyzedCount === episodes.length ? (
              <HintLine>全部分集已识别,可直接进入高光预览;重新识别会自动跳过已缓存批次。</HintLine>
            ) : null}
          </>
        ) : (
          <HintLine tone="warn">还没有素材:请先回到「素材」导入整季短剧,再开始识别。</HintLine>
        )}
        {demoId ? <HintLine tone="warn">当前是演示集:不参与真实识别,可直接去高光预览体验打点。</HintLine> : null}
        {analyzing ? (
          <div className="flex flex-col gap-tight rounded-md border border-border-subtle bg-surface-base p-snug" data-testid="recognize-progress">
            <p className="flex items-center gap-snug text-caption text-text-secondary">
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              {(() => {
                const total = analyzeProgress?.total ?? 0;
                const current = analyzeProgress?.current ?? 0;
                return total > 0 ? `识别中 · 第 ${Math.max(current, 1)}/${total} 批` : '识别中…(按批推进)';
              })()}
            </p>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-surface-base"
              role="progressbar"
              aria-label="识别进度"
              aria-valuenow={analyzeProgress?.percent ?? 0}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full rounded-full bg-brand-primary" style={{ width: `${analyzeProgress?.percent ?? 0}%` }} />
            </div>
            <button type="button" className="ui-btn ui-btn--secondary self-start" onClick={cancelAnalyzeFlow} data-testid="recognize-cancel">
              取消识别
            </button>
          </div>
        ) : analyzeResult ? (
          <HintLine tone={analyzeResult.ok ? 'ok' : 'error'}>
            {analyzeResult.ok
              ? analyzeHintText(analyzeResult) ?? '上次识别完成。'
              : analyzeResult.reason || '上次识别未完成,可重试。'}
          </HintLine>
        ) : null}
      </section>

      <section className="grid gap-base lg:grid-cols-2" aria-label="识别方式">
        <SectionCard title="识别方式" desc="全片精看最全(推荐);台词快扫只扫字幕,出点飞快。">
          <div className="grid grid-cols-1 gap-snug xl:grid-cols-2">{MODE_CARDS.map(modeCard)}</div>
        </SectionCard>
        <SectionCard title="旁白" desc="识别时同步生成旁白文案;写入位置随导出结构。">
          <div className="flex flex-col gap-tight">
            {['withNarration', 'narrationToDraft'].map((key) => {
              const item = api.data?.schema?.find((s) => s.key === key);
              if (!item) return <HintLine key={key}>旁白参数不可用(需要桌面端)。</HintLine>;
              return (
                <ParamField
                  key={key}
                  item={item}
                  value={config[key]}
                  disabled={analyzing}
                  onCommit={(next) => void api.commit({ [key]: next }, item.label)}
                />
              );
            })}
            {!deepMode ? (
              <HintLine tone="warn">台词快扫对应关闭 AI 语义分析:退回机制级均匀铺条,结果会如实标注「未使用 LLM」。</HintLine>
            ) : null}
            {api.ready && !api.keyMasked ? (
              <HintLine tone="warn">未配 Key · 全片精看将降级为本地规则(不阻断)。</HintLine>
            ) : null}
          </div>
        </SectionCard>
      </section>

      <SectionCard title="产物预期" desc="识别完成后你会得到什么。">
        <ul className="flex flex-col gap-micro text-caption text-text-secondary">
          <li className="flex items-center gap-micro">
            <Sparkles className="size-3.5 text-brand-primary" aria-hidden="true" />
            每集高光点与钩子点(带评分与时序,可在高光预览增删改)
          </li>
          <li className="flex items-center gap-micro">
            <Sparkles className="size-3.5 text-brand-primary" aria-hidden="true" />
            旁白文案(若开启,随组合写入草稿)
          </li>
          <li className="flex items-center gap-micro">
            <Sparkles className="size-3.5 text-brand-primary" aria-hidden="true" />
            组合预估基础:点数越多,组合策略可选空间越大
          </li>
        </ul>
      </SectionCard>
    </div>
  );
}
