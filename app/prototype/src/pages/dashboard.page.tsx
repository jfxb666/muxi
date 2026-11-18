/**
 * 数据驾驶舱（W3.1 → W4.4）：当前工程的钩子资产总览。
 * - 数据源：desktop.getAiPoints()（ai_highlight.json 真实标记点）；浏览器无桥 → 如实空态；
 * - 三块看板：钩子评分分布 + 素材梯队看板（W4.4 起可按平台回流加权浮动）+ 投放回流面板；
 * - 验收口径：3 秒看出本批素材冲量潜力（梯队聚合 + 冲量占比），双主题可读。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { JSX } from 'react';
import { ArrowLeft, Gauge } from 'lucide-react';
import { desktop, type AiPoint, type PerfRow } from '../desktop/bridge';
// 浏览器预览专用桌面桥 mock：必须在任何页面模块求值前装好（bridge.ts 的 desktop 是模块级快照）
import { installBrowserMock } from '../../tools/install-browser-mock.mjs';
installBrowserMock();
import { navigateTo } from '../core/navigation';
import { EmptyState } from '../components/ui/empty-state';
import { SectionCard } from '../components/settings/help';
import { TierBoard } from '../components/dashboard/tier-board';
import { ScoreDist } from '../components/dashboard/score-dist';
import { RefluxPanel } from '../components/dashboard/reflux-panel';
import { LlmCostPanel } from '../components/dashboard/llm-cost-panel';
import { AbPanel } from '../components/dashboard/ab-panel';
import { histogramOfScores, tierAggregate } from '../utils/dashboard-data';

export default function DashboardPage(): JSX.Element {
  const [points, setPoints] = useState<AiPoint[] | null>(null);
  const [perfRows, setPerfRows] = useState<PerfRow[] | null>(null);
  const [perfEnabled, setPerfEnabled] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    if (!desktop?.getAiPoints) {
      // 浏览器预览/无桥：给可判读的空态而不是转圈
      setPoints([]);
      setError('浏览器预览环境读不到本机标记点；请在应用内打开驾驶舱查看真实数据。');
      return () => {
        alive = false;
      };
    }
    desktop
      .getAiPoints()
      .then((result) => {
        if (alive) setPoints(Array.isArray(result) ? result : []);
      })
      .catch((err) => {
        if (alive) {
          setPoints([]);
          setError(`读取标记点失败：${String((err as Error)?.message || err)}`);
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  const loadPerf = useCallback(async () => {
    if (!desktop?.perfList) {
      setPerfRows(null);
      return;
    }
    try {
      const result = await desktop.perfList();
      setPerfRows(result?.ok && Array.isArray(result.rows) && result.rows.length > 0 ? result.rows : null);
    } catch {
      setPerfRows(null);
    }
  }, []);

  useEffect(() => {
    void loadPerf();
  }, [loadPerf]);

  const agg = useMemo(() => tierAggregate(points ?? []), [points]);
  /** 稀疏态阈值:少于该数钩子点时,分布图没有判读价值,直接给引导空态 */
  const SPARSE_HOOK_MIN = 5;
  const histogram = useMemo(
    () => histogramOfScores((points ?? []).filter((p) => p.type === 'hook').map((p) => p.hook_score)),
    [points],
  );

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary">
      <header className="sticky top-0 z-30 w-full border-b border-border-subtle bg-surface-base/95 backdrop-blur select-none">
        <div className="layout-safe flex h-12 items-center gap-base px-base">
          <button
            type="button"
            onClick={() => navigateTo('start')}
            className="flex items-center gap-tight rounded-sm text-caption text-text-secondary u-t-hover hover:text-text-primary u-focus"
            data-testid="dashboard-back"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            返回项目库
          </button>
          <span className="flex items-center gap-tight text-body font-semibold text-text-primary">
            <Gauge className="h-4 w-4 text-brand-primary" aria-hidden="true" />
            数据驾驶舱
          </span>
        </div>
      </header>

      <main className="layout-safe flex flex-col gap-loose px-base py-loose">
        <div className="flex flex-wrap items-end justify-between gap-base">
          <div className="flex flex-col gap-tight">
            <h1 className="u-title-gradient text-title font-bold tracking-[-0.02em]">钩子资产总览</h1>
            <p className="max-w-[62ch] text-body-sm leading-relaxed text-text-secondary">
              看本批素材的钩子梯队分布与强度分布，先判断冲量潜力，再决定出片策略。
            </p>
          </div>
          <div className="flex items-center gap-base" data-testid="dashboard-summary">
            <div className="flex flex-col items-end">
              <span className="text-micro text-text-muted">钩子点总数</span>
              <span className="text-title-sm font-bold text-text-primary u-num">{agg.total}</span>
            </div>
            <div className="flex flex-col items-end">
              <span className="text-micro text-text-muted">冲量占比</span>
              <span className="text-title-sm font-bold text-brand-primary u-num" data-testid="surge-pct">
                {agg.surgePct}%
              </span>
            </div>
          </div>
        </div>

        {points === null ? (
          <section className="u-glass rounded-xl p-loose text-center text-body-sm text-text-secondary" aria-label="正在读取">
            正在读取标记点…
          </section>
        ) : agg.total < SPARSE_HOOK_MIN ? (
          <section className="u-glass rounded-xl py-loose" aria-label="空数据">
            <EmptyState
              icon={<Gauge className="h-8 w-8 text-brand-primary" />}
              title={agg.total === 0 ? "还没有可判读的钩子点" : "钩子点太少，还看不出分布"}
              description={
                error ||
                (agg.total === 0
                  ? '先在项目库新建或打开工程，跑完「分析」步骤后，AI 识别出钩子点，这里会给出梯队与强度分布。'
                  : `当前只有 ${agg.total} 个钩子点，撑不起强度分布图；多跑几集「分析」，攒够 5 个以上再来看这里。`)
              }
              action={
                <button
                  type="button"
                  onClick={() => navigateTo('start')}
                  className="ui-btn ui-btn--primary ui-btn--md u-press u-focus"
                >
                  回项目库建工程
                </button>
              }
            />
          </section>
        ) : (
          <>
            <SectionCard
              title="钩子评分分布"
              desc="10 分一桶；条形越高该档钩子越多。虚线是稳健线(55)与冲量线(75)。"
            >
              <ScoreDist histogram={histogram} />
            </SectionCard>

            <SectionCard
              title="素材梯队看板"
              desc={
                perfRows
                  ? '按 W2.4 梯队口径分三列：冲量(≥75) / 稳健(55-74) / 测试(<55)。已接平台回流：命中素材按真实 CTR/消耗浮动(可开关)。'
                  : '按 W2.4 梯队口径分三列：冲量(≥75) / 稳健(55-74) / 测试(<55)，同列按强度分从高到低。'
              }
              actions={
                perfRows ? (
                  <label className="flex cursor-pointer select-none items-center gap-tight text-caption text-text-secondary" data-testid="perf-toggle-wrap">
                    <input
                      type="checkbox"
                      checked={perfEnabled}
                      onChange={(event) => setPerfEnabled(event.target.checked)}
                      className="h-3.5 w-3.5 accent-[color:var(--brand-primary,#f59e0b)]"
                      data-testid="perf-toggle"
                    />
                    按回流浮动梯队
                  </label>
                ) : null
              }
            >
              <TierBoard points={points ?? []} perfRows={perfRows} perfEnabled={perfEnabled} />
            </SectionCard>

            <SectionCard
              title="投放回流"
              desc="导入平台报表 CSV(素材名称/消耗/点击率/转化数)，素材行显示真实投放数据；本机落盘不出网。"
            >
              <RefluxPanel onImported={() => void loadPerf()} />
            </SectionCard>

            <SectionCard
              title="LLM 成本"
              desc="按剧累计 token / 费用 / 耗时；跑完一次分析即可看到本次模型花费（本机记账，不出网）。"
            >
              <LlmCostPanel />
            </SectionCard>
          </>
        )}

        {/* W5.4 A/B 实验对比：数据源是投放报表而非钩子点，钩子点为空也要能看到，故常驻挂载 */}
        <SectionCard
          title="A/B 实验对比"
          desc="同剧多变体按实验组聚合 CTR 差异，Welch t 检验给显著性(p<0.05)与 95% 置信区间；数据与投放回流同源。"
        >
          <AbPanel />
        </SectionCard>
      </main>
    </div>
  );
}
