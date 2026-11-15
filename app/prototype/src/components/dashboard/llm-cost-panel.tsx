/**
 * LLM 成本仪表盘（W4.5）：本剧 / 累计 token·费用·耗时 + 单剧均价。
 * 数据源：desktop.llmUsageSummary()（userData/llm-usage.json，ai-analyze 真实 usage 落账）；
 * 未知模型单价 → cost=null → 如实显示「—」；浏览器无桥 → 如实空态。
 */
import { useEffect, useState } from 'react';
import type { JSX } from 'react';
import { Coins, Loader2, RefreshCw } from 'lucide-react';
import { desktop, type LlmUsageSummaryResult } from '../../desktop/bridge';
import { perfSummaryDisplay } from '../../utils/perf-reflux-display';

const fmtCost = (cost: number | null | undefined): string =>
  typeof cost === 'number' && cost > 0 ? `¥${cost >= 1 ? cost.toFixed(2) : cost.toFixed(4)}` : '—';

const fmtDuration = (ms: number): string => {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m${Math.round(s % 60)}s`;
};

const fmtTokens = (tokens: number): string => (tokens > 0 ? perfSummaryDisplay(tokens) : '0');

function CostRow({ label, bucket, testId }: { label: string; bucket: LlmUsageSummaryResult['project']; testId: string }): JSX.Element {
  const tokens = bucket.promptTokens + bucket.completionTokens;
  return (
    <div className="flex flex-col gap-micro rounded-md border border-border-subtle bg-surface-base px-snug py-snug" data-testid={testId}>
      <span className="text-micro font-semibold text-text-secondary">{label}</span>
      <div className="flex flex-wrap items-baseline gap-x-snug gap-y-micro">
        <span className="text-title-sm font-bold text-text-primary u-num">{fmtCost(bucket.cost)}</span>
        <span className="text-micro text-text-muted">费用</span>
        <span className="text-caption font-semibold text-text-primary u-num">{fmtTokens(tokens)}</span>
        <span className="text-micro text-text-muted">tokens</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-snug gap-y-micro text-micro text-text-secondary">
        <span className="u-num">{bucket.calls} 次调用</span>
        <span className="u-num">{bucket.batches} 批</span>
        <span className="u-num">耗时 {fmtDuration(bucket.durationMs)}</span>
        <span className="u-num">均价 {bucket.costPerKToken > 0 ? `¥${bucket.costPerKToken.toFixed(4)}/千tok` : '—'}</span>
      </div>
    </div>
  );
}

export function LlmCostPanel(): JSX.Element {
  const [data, setData] = useState<LlmUsageSummaryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    if (!desktop?.llmUsageSummary) {
      setData(null);
      setError('浏览器预览读不到本机成本账本；请在应用内查看。');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await desktop.llmUsageSummary();
      setData(result);
    } catch (cause) {
      setError(`读取成本数据失败：${String((cause as Error)?.message || cause)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-micro py-snug text-caption text-text-secondary" data-testid="llm-cost-loading">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> 读取成本数据…
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col gap-tight" data-testid="llm-cost-error">
        <p className="rounded-md border border-status-error/40 bg-status-error/10 px-snug py-tight text-caption text-status-error">{error}</p>
        <button type="button" onClick={() => void load()} className="ui-btn ui-btn--secondary ui-btn--sm w-fit">重试</button>
      </div>
    );
  }

  if (!data?.hasData) {
    return (
      <div className="flex flex-col items-center gap-tight py-snug text-center" data-testid="llm-cost-empty">
        <Coins className="h-6 w-6 text-brand-primary" aria-hidden="true" />
        <p className="text-caption font-semibold text-text-primary">还没有 LLM 调用账目</p>
        <p className="max-w-[52ch] text-micro leading-relaxed text-text-muted">
          配置模型 Key 并在工作台点「开始分析」后，这里会按剧累计 token、费用与耗时（模型未回报 usage 时按字符保守估算）。
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-snug" data-testid="llm-cost-panel">
      <div className="grid grid-cols-1 gap-snug sm:grid-cols-2">
        <CostRow label={`本剧 · ${data.project.projectTitle || '当前工程'}`} bucket={data.project} testId="llm-cost-project" />
        <CostRow label="全部工程累计" bucket={data.total} testId="llm-cost-total" />
      </div>
      <div className="flex items-center justify-between gap-tight">
        <p className="text-micro text-text-muted">
          单价按模型公开牌价估算（{data.project.cost === null ? '本剧模型未列价，费用如实显示 —' : 'glm/deepseek/qwen/gpt 系列'}）；仅本机记账，不出网。
        </p>
        <button
          type="button"
          onClick={() => void load()}
          title="重新读取"
          className="u-press u-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-subtle text-text-secondary hover:text-text-primary"
          data-testid="llm-cost-reload"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
