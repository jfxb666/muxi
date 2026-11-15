/**
 * 投放回流面板（W4.3）：平台报表 CSV 导入 + 素材行真实消耗/CTR/转化。
 * 数据源：desktop.perfImport / perfList（<workDir>/perf/perf.json）；
 * 浏览器无桥 → 如实空态。梯队看板同屏：点级回流列由 attachPerf 挂到钩子点。
 */
import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { FileUp, Loader2, RefreshCw, Upload } from 'lucide-react';
import { desktop, type PerfListResult } from '../../desktop/bridge';
import { EmptyState } from '../ui/empty-state';
import { perfSummaryDisplay } from '../../utils/perf-reflux-display';

interface RefluxPanelProps {
  /** 导入成功后回调（驾驶舱可据此刷新关联看板） */
  onImported?: () => void;
}

export function RefluxPanel({ onImported }: RefluxPanelProps): JSX.Element {
  const [data, setData] = useState<PerfListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [csvText, setCsvText] = useState('');
  const [showInput, setShowInput] = useState(false);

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

  const doImport = async () => {
    if (!desktop?.perfImport || !csvText.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await desktop.perfImport({ csv: csvText });
      if (result.ok) {
        setCsvText('');
        setShowInput(false);
        await load();
        onImported?.();
      } else {
        setError(result.reason || '导入失败，请检查 CSV 表头');
      }
    } catch (cause) {
      setError(`导入失败：${String((cause as Error)?.message || cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const onPickFile = async () => {
    if (!desktop?.pickFile || !desktop?.perfImport) return;
    const picked = await desktop.pickFile({ title: '选择平台导出 CSV', filters: [{ name: 'CSV', extensions: ['csv', 'txt'] }] });
    if (picked?.canceled || !picked?.path) return;
    setBusy(true);
    setError('');
    try {
      const result = await desktop.perfImport({ file: picked.path });
      if (result.ok) {
        setShowInput(false);
        await load();
        onImported?.();
      } else {
        setError(result.reason || '导入失败，请检查 CSV 表头');
      }
    } catch (cause) {
      setError(`导入失败：${String((cause as Error)?.message || cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const rows = data?.rows ?? [];
  const summary = data?.summary ?? null;

  return (
    <div className="flex flex-col gap-snug" data-testid="reflux-panel">
      <div className="flex flex-wrap items-center justify-between gap-tight">
        <span className="text-caption text-text-secondary">
          {summary ? (
            <>共 {summary.count} 个素材 · 消耗 <span className="u-num font-semibold text-text-primary">{perfSummaryDisplay(summary.spend)}</span> 元 · 加权 CTR <span className="u-num font-semibold text-text-primary">{summary.ctr}%</span> · 转化 <span className="u-num font-semibold text-text-primary">{summary.conversions}</span></>
          ) : (
            '导入平台报表后，素材行显示真实消耗 / CTR / 转化。'
          )}
        </span>
        <div className="flex items-center gap-tight">
          <button
            type="button"
            data-testid="reflux-import"
            onClick={() => setShowInput((v) => !v)}
            className="u-press u-focus inline-flex items-center gap-micro rounded-md border border-brand-primary/40 bg-brand-primary/10 px-snug py-micro text-caption font-semibold text-brand-primary hover:bg-brand-primary/20"
          >
            <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            导入报表
          </button>
          <button
            type="button"
            data-testid="reflux-reload"
            onClick={() => void load()}
            disabled={loading}
            title="重新读取"
            className="u-press u-focus flex h-7 w-7 items-center justify-center rounded-md border border-border-subtle text-text-secondary hover:text-text-primary disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {showInput ? (
        <div className="flex flex-col gap-tight rounded-md border border-border-subtle bg-surface-base p-snug" data-testid="reflux-input">
          <p className="text-micro text-text-muted">
            粘贴平台导出 CSV（表头需含「素材名称 / 消耗 / 点击率 / 转化数」，巨量/磁力/视频号常用别名自动识别）：
          </p>
          <textarea
            value={csvText}
            onChange={(event) => setCsvText(event.target.value)}
            rows={5}
            placeholder={'素材名称,消耗,点击率,转化数\nE01_雨夜追凶,1024.5,3.25%,18'}
            className="w-full rounded-md border border-border-subtle bg-surface-raised px-snug py-tight font-mono text-caption text-text-primary focus:border-brand-primary focus:outline-none"
            data-testid="reflux-csv-text"
          />
          <div className="flex items-center gap-tight">
            <button
              type="button"
              data-testid="reflux-import-confirm"
              onClick={() => void doImport()}
              disabled={busy || !csvText.trim()}
              className="ui-btn ui-btn--primary ui-btn--sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="h-3.5 w-3.5" aria-hidden="true" />}
              解析并导入
            </button>
            {desktop?.pickFile ? (
              <button
                type="button"
                data-testid="reflux-import-file"
                onClick={() => void onPickFile()}
                disabled={busy}
                className="ui-btn ui-btn--secondary ui-btn--sm"
              >
                选择 CSV 文件
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="rounded-md border border-status-error/40 bg-status-error/10 px-snug py-tight text-caption text-status-error" data-testid="reflux-error">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center gap-micro py-snug text-caption text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> 读取中…
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          compact
          icon={<FileUp className="h-6 w-6" />}
          title="还没有投放回流数据"
          description={data?.reason || '导入巨量/磁力/视频号导出的报表 CSV 后，这里会显示每个素材的真实消耗与效果。'}
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border-subtle">
          <table className="w-full border-collapse text-caption" data-testid="reflux-table">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-base text-left text-micro text-text-muted">
                <th className="px-snug py-tight font-medium">素材名称</th>
                <th className="px-snug py-tight text-right font-medium">消耗(元)</th>
                <th className="px-snug py-tight text-right font-medium">CTR</th>
                <th className="px-snug py-tight text-right font-medium">转化</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.name}
                  className="border-b border-border-subtle/60 last:border-0 hover:bg-surface-elevated/60"
                  data-testid="reflux-row"
                >
                  <td className="max-w-[280px] truncate px-snug py-tight text-text-primary" title={row.name}>{row.name}</td>
                  <td className="px-snug py-tight text-right u-num text-text-primary">{perfSummaryDisplay(row.spend)}</td>
                  <td className="px-snug py-tight text-right u-num text-text-secondary">{row.ctr}%</td>
                  <td className="px-snug py-tight text-right u-num text-text-secondary">{row.conversions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
