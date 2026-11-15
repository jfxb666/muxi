/**
 * 阶段 3 勾选网格(Task 6 + Task 8 v5 创新):
 * 搜索 / 结尾类型筛选 / 四种排序 / 拖拽排序 / 移除所选+Ctrl+Z 撤销
 * / 模拟播放 ×20 帧走完自动清 / 智能挑 10 条(钩子强度演示评分)
 * / 视图保存到 localStorage(oneclick: 前缀)。
 * P1-1 生成锁:识别或合成进行中时,勾选/拖拽/移除/挑片/播放全部停用。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { JSX } from 'react';
import type { ComboItem } from '../../desktop/bridge';
import {
  useOneclickStore,
  type ComposeFilter,
  type ComposeSort,
} from '../../stores/oneclick.store';
import { smartPick } from '../../utils/smart-pick';
import { comboTier, tierMeta, TIER_ORDER } from '../../utils/hook-tiers';
import { variantLabelOf } from '../../utils/variant-factory';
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

/** 保存视图的 localStorage 键前缀 */
const VIEW_PREFIX = 'oneclick:view:';

interface SavedView {
  search: string;
  filter: ComposeFilter;
  sort: ComposeSort;
  order: number[];
}

const FILTERS: { value: ComposeFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'hook', label: '钩子结尾' },
  { value: 'original', label: '原片结尾' },
  { value: 'variant', label: '变体' },
];

const SORTS: { value: ComposeSort; label: string }[] = [
  { value: 'default', label: '默认序号' },
  { value: 'duration-desc', label: '时长降序' },
  { value: 'episode-asc', label: '起始集升序' },
  { value: 'episode-desc', label: '起始集降序' },
  { value: 'tier', label: '梯队(冲量优先)' },
];

function ComboBadges({ item }: { item: ComboItem }): JSX.Element {
  // openType 恒为 'highlight',不再重复展示;保留结尾类型差异 + W3.2 变体标签 + W2.4 梯队徽章
  const meta = tierMeta(comboTier(item));
  const variantLabel = variantLabelOf(item);
  return (
    <div className="flex flex-wrap gap-micro">
      {variantLabel ? (
        <span
          data-testid="combo-variant-label"
          title={`变体:来自基底组合 #${item.variantOf ?? '?'} 的开头×结尾重配`}
          className="rounded-sm border border-status-success/40 bg-status-success/10 px-micro py-micro text-micro font-semibold text-status-success u-num"
        >
          {variantLabel}
        </span>
      ) : null}
      <span
        className={
          item.endType === 'hook'
            ? 'rounded-sm border border-border-strong bg-surface-elevated px-micro py-micro text-micro font-medium text-text-primary'
            : 'rounded-sm border border-border-subtle bg-surface-base px-micro py-micro text-micro text-text-secondary'
        }
      >
        {item.endType === 'hook' ? '钩子结尾' : '原片结尾'}
      </span>
      {item.endingHook ? (
        <span
          data-testid="combo-cliffhanger"
          title="结尾在悬念点收束前卡断,留住钩子"
          className="rounded-sm border border-type-hook/40 bg-type-hook/10 px-micro py-micro text-micro font-semibold text-type-hook"
        >
          卡点结尾
        </span>
      ) : null}
      {item.goldenOpen ? (
        <span
          data-testid="combo-golden-open"
          title="黄金3秒重剪:开头已前置到钩子点,前 3 秒为冲突画面+标题"
          className="rounded-sm border border-brand-primary/40 bg-brand-primary/10 px-micro py-micro text-micro font-semibold text-brand-primary"
        >
          黄金3秒
        </span>
      ) : null}
      <span className={`rounded-sm border px-micro py-micro text-micro font-semibold ${meta.className}`}>
        {meta.label}
      </span>
    </div>
  );
}

/** 列出已保存视图名(localStorage 扫描;不可用时为空) */
const listViewNames = (): string[] => {
  const names: string[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(VIEW_PREFIX)) names.push(key.slice(VIEW_PREFIX.length));
    }
  } catch {
    // localStorage 不可用(隐私模式等):视图功能静默降级
  }
  return names;
};

const TOOLBTN =
  'rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary u-t-hover hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border-subtle disabled:hover:text-text-primary';

/** 阶段 3 勾选网格:预估组合逐条勾选 + v5 视图工具行 */
export function ComposeGrid(): JSX.Element | null {
  const estimate = useOneclickStore((s) => s.estimate);
  const demoId = useOneclickStore((s) => s.demoId);
  const selection = useOneclickStore((s) => s.selection);
  const setSelection = useOneclickStore((s) => s.setSelection);
  const composeSearch = useOneclickStore((s) => s.composeSearch);
  const setComposeSearch = useOneclickStore((s) => s.setComposeSearch);
  const composeFilter = useOneclickStore((s) => s.composeFilter);
  const setComposeFilter = useOneclickStore((s) => s.setComposeFilter);
  const composeSort = useOneclickStore((s) => s.composeSort);
  const setComposeSort = useOneclickStore((s) => s.setComposeSort);
  const composeOrder = useOneclickStore((s) => s.composeOrder);
  const setComposeOrder = useOneclickStore((s) => s.setComposeOrder);
  const composeUndo = useOneclickStore((s) => s.composeUndo);
  const pushComposeUndo = useOneclickStore((s) => s.pushComposeUndo);
  const undoCompose = useOneclickStore((s) => s.undoCompose);
  const composePlaying = useOneclickStore((s) => s.composePlaying);
  const setComposePlaying = useOneclickStore((s) => s.setComposePlaying);
  const composePlayIndex = useOneclickStore((s) => s.composePlayIndex);
  const setComposePlayIndex = useOneclickStore((s) => s.setComposePlayIndex);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const runPhase = useOneclickStore((s) => s.runPhase);
  const addVariants = useOneclickStore((s) => s.addVariants);

  const allRef = useRef<HTMLInputElement | null>(null);
  const dragNoRef = useRef<number | null>(null);
  const [viewNames, setViewNames] = useState<string[]>([]);
  const [viewNameInput, setViewNameInput] = useState('');

  const generating = analyzing || runPhase === 'running';
  const combos = estimate?.combos ?? [];

  // v5:搜索 → 结尾筛选 → 排序 → 拖拽顺序(移动过的排前,其余按当前排序)
  const visible = useMemo(() => {
    const kw = composeSearch.trim().toLowerCase();
    let list = combos.filter((item) => {
      if (composeFilter === 'hook' && item.endType !== 'hook') return false;
      if (composeFilter === 'original' && item.endType === 'hook') return false;
      if (composeFilter === 'variant' && variantLabelOf(item) === null) return false;
      if (kw) {
        const hay = `#${item.no} ${episodeLabel(item)} ${item.variantLabel ?? ''} ${item.narration ?? ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
    if (composeSort === 'duration-desc') {
      list = [...list].sort((a, b) => b.endMs - b.startMs - (a.endMs - a.startMs));
    } else if (composeSort === 'episode-asc') {
      list = [...list].sort((a, b) => a.startEpisode - b.startEpisode || a.startMs - b.startMs);
    } else if (composeSort === 'episode-desc') {
      list = [...list].sort((a, b) => b.startEpisode - a.startEpisode || a.startMs - b.startMs);
    } else if (composeSort === 'tier') {
      // W2.4:梯队升序(冲量→稳健→测试),同梯队保持序号稳定
      list = [...list].sort(
        (a, b) => TIER_ORDER[comboTier(a)] - TIER_ORDER[comboTier(b)] || a.no - b.no,
      );
    }
    if (composeOrder.length > 0) {
      const rank = new Map(composeOrder.map((no, index) => [no, index]));
      const ordered = list.filter((item) => rank.has(item.no));
      const rest = list.filter((item) => !rank.has(item.no));
      ordered.sort((a, b) => (rank.get(a.no) ?? 0) - (rank.get(b.no) ?? 0));
      list = [...ordered, ...rest];
    }
    return list;
  }, [combos, composeSearch, composeFilter, composeSort, composeOrder]);

  const allSelected = combos.length > 0 && selection.length === combos.length;
  const someSelected = selection.length > 0 && !allSelected;

  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = someSelected;
  }, [someSelected]);

  useEffect(() => {
    setViewNames(listViewNames());
  }, []);

  if (!estimate || combos.length === 0) {
    return (
      <EmptyState
        compact
        title="还没有可勾选的成片组合"
        description="回阶段 2 完成识别与打点后,实时预估会在这里给出组合清单。"
        action={
          <button
            type="button"
            className="ui-btn ui-btn--secondary"
            onClick={() => useOneclickStore.getState().setStage(2)}
          >
            去打点
          </button>
        }
      />
    );
  }

  const selectedSet = new Set(selection);
  const toggleAll = () => {
    if (generating) return;
    setSelection(allSelected ? [] : combos.map((item) => item.no));
  };
  const toggleOne = (no: number) => {
    if (generating) return;
    const next = new Set(selectedSet);
    if (next.has(no)) next.delete(no);
    else next.add(no);
    // 勾选集始终按组合顺序存放:命名序号、生成顺序与网格顺序保持一致
    setSelection(combos.filter((item) => next.has(item.no)).map((item) => item.no));
  };

  const removeSelected = () => {
    if (selection.length === 0 || generating) return;
    pushComposeUndo({ kind: 'selection', prev: selection });
    setSelection([]);
  };

  const applySmartPick = () => {
    if (combos.length === 0 || generating) return;
    setSelection(smartPick(combos).map((item) => item.no));
  };

  const togglePlay = () => {
    if (generating) return;
    setComposePlayIndex(0);
    setComposePlaying(!composePlaying);
  };

  // 拖拽排序:以当前展示顺序为基,把拖起卡片移到落点之前
  const onCardDrop = (targetNo: number) => {
    const from = dragNoRef.current;
    dragNoRef.current = null;
    if (from === null || from === targetNo || generating) return;
    const display = visible.map((item) => item.no);
    const fromIdx = display.indexOf(from);
    const toIdx = display.indexOf(targetNo);
    if (fromIdx < 0 || toIdx < 0) return;
    display.splice(toIdx, 0, display.splice(fromIdx, 1)[0]);
    pushComposeUndo({ kind: 'order', prev: composeOrder });
    setComposeOrder(display);
  };

  const saveView = () => {
    const name = viewNameInput.trim();
    if (!name) return;
    const view: SavedView = {
      search: composeSearch,
      filter: composeFilter,
      sort: composeSort,
      order: composeOrder,
    };
    try {
      window.localStorage.setItem(VIEW_PREFIX + name, JSON.stringify(view));
    } catch {
      // 不可用时静默:不阻塞主流程
    }
    setViewNameInput('');
    setViewNames(listViewNames());
  };

  const applyView = (name: string) => {
    let view: Partial<SavedView> | null = null;
    try {
      view = JSON.parse(window.localStorage.getItem(VIEW_PREFIX + name) ?? 'null') as Partial<SavedView> | null;
    } catch {
      view = null;
    }
    if (!view) return;
    if (typeof view.search === 'string') setComposeSearch(view.search);
    if (view.filter === 'all' || view.filter === 'hook' || view.filter === 'original') {
      setComposeFilter(view.filter);
    }
    if (
      view.sort === 'default' || view.sort === 'duration-desc' || view.sort === 'episode-asc'
      || view.sort === 'episode-desc' || view.sort === 'tier'
    ) {
      setComposeSort(view.sort);
    }
    if (Array.isArray(view.order)) setComposeOrder(view.order.map(Number).filter((no) => Number.isFinite(no)));
  };

  const deleteView = (name: string) => {
    try {
      window.localStorage.removeItem(VIEW_PREFIX + name);
    } catch {
      // 同上,静默降级
    }
    setViewNames(listViewNames());
  };

  const playingNo = composePlaying ? (selection[0] ?? null) : null;

  return (
    <section data-testid="compose-grid" className="flex flex-col gap-snug u-glass rounded-xl p-base">
      <div className="flex items-center justify-between gap-snug">
        <h2 className="text-h3 font-semibold text-text-primary">第三步 · 成片预览与导出</h2>
        <span className="inline-flex items-center gap-micro rounded-full border border-border-subtle bg-surface-base px-snug py-micro text-micro text-text-secondary">
          <span className="u-num font-medium text-text-primary">{combos.length}</span> 条组合
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-snug">
        <input
          value={composeSearch}
          onChange={(event) => setComposeSearch(event.target.value)}
          data-testid="compose-search"
          placeholder="搜索序号 / 分集 / 旁白"
          className="w-44 rounded-md border border-border-control bg-surface-base px-snug py-tight text-body-sm text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:shadow-[0_0_0_3px_hsl(var(--color-brand-primary)/0.14)] focus:outline-none"
        />
        <div className="flex overflow-hidden rounded-md border border-border-subtle" role="group" aria-label="结尾类型筛选">
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              data-testid={`compose-filter-${filter.value}`}
              aria-pressed={composeFilter === filter.value}
              onClick={() => setComposeFilter(filter.value)}
              className={`px-snug py-tight text-caption font-medium u-t-hover ${
                composeFilter === filter.value
                  ? 'bg-brand-primary text-text-inverse'
                  : 'bg-surface-raised text-text-secondary hover:text-text-primary'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <select
          value={composeSort}
          onChange={(event) => setComposeSort(event.target.value as ComposeSort)}
          data-testid="compose-sort"
          aria-label="排序方式"
          className="rounded-md border border-border-control bg-surface-raised px-snug py-tight text-body-sm text-text-primary focus:border-brand-primary focus:shadow-[0_0_0_3px_hsl(var(--color-brand-primary)/0.14)] focus:outline-none"
        >
          {SORTS.map((sort) => (
            <option key={sort.value} value={sort.value}>
              {sort.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-snug">
        <button type="button" data-testid="compose-smart-pick" onClick={applySmartPick} disabled={generating} className={TOOLBTN}>
          智能挑 10 条
        </button>
        <button
          type="button"
          data-testid="compose-generate-variants"
          onClick={addVariants}
          disabled={generating || demoId !== ''}
          title="变体工厂:取所选(或第一条)组合作基底,按钩子点强度 3 开头 × 2 结尾批量生成变体(单点上限 12,时序重复自动跳过)"
          className={TOOLBTN}
        >
          生成变体
        </button>
        <button
          type="button"
          data-testid="compose-play"
          onClick={togglePlay}
          disabled={selection.length === 0 || generating}
          className={TOOLBTN}
        >
          {composePlaying ? '停止预览' : '预览所选'}
        </button>
        <button
          type="button"
          data-testid="compose-remove-selected"
          onClick={removeSelected}
          disabled={selection.length === 0 || generating}
          className={TOOLBTN}
        >
          移除所选({selection.length})
        </button>
        <button
          type="button"
          data-testid="compose-undo"
          onClick={undoCompose}
          disabled={composeUndo.length === 0 || generating}
          className={TOOLBTN}
        >
          撤销
        </button>
        <span className="mx-micro h-5 w-px bg-border-subtle" aria-hidden="true" />
        <input
          value={viewNameInput}
          onChange={(event) => setViewNameInput(event.target.value)}
          data-testid="compose-view-name"
          placeholder="视图名称"
          className="w-28 rounded-md border border-border-control bg-surface-base px-snug py-tight text-body-sm text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:shadow-[0_0_0_3px_hsl(var(--color-brand-primary)/0.14)] focus:outline-none"
        />
        <button type="button" data-testid="compose-view-save" onClick={saveView} disabled={!viewNameInput.trim()} className={TOOLBTN}>
          存视图
        </button>
        {viewNames.map((name) => (
          <span
            key={name}
            className="flex items-center gap-micro rounded-full border border-border-subtle bg-surface-base px-snug py-micro text-caption text-text-secondary"
            data-testid={`compose-view-chip-${name}`}
          >
            <button type="button" onClick={() => applyView(name)} className="font-medium hover:text-text-primary">
              {name}
            </button>
            <button
              type="button"
              aria-label={`删除视图 ${name}`}
              data-testid={`compose-view-delete-${name}`}
              onClick={() => deleteView(name)}
              className="text-text-muted hover:text-status-error"
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <div className="flex items-center justify-between gap-micro">
        <label className="flex items-center gap-micro text-caption text-text-secondary">
          <input
            ref={allRef}
            type="checkbox"
            data-testid="compose-select-all"
            checked={allSelected}
            onChange={toggleAll}
            disabled={generating}
            className="accent-brand-primary"
          />
          全选
        </label>
        <span className="text-caption text-text-muted u-num">
          已选择 {selection.length}/{combos.length}
          {visible.length !== combos.length ? ` · 筛出 ${visible.length} 条` : ''}
        </span>
      </div>
      {visible.length === 0 ? (
        <p className="rounded-md bg-surface-base px-snug py-base text-caption text-text-muted">
          没有匹配的组合:换个搜索词或筛选条件试试。
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-tight sm:grid-cols-3">
          {visible.map((item) => {
            const picked = selectedSet.has(item.no);
            return (
              <button
                key={item.no}
                type="button"
                data-testid={`compose-card-${item.no}`}
                aria-pressed={picked}
                onClick={() => toggleOne(item.no)}
                draggable={!generating}
                onDragStart={() => {
                  dragNoRef.current = item.no;
                }}
                onDragOver={(event) => {
                  if (dragNoRef.current !== null) event.preventDefault();
                }}
                onDrop={() => onCardDrop(item.no)}
                className={`flex cursor-grab flex-col gap-micro rounded-md border p-tight text-left u-t-hover ${
                  picked
                    ? 'border-brand-primary bg-brand-primary/5'
                    : 'border-border-subtle bg-surface-raised hover:border-border-strong'
                } ${playingNo === item.no ? 'ring-2 ring-focus-ring' : ''}`}
              >
                <span className="flex items-center justify-between gap-micro">
                  <span className="flex items-center gap-micro text-caption font-medium text-text-primary u-num">
                    {picked ? (
                      <Check aria-hidden="true" className="h-3.5 w-3.5 text-brand-primary" />
                    ) : null}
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
      )}
      {demoId ? (
        <p className="text-micro text-text-muted">演示数据:仅供预览勾选交互,不参与真实预估与生成。</p>
      ) : null}
    </section>
  );
}
