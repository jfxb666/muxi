import { useEffect, useRef } from 'react';
import type { JSX } from 'react';
import type { ComboItem } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { EmptyState } from '../ui/empty-state';

/** ms → m:ss(组合时长展示) */
const formatDuration = (ms: number): string => {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

const episodeLabel = (item: ComboItem): string =>
  item.startEpisode === item.endEpisode
    ? `E${item.startEpisode}`
    : `E${item.startEpisode}-E${item.endEpisode}`;

function ComboBadges({ item }: { item: ComboItem }): JSX.Element {
  return (
    <div className="flex flex-wrap gap-micro">
      <span className="rounded-sm bg-status-warning/10 px-micro py-micro text-micro font-medium text-status-warning">
        高光开头
      </span>
      <span
        className={
          item.endType === 'hook'
            ? 'rounded-sm bg-brand-primary/10 px-micro py-micro text-micro font-medium text-brand-primary'
            : 'rounded-sm border border-border-subtle bg-surface-base px-micro py-micro text-micro text-text-secondary'
        }
      >
        {item.endType === 'hook' ? '钩子结尾' : '原片结尾'}
      </span>
    </div>
  );
}

/** 阶段 3 勾选网格:预估组合逐条勾选(badges + 剧集 + 时长),全选/半选 */
export function ComposeGrid(): JSX.Element | null {
  const estimate = useOneclickStore((s) => s.estimate);
  const demoId = useOneclickStore((s) => s.demoId);
  const selection = useOneclickStore((s) => s.selection);
  const setSelection = useOneclickStore((s) => s.setSelection);
  const allRef = useRef<HTMLInputElement | null>(null);
  const combos = estimate?.combos ?? [];
  const allSelected = combos.length > 0 && selection.length === combos.length;
  const someSelected = selection.length > 0 && !allSelected;

  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = someSelected;
  }, [someSelected]);

  if (!estimate || combos.length === 0) {
    return (
      <EmptyState
        title="还没有可勾选的成片组合"
        description="回阶段 2 完成识别与打点后,实时预估会在这里给出组合清单。"
      />
    );
  }

  const selectedSet = new Set(selection);
  const toggleAll = () => setSelection(allSelected ? [] : combos.map((item) => item.no));
  const toggleOne = (no: number) => {
    const next = new Set(selectedSet);
    if (next.has(no)) next.delete(no);
    else next.add(no);
    // 勾选集始终按组合顺序存放:命名序号、生成顺序与网格顺序保持一致
    setSelection(combos.filter((item) => next.has(item.no)).map((item) => item.no));
  };

  return (
    <section data-testid="compose-grid" className="flex flex-col gap-tight">
      <div className="flex items-center justify-between gap-micro">
        <label className="flex items-center gap-micro text-caption text-text-secondary">
          <input
            ref={allRef}
            type="checkbox"
            data-testid="compose-select-all"
            checked={allSelected}
            onChange={toggleAll}
            className="accent-brand-primary"
          />
          全选
        </label>
        <span className="text-caption text-text-muted u-num">
          已选择 {selection.length}/{combos.length}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-tight sm:grid-cols-3">
        {combos.map((item) => {
          const picked = selectedSet.has(item.no);
          return (
            <button
              key={item.no}
              type="button"
              data-testid={`compose-card-${item.no}`}
              aria-pressed={picked}
              onClick={() => toggleOne(item.no)}
              className={`flex flex-col gap-micro rounded-md border p-tight text-left transition-colors ${
                picked
                  ? 'border-brand-primary bg-brand-primary/5'
                  : 'border-border-subtle bg-surface-raised hover:border-border-strong'
              }`}
            >
              <span className="flex items-center justify-between gap-micro">
                <span className="text-caption font-medium text-text-primary u-num">
                  #{item.no} · {episodeLabel(item)}
                </span>
                <span className="text-micro text-text-muted u-num">
                  {formatDuration(item.endMs - item.startMs)}
                </span>
              </span>
              <ComboBadges item={item} />
              {item.narration ? (
                <span className="line-clamp-1 text-micro text-text-muted">{item.narration}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      {demoId ? (
        <p className="text-micro text-text-muted">演示数据:仅供预览勾选交互,不参与真实预估与生成。</p>
      ) : null}
    </section>
  );
}
