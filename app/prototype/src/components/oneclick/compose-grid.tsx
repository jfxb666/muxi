/**
 * 阶段 3 成片工位(W3.4 预览表格合一):
 * 行 = 封面帧 + 序号 + 分集区间 + 时长 + 梯队徽章 + 结尾/变体标签 + 旁白摘要 + 勾选;
 * 顶部「本批摘要」常驻(条数/总时长/预计转码/梯队分布);
 * 搜索/筛选/排序(复用 store 视图态,与导出区联动) / 拖拽排序 / 移除所选+撤销
 * / 智能挑 10 条 / 生成变体 / 视图保存到 localStorage(oneclick: 前缀)。
 * P1-1 生成锁:识别或合成进行中时,勾选/拖拽/移除/挑片/播放全部停用。
 * 封面帧:previewResolve→mediaUrl 取原片帧,前端 <video> 定格;不可读时 E{n} 占位如实降级。
 * W6.2 性能加固:组合行超过阈值启用虚拟滚动(只渲染视口±overscan 的行,
 * 上下 spacer 撑高),行组件 memo 化 + 回调稳定化,封面帧只对可见窗口预取——
 * 200+ 行滚动不掉帧。
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { JSX } from 'react';
import type { ComboItem } from '../../desktop/bridge';
import { desktop } from '../../desktop/bridge';
import {
  useOneclickStore,
  type ComposeFilter,
  type ComposeSort,
} from '../../stores/oneclick.store';
import { smartPick } from '../../utils/smart-pick';
import { batchDigest, composeTableRows, coverFramePlan, frameKey, type ComboTableRow } from '../../utils/combo-table';
import {
  VIRTUAL_ROW_HEIGHT,
  VIRTUAL_THRESHOLD,
  visibleWindow,
} from '../../utils/virtual-list';
import { EmptyState } from '../ui/empty-state';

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

/** 行内标签统一样式 */
const TAG = 'rounded-sm px-micro py-micro text-micro font-medium whitespace-nowrap';

/** 封面帧定格:video 停在组合起点;无 url 时 E{n} 占位(原片不可读如实降级) */
function CoverFrame({ url, episode, atSec }: { url: string | null | undefined; episode: number; atSec: number }) {
  if (!url) {
    return (
      <span
        data-testid="cover-placeholder"
        className="flex h-9 w-16 shrink-0 items-center justify-center rounded-sm border border-border-subtle bg-surface-base text-micro text-text-muted u-num"
      >
        E{episode}
      </span>
    );
  }
  return (
    <video
      src={url}
      preload="none"
      muted
      playsInline
      data-testid="cover-frame"
      className="h-9 w-16 shrink-0 rounded-sm border border-border-subtle bg-surface-base object-cover"
      onLoadedMetadata={(event) => {
        try {
          event.currentTarget.currentTime = atSec;
        } catch {
          // 个别媒体源不支持 seek,保持首帧即可
        }
      }}
    />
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

/** 阶段 3 成片工位:本批摘要 + 组合表(看—选—排一屏完成) */
export function ComposeGrid(): JSX.Element | null {
  const estimate = useOneclickStore((s) => s.estimate);
  const demoId = useOneclickStore((s) => s.demoId);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const selection = useOneclickStore((s) => s.selection);
  const setSelection = useOneclickStore((s) => s.setSelection);
  const composeSearch = useOneclickStore((s) => s.composeSearch);
  const setComposeSearch = useOneclickStore((s) => s.setComposeSearch);
  const composeFilter = useOneclickStore((s) => s.composeFilter);
  const setComposeFilter = useOneclickStore((s) => s.setComposeFilter);
  const composeSort = useOneclickStore((s) => s.composeSort);
  const setComposeSort = useOnclickSafeSort();
  const composeOrder = useOneclickStore((s) => s.composeOrder);
  const setComposeOrder = useOneclickStore((s) => s.setComposeOrder);
  const composeUndo = useOneclickStore((s) => s.composeUndo);
  const pushComposeUndo = useOneclickStore((s) => s.pushComposeUndo);
  const undoCompose = useOneclickStore((s) => s.undoCompose);
  const composePlaying = useOneclickStore((s) => s.composePlaying);
  const setComposePlaying = useOneclickStore((s) => s.setComposePlaying);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const runPhase = useOneclickStore((s) => s.runPhase);
  const addVariants = useOneclickStore((s) => s.addVariants);

  const allRef = useRef<HTMLInputElement | null>(null);
  const dragNoRef = useRef<number | null>(null);
  const [viewNames, setViewNames] = useState<string[]>([]);
  const [viewNameInput, setViewNameInput] = useState('');
  // W3.4 封面帧缓存:frameKey → media url(同工程内复用,切工程清空)
  const framesRef = useRef<Record<string, string | null>>({});
  const [frameUrls, setFrameUrls] = useState<Record<string, string | null>>({});
  // W6.2 虚拟滚动:滚动容器 ref + 当前滚动位置/视口高(ResizeObserver 跟随)
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);

  const generating = analyzing || runPhase === 'running';
  const combos = estimate?.combos ?? [];

  // W3.4:搜索 → 筛选 → 排序 → 拖拽顺序,统一在纯函数层(compose-table)完成
  const rows = useMemo(
    () =>
      composeTableRows(combos, {
        search: composeSearch,
        filter: composeFilter,
        sort: composeSort,
        order: composeOrder,
      }),
    [combos, composeSearch, composeFilter, composeSort, composeOrder],
  );

  // W3.4 顶部本批摘要常驻:只统计勾选集,与生成条/导出区同一口径
  const digest = useMemo(() => batchDigest(combos, selection), [combos, selection]);

  const allSelected = combos.length > 0 && selection.length === combos.length;
  const someSelected = selection.length > 0 && !allSelected;

  // W6.2 虚拟滚动:大表只渲染可见窗口;小表保持全量渲染(行为与旧版一致)
  const virtual = rows.length > VIRTUAL_THRESHOLD;
  const vis = useMemo(
    () => visibleWindow({ total: rows.length, scrollTop, viewportHeight }),
    [rows.length, scrollTop, viewportHeight],
  );
  const visibleRows = useMemo(
    () => (virtual ? rows.slice(vis.start, vis.end) : rows),
    [virtual, rows, vis],
  );

  // 视口高度测量:容器挂载/尺寸变化时跟随(测试环境无 ResizeObserver 时退化为一次性测量)
  const tableMounted = virtual && rows.length > 0;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !tableMounted) return undefined;
    const update = () => setViewportHeight(el.clientHeight);
    update();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [tableMounted]);

  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = someSelected;
  }, [someSelected]);

  useEffect(() => {
    setViewNames(listViewNames());
  }, []);

  // 切工程清空封面帧缓存,防止串用上一部剧的帧
  useEffect(() => {
    framesRef.current = {};
    setFrameUrls({});
  }, [materialDir]);

  // 搜索/筛选/排序/换工程后行集变化:滚动位置归零(拖拽重排不打断滚动位置)
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setScrollTop(0);
  }, [composeSearch, composeFilter, composeSort, estimate]);

  // W3.4 封面帧预取:只对可见窗口去重抽帧(200+ 行时不再全量打 IPC),previewResolve→mediaUrl 逐个解析
  // W6.2:整窗解析完成后一次性合入 state——逐条 setFrameUrls 会在滚动时引发每帧一次的全表重渲染
  useEffect(() => {
    if (!desktop?.previewResolve || !desktop?.mediaUrl) return;
    let alive = true;
    const plan = coverFramePlan(
      visibleRows.map((row) => row.item),
      visibleRows.map((row) => row.no),
    );
    void (async () => {
      const updates: Record<string, string | null> = {};
      for (const req of plan) {
        const key = frameKey(req.episode, req.atSec);
        if (framesRef.current[key] !== undefined) continue;
        let url: string | null = null;
        try {
          const resolved = await desktop.previewResolve!({
            episode: req.episode,
            startMs: req.atSec * 1000,
            endMs: req.atSec * 1000 + 1500,
          });
          const segment = resolved.segments?.[0];
          if (resolved.ok && segment?.path) {
            const media = await desktop.mediaUrl!(segment.path);
            if (media.ok && media.url) url = media.url;
          }
        } catch {
          url = null;
        }
        if (!alive) return;
        framesRef.current[key] = url;
        updates[key] = url;
      }
      if (!alive) return;
      if (Object.keys(updates).length > 0) {
        setFrameUrls((prev) => ({ ...prev, ...updates }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [visibleRows]);

  const onTableScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop);
  }, []);

  // W6.2 回调稳定化:全部经 store.getState() 取最新值,引用恒定 → memo 行组件跳过无关重渲染
  const toggleOne = useCallback((no: number) => {
    const s = useOneclickStore.getState();
    if (s.analyzing || s.runPhase === 'running') return;
    const next = new Set(s.selection);
    if (next.has(no)) next.delete(no);
    else next.add(no);
    // 勾选集始终按组合顺序存放:命名序号、生成顺序与表格顺序保持一致
    s.setSelection((s.estimate?.combos ?? []).filter((item) => next.has(item.no)).map((item) => item.no));
  }, []);

  const toggleAll = useCallback(() => {
    const s = useOneclickStore.getState();
    if (s.analyzing || s.runPhase === 'running') return;
    const cur = s.estimate?.combos ?? [];
    const allPicked = cur.length > 0 && s.selection.length === cur.length;
    s.setSelection(allPicked ? [] : cur.map((item) => item.no));
  }, []);

  const onDragStart = useCallback((no: number) => {
    dragNoRef.current = no;
  }, []);

  const onDragOver = useCallback((event: React.DragEvent<HTMLTableRowElement>) => {
    if (dragNoRef.current !== null) event.preventDefault();
  }, []);

  // 拖拽排序:以当前展示顺序为基,把拖起行移到落点之前
  const onRowDrop = useCallback(
    (targetNo: number) => {
      const from = dragNoRef.current;
      dragNoRef.current = null;
      const s = useOneclickStore.getState();
      if (from === null || from === targetNo || s.analyzing || s.runPhase === 'running') return;
      const display = composeTableRows(s.estimate?.combos ?? [], {
        search: s.composeSearch,
        filter: s.composeFilter,
        sort: s.composeSort,
        order: s.composeOrder,
      }).map((row) => row.no);
      const fromIdx = display.indexOf(from);
      const toIdx = display.indexOf(targetNo);
      if (fromIdx < 0 || toIdx < 0) return;
      display.splice(toIdx, 0, display.splice(fromIdx, 1)[0]);
      s.pushComposeUndo({ kind: 'order', prev: s.composeOrder });
      s.setComposeOrder(display);
    },
    [],
  );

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
    setComposePlaying(!composePlaying);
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
    if (view.filter === 'all' || view.filter === 'hook' || view.filter === 'original' || view.filter === 'variant') {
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

  const renderRow = (row: ComboTableRow) => (
    <ComposeRow
      key={row.no}
      row={row}
      picked={selectedSet.has(row.no)}
      playing={playingNo === row.no}
      generating={generating}
      frameUrl={frameUrls[frameKey(row.item.startEpisode, row.item.startMs / 1000)]}
      onToggle={toggleOne}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onRowDrop}
    />
  );

  return (
    <section data-testid="compose-grid" className="flex flex-col gap-snug u-glass rounded-xl p-base">
      <div className="flex items-center justify-between gap-snug">
        <h2 className="text-h3 font-semibold text-text-primary">第三步 · 成片预览与导出</h2>
        <span className="inline-flex items-center gap-micro rounded-full border border-border-subtle bg-surface-base px-snug py-micro text-micro text-text-secondary">
          <span className="u-num font-medium text-text-primary">{combos.length}</span> 条组合
        </span>
      </div>
      {/* W3.4 本批摘要常驻:勾选集条数/总时长/预计转码/梯队分布,生成中也不消失 */}
      <div
        data-testid="compose-batch-summary"
        className="flex flex-wrap items-center gap-x-snug gap-y-micro rounded-md border border-border-subtle/60 bg-surface-base px-snug py-tight text-micro text-text-secondary"
      >
        <span className="u-num font-medium text-text-primary">{digest.count}</span> 条已选 ·
        总时长 <span className="u-num font-medium text-text-primary">{Math.round(digest.totalMin)} 分钟</span> ·
        预计转码约 <span className="u-num">{digest.encodeMin} 分钟</span>
        <span className="inline-flex items-center gap-micro">
          {(['surge', 'steady', 'probe'] as const).map((tier) => (
            <span
              key={tier}
              data-testid={`compose-summary-${tier}`}
              className={`rounded-sm border px-micro py-[1px] font-semibold ${rowTierClass(tier)}`}
            >
              {tierLabel(tier)} {digest.counts[tier]}
            </span>
          ))}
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
          {rows.length !== combos.length ? ` · 筛出 ${rows.length} 条` : ''}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-md bg-surface-base px-snug py-base text-caption text-text-muted">
          没有匹配的组合:换个搜索词或筛选条件试试。
        </p>
      ) : (
        <div
          ref={scrollRef}
          data-testid="compose-table"
          onScroll={onTableScroll}
          className="max-h-[420px] overflow-y-auto rounded-md border border-border-subtle [scrollbar-gutter:stable]"
        >
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-border-subtle bg-surface-base text-micro font-medium text-text-muted">
                <th scope="col" className="w-9 px-tight py-tight" aria-label="勾选" />
                <th scope="col" className="px-tight py-tight">封面</th>
                <th scope="col" className="px-tight py-tight">序号</th>
                <th scope="col" className="px-tight py-tight">分集</th>
                <th scope="col" className="px-tight py-tight">时长</th>
                <th scope="col" className="px-tight py-tight">梯队</th>
                <th scope="col" className="px-tight py-tight">结尾 / 标签</th>
                <th scope="col" className="px-tight py-tight">旁白</th>
              </tr>
            </thead>
            {virtual ? (
              <tbody>
                {/* W6.2 虚拟滚动:上下 spacer 撑起未渲染行的总高,只渲染可见窗口 */}
                <tr aria-hidden="true" style={{ height: vis.start * VIRTUAL_ROW_HEIGHT }}>
                  <td colSpan={8} className="p-0" />
                </tr>
                {visibleRows.map(renderRow)}
                <tr aria-hidden="true" style={{ height: (rows.length - vis.end) * VIRTUAL_ROW_HEIGHT }}>
                  <td colSpan={8} className="p-0" />
                </tr>
              </tbody>
            ) : (
              <tbody>{rows.map(renderRow)}</tbody>
            )}
          </table>
        </div>
      )}
      {demoId ? (
        <p className="text-micro text-text-muted">演示数据:仅供预览勾选交互,不参与真实预估与生成。</p>
      ) : null}
    </section>
  );
}

/** 行组件:表格一行 = 勾选 + 封面帧 + 序号 + 分集 + 时长 + 梯队 + 结尾标签 + 旁白摘要
 *  (W6.2 memo 化:配合稳定回调,滚动/勾选时只重渲染受影响的行) */
const ComposeRow = memo(function ComposeRow({
  row,
  picked,
  playing,
  generating,
  frameUrl,
  onToggle,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  row: ComboTableRow;
  picked: boolean;
  playing: boolean;
  generating: boolean;
  frameUrl: string | null | undefined;
  onToggle: (no: number) => void;
  onDragStart: (no: number) => void;
  onDragOver: (event: React.DragEvent<HTMLTableRowElement>) => void;
  onDrop: (no: number) => void;
}): JSX.Element {
  return (
    <tr
      data-testid={`compose-card-${row.no}`}
      data-selected={picked ? 'true' : 'false'}
      onClick={() => onToggle(row.no)}
      draggable={!generating}
      onDragStart={() => onDragStart(row.no)}
      onDragOver={onDragOver}
      onDrop={() => onDrop(row.no)}
      className={`cursor-grab border-b border-border-subtle/60 text-caption text-text-primary u-t-hover last:border-b-0 ${
        picked ? 'bg-brand-primary/5' : 'bg-surface-raised hover:bg-surface-elevated'
      } ${playing ? 'ring-2 ring-focus-ring' : ''}`}
    >
      <td className="px-tight py-tight align-middle" onClick={(event) => event.stopPropagation()}>
        <input
          type="checkbox"
          data-testid={`compose-check-${row.no}`}
          checked={picked}
          onChange={() => onToggle(row.no)}
          disabled={generating}
          aria-label={`勾选组合 #${row.no}`}
          className="accent-brand-primary"
        />
      </td>
      <td className="px-tight py-tight align-middle">
        <CoverFrame url={frameUrl} episode={row.item.startEpisode} atSec={row.item.startMs / 1000} />
      </td>
      <td className="px-tight py-tight align-middle font-medium u-num">#{row.no}</td>
      <td className="px-tight py-tight align-middle u-num">{row.episodes}</td>
      <td className="px-tight py-tight align-middle text-text-secondary u-num">{row.durationText}</td>
      <td className="px-tight py-tight align-middle">
        <span className={`inline-block rounded-sm border font-semibold ${row.tierClassName}`}>{row.tierLabel}</span>
      </td>
      <td className="px-tight py-tight align-middle">
        <span className="flex flex-wrap items-center gap-micro">
          {row.variantLabel ? (
            <span
              data-testid="combo-variant-label"
              title={`变体:来自基底组合 #${row.item.variantOf ?? '?'} 的开头×结尾重配`}
              className={`${TAG} border border-status-success/40 bg-status-success/10 font-semibold text-status-success u-num`}
            >
              {row.variantLabel}
            </span>
          ) : null}
          <span
            className={`${TAG} border ${
              row.endType === 'hook'
                ? 'border-border-strong bg-surface-elevated text-text-primary'
                : 'border-border-subtle bg-surface-base text-text-secondary'
            }`}
          >
            {row.endType === 'hook' ? '钩子结尾' : '原片结尾'}
          </span>
          {row.endingHook ? (
            <span
              data-testid="combo-cliffhanger"
              title="结尾在悬念点收束前卡断,留住钩子"
              className={`${TAG} border border-type-hook/40 bg-type-hook/10 font-semibold text-type-hook`}
            >
              卡点结尾
            </span>
          ) : null}
          {row.goldenOpen ? (
            <span
              data-testid="combo-golden-open"
              title="黄金3秒重剪:开头已前置到钩子点,前 3 秒为冲突画面+标题"
              className={`${TAG} border border-brand-primary/40 bg-brand-primary/10 font-semibold text-brand-primary`}
            >
              黄金3秒
            </span>
          ) : null}
        </span>
      </td>
      <td className="max-w-[180px] px-tight py-tight align-middle text-text-muted">
        <span className="line-clamp-1">{row.narration || '—'}</span>
      </td>
    </tr>
  );
});

/** 摘要梯队徽章配色(与 hook-tiers TIER_META 同源语义) */
function rowTierClass(tier: 'surge' | 'steady' | 'probe'): string {
  if (tier === 'surge') return 'border-brand-primary/30 bg-brand-primary/10 text-brand-primary';
  if (tier === 'steady') return 'border-type-hook/30 bg-type-hook/10 text-type-hook';
  return 'border-status-warning/30 bg-status-warning/10 text-status-warning';
}

function tierLabel(tier: 'surge' | 'steady' | 'probe'): string {
  return tier === 'surge' ? '冲量' : tier === 'steady' ? '稳健' : '测试';
}

/** setComposeSort 直取(独立小钩子仅为可读性) */
function useOnclickSafeSort() {
  return useOneclickStore((s) => s.setComposeSort);
}
