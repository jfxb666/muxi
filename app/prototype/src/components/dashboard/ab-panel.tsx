/**
 * A/B 实验对比面板（W5.4）：同剧多变体按实验组聚合 → CTR 差异 + 简单 t 检验置信区间。
 * 数据源：desktop.perfList()（平台回流行,与投放回流面板同源）；浏览器无桥 → 如实空态。
 * 分组：行显式 group 优先,否则按素材名变体后缀(-V1..-V12)归组,否则 other(不编造)。
 * 统计：Welch t 检验(行 CTR 样本),95% CI;p<0.05 且 CI 不跨 0 记「显著」。
 */
import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { FlaskConical, Loader2, RefreshCw } from 'lucide-react';
import { desktop, type PerfListResult } from '../../desktop/bridge';
import { compareGroups, type AbCompareResult } from '../../utils/ab-test';
import { perfSummaryDisplay } from '../../utils/perf-reflux-display';

export function AbPanel(): JSX.Element {
  const [data, setData] = useState<PerfListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!desktop?.perfList) {
      setData({ ok: false, reason: '浏览器预览读不到本机投放报表；请在应用内导入平台 CSV。', rows: [] });
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await desktop.perfList();
      setData(result);
    } catch (cause) {
      setError(`读取回流数据失败：${String((cause as Error)?.message || cause)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-micro py-snug text-caption text-text-secondary" data-testid="ab-loading">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> 读取实验数据…
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col gap-tight" data-testid="ab-error">
        <p className="rounded-md border border-status-error/40 bg-status-error/10 px-snug py-tight text-caption text-status-error">{error}</p>
        <button type="button" onClick={() => void load()} className="ui-btn ui-btn--secondary ui-btn--sm w-fit">重试</button>
      </div>
    );
  }

  const rows = data?.rows ?? [];
  const variantRows = rows.filter((row) => /[-_ ]\(?(V\d{1,2})\)?/i.test(row.name) || (row as { group?: string }).group);
  if (rows.length === 0 || variantRows.length < 2) {
    return (
      <div className="flex flex-col items-center gap-tight py-snug text-center" data-testid="ab-empty">
        <FlaskConical className="h-6 w-6 text-brand-primary" aria-hidden="true" />
        <p className="text-caption font-semibold text-text-primary">还没有可对比的变体实验</p>
        <p className="max-w-[52ch] text-micro leading-relaxed text-text-muted">
          用「变体工厂」给同一部剧生成 -V1/-V2… 变体并投放后，在这里导入平台报表，即可看到各实验组的 CTR 差异与显著性（p&lt;0.05 记显著）。
        </p>
      </div>
    );
  }

  const result: AbCompareResult = compareGroups(variantRows);
  const { groups, comparison } = result;

  return (
    <div className="flex flex-col gap-snug" data-testid="ab-panel">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-caption" data-testid="ab-table">
          <thead>
            <tr className="border-b border-border-subtle text-left text-micro text-text-muted">
              <th scope="col" className="px-snug py-tight font-medium">实验组</th>
              <th scope="col" className="px-snug py-tight font-medium">条数</th>
              <th scope="col" className="px-snug py-tight font-medium">总消耗</th>
              <th scope="col" className="px-snug py-tight font-medium">加权 CTR</th>
              <th scope="col" className="px-snug py-tight font-medium">转化</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr
                key={group.group}
                className="border-b border-border-subtle/60 text-text-primary"
                data-testid={`ab-row-${group.group}`}
              >
                <td className="px-snug py-tight font-semibold">{group.group}</td>
                <td className="px-snug py-tight u-num">{group.count}</td>
                <td className="px-snug py-tight u-num">{perfSummaryDisplay(group.spend)} 元</td>
                <td className="px-snug py-tight u-num font-semibold text-brand-primary">{group.ctr}%</td>
                <td className="px-snug py-tight u-num">{group.conversions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {comparison ? (
        <div
          className={`flex flex-col gap-tight rounded-md border px-snug py-tight ${
            comparison.significant
              ? 'border-status-success/40 bg-status-success/10'
              : 'border-border-subtle bg-surface-base'
          }`}
          data-testid="ab-comparison"
        >
          <p className="text-caption font-semibold text-text-primary">
            {comparison.a} vs {comparison.b}：CTR 差 <span className="u-num text-brand-primary">+{comparison.diff}%</span>
            <span className="ml-snug text-micro font-normal text-text-secondary">
              （{comparison.significant ? '显著' : '未见显著'}，p={comparison.test.p}）
            </span>
          </p>
          <p className="text-micro leading-relaxed text-text-secondary">
            95% 置信区间 [{comparison.test.ciLow}%, {comparison.test.ciHigh}%] · t={comparison.test.t} · df={comparison.test.df}
            ；小样本 p 值为正态近似，仅供方向参考，投放预算集中在 {comparison.a} 更稳妥。
          </p>
        </div>
      ) : (
        <p className="rounded-md border border-dashed border-border-subtle px-snug py-tight text-micro text-text-muted" data-testid="ab-inconclusive">
          组间样本不足（每组至少 2 条且 CTR 有差异）暂不能判定显著性；先多投几条再回来看。
        </p>
      )}

      <div className="flex items-center justify-between gap-tight">
        <p className="text-micro text-text-muted">
          按素材名变体后缀(-V1…)自动分组;无变体后缀的行不入组。仅本机计算,不出网。
        </p>
        <button
          type="button"
          onClick={() => void load()}
          title="重新读取"
          className="u-press u-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-subtle text-text-secondary hover:text-text-primary"
          data-testid="ab-reload"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
