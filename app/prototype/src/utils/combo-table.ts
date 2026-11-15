/**
 * W3.4 成片工位升级:组合表格视图的纯逻辑层。
 * - composeTableRows:搜索/筛选/排序 → 表格行(预览与表格合一的数据底座);
 * - batchDigest:本批摘要(条数/总时长/预计转码/梯队分布),与 GenerateBar 同口径;
 * - coverFramePlan:按勾选集生成封面帧抽帧计划(主进程一次抽一集一帧,前端按需复用);
 * - frameKey:封面帧缓存键(episode:atSec 整秒),多组合共享同一集内邻近帧。
 * 纯函数、零 React 依赖;颜色只产语义类名。
 */
import type { ComboItem } from '../desktop/bridge';
import type { ComposeFilter, ComposeSort } from '../stores/oneclick.store';
import { comboTier, tierMeta, TIER_ORDER } from './hook-tiers';
import { variantLabelOf } from './variant-factory';

/** ms → m:ss(组合时长展示,与 compose-grid 原实现同口径) */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** 分集区间标签:E3 / E3-E5 */
export function episodeLabel(item: Pick<ComboItem, 'startEpisode' | 'endEpisode'>): string {
  return item.startEpisode === item.endEpisode
    ? `E${item.startEpisode}`
    : `E${item.startEpisode}-E${item.endEpisode}`;
}

/** 表格行:组合 + 预计算展示字段(梯队/标签/时长),行渲染不再重复推导 */
export interface ComboTableRow {
  item: ComboItem;
  no: number;
  episodes: string;
  durationMs: number;
  durationText: string;
  tier: ReturnType<typeof comboTier>;
  tierLabel: string;
  tierClassName: string;
  variantLabel: string | null;
  narration: string;
  endType: 'hook' | 'original';
  endingHook: boolean;
  goldenOpen: boolean;
}

/** 表格行构建:一处计算,搜索高亮/排序/渲染共用 */
export function toTableRow(item: ComboItem): ComboTableRow {
  const durationMs = Math.max(0, item.endMs - item.startMs);
  const tier = comboTier(item);
  const meta = tierMeta(tier);
  return {
    item,
    no: item.no,
    episodes: episodeLabel(item),
    durationMs,
    durationText: formatDuration(durationMs),
    tier,
    tierLabel: meta.label,
    tierClassName: meta.className,
    variantLabel: variantLabelOf(item),
    narration: item.narration ?? '',
    endType: item.endType === 'hook' ? 'hook' : 'original',
    endingHook: Boolean(item.endingHook),
    goldenOpen: Boolean(item.goldenOpen),
  };
}

/** 搜索匹配:序号/分集/旁白/变体标签(与原 compose-grid 网格搜索同haystack) */
export function rowMatchesKeyword(row: ComboTableRow, keyword: string): boolean {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return true;
  const hay = `#${row.no} ${row.episodes} ${row.variantLabel ?? ''} ${row.narration}`.toLowerCase();
  return hay.includes(kw);
}

/** 筛选:全部 / 钩子结尾 / 原片结尾 / 变体 */
export function rowMatchesFilter(row: ComboTableRow, filter: ComposeFilter): boolean {
  if (filter === 'hook') return row.endType === 'hook';
  if (filter === 'original') return row.endType === 'original';
  if (filter === 'variant') return row.variantLabel !== null;
  return true;
}

/** 排序:默认序号 / 时长降序 / 起始集升降 / 梯队(冲量优先);不改入参 */
export function sortRows(rows: readonly ComboTableRow[], sort: ComposeSort): ComboTableRow[] {
  const list = [...rows];
  if (sort === 'duration-desc') {
    list.sort((a, b) => b.durationMs - a.durationMs);
  } else if (sort === 'episode-asc') {
    list.sort((a, b) => a.item.startEpisode - b.item.startEpisode || a.item.startMs - b.item.startMs);
  } else if (sort === 'episode-desc') {
    list.sort((a, b) => b.item.startEpisode - a.item.startEpisode || a.item.startMs - b.item.startMs);
  } else if (sort === 'tier') {
    list.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.no - b.no);
  } else {
    list.sort((a, b) => a.no - b.no);
  }
  return list;
}

/**
 * 搜索 → 筛选 → 排序 → 手动顺序(移动过的排前,其余按当前排序)。
 * composeSearch/composeFilter/composeSort/composeOrder 与网格旧实现同一份 store 态,联动一致。
 */
export function composeTableRows(
  combos: readonly ComboItem[],
  view: { search: string; filter: ComposeFilter; sort: ComposeSort; order: readonly number[] },
): ComboTableRow[] {
  let rows = combos.map(toTableRow).filter((row) => rowMatchesFilter(row, view.filter));
  rows = rows.filter((row) => rowMatchesKeyword(row, view.search));
  rows = sortRows(rows, view.sort);
  if (view.order.length > 0) {
    const rank = new Map(view.order.map((no, index) => [no, index]));
    const ordered = rows.filter((row) => rank.has(row.no));
    const rest = rows.filter((row) => !rank.has(row.no));
    ordered.sort((a, b) => (rank.get(a.no) ?? 0) - (rank.get(b.no) ?? 0));
    rows = [...ordered, ...rest];
  }
  return rows;
}

/** 本批摘要:条数/总时长(分钟)/预计转码(0.6×实时,经验值)/梯队分布 */
export interface BatchDigest {
  count: number;
  totalMs: number;
  totalMin: number;
  encodeMin: number;
  counts: { surge: number; steady: number; probe: number };
}

/** 摘要计算:只统计 picks 里出现的组合;空集全零 */
export function batchDigest(combos: readonly ComboItem[], picks: readonly number[]): BatchDigest {
  const pickSet = new Set(picks);
  const picked = combos.filter((item) => pickSet.has(item.no));
  const totalMs = picked.reduce((sum, item) => sum + Math.max(0, item.endMs - item.startMs), 0);
  const totalMin = totalMs / 60_000;
  const counts = { surge: 0, steady: 0, probe: 0 };
  for (const item of picked) counts[comboTier(item)] += 1;
  return {
    count: picked.length,
    totalMs,
    totalMin,
    encodeMin: Math.max(1, Math.round(totalMin * 0.6)),
    counts,
  };
}

/** 封面帧抽帧计划条目:一集只抽一次,atSec 整秒;失败行展示 reason */
export interface CoverFrameRequest {
  episode: number;
  atSec: number;
}

/** 封面帧缓存键:episode:整秒 */
export function frameKey(episode: number, atSec: number): string {
  return `${episode}:${Math.max(0, Math.floor(atSec))}`;
}

/**
 * 勾选组合 → 去重抽帧计划(每组合取起点帧;同集 3s 内的取一次,减少 ffmpeg 次数)。
 * 输入顺序保持组合显示顺序;纯函数不改入参。
 */
export function coverFramePlan(combos: readonly ComboItem[], picks: readonly number[]): CoverFrameRequest[] {
  const pickSet = new Set(picks);
  const seen = new Set<string>();
  const plan: CoverFrameRequest[] = [];
  for (const item of combos) {
    if (!pickSet.has(item.no)) continue;
    const atSec = Math.max(0, item.startMs / 1000);
    // 3 秒内视为同一画面,合并抽帧
    const bucket = Math.floor(atSec / 3);
    const key = `${item.startEpisode}:${bucket}`;
    if (seen.has(key)) continue;
    seen.add(key);
    plan.push({ episode: item.startEpisode, atSec: Math.floor(atSec) });
  }
  return plan;
}
