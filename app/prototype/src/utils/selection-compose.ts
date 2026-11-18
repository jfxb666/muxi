import type { AiPoint, ComboEstimate, ComboItem, ProjectParamSchemaItem } from '../desktop/bridge';
import type { CandidateDecision } from './selection-state';

/**
 * 组合编排的纯逻辑:常用六项映射、高级区分组、勾选/排序/智能挑10。
 *
 * 全部是既有 schema 键的别名映射,不新增任何产线参数键:
 * 内容风格→customHighlightAspects/customHookAspects,时长→minTotal/maxTotal,
 * 条数→quantityMode/customQuantity,开场方式→headRangeEpisodes/openPerHead/goldenCut,
 * 去重→avoidSimilar,黄金3秒→goldenCut。
 */

export type StartPlayerStart = 'hook' | 'highlight' | 'golden';

export interface CommonControl {
  title: string;
  /** 绑定到的真实 schema 键(至少一个) */
  keys: string[];
  hint: string;
}

export const COMMON_KEYS: CommonControl[] = [
  { title: '内容风格', keys: ['customHighlightAspects', 'customHookAspects'], hint: '自然语言描述要找的高光与钩子,保存后写回工程参数' },
  { title: '单条时长', keys: ['minTotal', 'maxTotal'], hint: '秒;超过可用组合会如实提示' },
  { title: '出片条数', keys: ['quantityMode', 'customQuantity'], hint: '最大数量由可用组合决定;指定数量按所选条数出片' },
  { title: '开场方式', keys: ['headRangeEpisodes', 'openPerHead', 'goldenCut'], hint: '开头取自前几集、每个开头产出几条、是否重做黄金3秒' },
  { title: '去重', keys: ['avoidSimilar'], hint: '规避相似组合;关闭可放宽相似度约束' },
  { title: '黄金3秒', keys: ['goldenCut'], hint: '开头 3 秒叠剧名与悬念问句' },
];

/** 高级区分组顺序:先给真正常用的进阶项,余下分组仍按 schema 出现顺序追加 */
export const ADVANCED_GROUP_ORDER = ['组合策略', '成片', '素材', 'AI 分析', '视觉增强', '工程', '高级'];

export const COMMON_KEY_SET: ReadonlySet<string> = new Set(COMMON_KEYS.flatMap((item) => item.keys));

export interface AdvancedGroup {
  title: string;
  items: ProjectParamSchemaItem[];
}

/** schema → 高级分组(schema 为真实参数中心,label/hint/type/options 原样透传) */
export function advancedGroups(schema: readonly ProjectParamSchemaItem[]): AdvancedGroup[] {
  const seen = new Set<string>();
  const buckets = new Map<string, ProjectParamSchemaItem[]>();
  for (const item of schema) {
    if (COMMON_KEY_SET.has(item.key) || seen.has(item.key)) continue;
    seen.add(item.key);
    const list = buckets.get(item.group) ?? [];
    list.push(item);
    buckets.set(item.group, list);
  }
  const titles = [
    ...ADVANCED_GROUP_ORDER.filter((title) => buckets.has(title)),
    ...[...buckets.keys()].filter((title) => !ADVANCED_GROUP_ORDER.includes(title)),
  ];
  return titles.map((title) => ({ title, items: buckets.get(title) as ProjectParamSchemaItem[] }));
}

/**
 * 有效参数 = 真实 config 叠加未保存 overrides;给了 schemaKeys 时再剔除 schema 外键,
 * 保证不会把前端臆造的键写进组合器。
 */
export function effectiveConfig(
  config: Readonly<Record<string, unknown>>,
  overrides: Readonly<Record<string, unknown>>,
  extra?: Readonly<Record<string, unknown>>,
  schemaKeys?: readonly string[],
): Record<string, unknown> {
  const allowed = schemaKeys ? new Set(schemaKeys) : null;
  const effective: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config ?? {})) {
    if (value !== undefined && (!allowed || allowed.has(key))) effective[key] = value;
  }
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value !== undefined && (!allowed || allowed.has(key))) effective[key] = value;
  }
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (value !== undefined && (!allowed || allowed.has(key))) effective[key] = value;
  }
  return effective;
}

/** 候选三态 → 组合器 pointIds(源顺序,过滤在内存里完成,不改文件) */
export function resolveAcceptedIds(
  points: readonly AiPoint[],
  decisions: Readonly<Record<string, CandidateDecision | undefined>>,
): string[] {
  return points.filter((point) => decisions[point.point_id] === 'accepted').map((point) => point.point_id);
}

export type EndTypeFilter = 'all' | 'hook' | 'highlight';
export type ComboSort = 'source' | 'score' | 'duration';

export interface ComposePrefs {
  endType: EndTypeFilter;
  sort: ComboSort;
  smartPick: number;
}

export const DEFAULT_COMPOSE_PREFS: ComposePrefs = { endType: 'all', sort: 'source', smartPick: 10 };

export interface ComboState {
  estimate: ComboEstimate | null;
  /** 计入出片的组合序号与顺序(出片顺序即 order) */
  selection: number[];
  order: number[];
  pickedAll: boolean;
  prefs: ComposePrefs;
}

export function bootComboState(): ComboState {
  return { estimate: null, selection: [], order: [], pickedAll: false, prefs: { ...DEFAULT_COMPOSE_PREFS } };
}

const comboScore = (row: ComboItem): number =>
  Number.isFinite(row.endHookScoreWeighted) ? (row.endHookScoreWeighted as number)
    : Number.isFinite(row.endHookScore) ? (row.endHookScore as number)
      : -1;

/**
 * 展示排序:endType 状态优先(hook=悬念收尾 / highlight=原片收尾),
 * source=组合真实序号, score=结尾钩子分降序(缺分排后), duration=单条时长降序。
 * 只影响展示,不影响出片顺序。
 */
export function rankCombos(
  rows: readonly ComboItem[],
  prefs: Pick<ComposePrefs, 'endType' | 'sort'>,
  keyword: string | null = null,
): ComboItem[] {
  const matchesEnd = (row: ComboItem): boolean => {
    if (prefs.endType === 'all') return true;
    return prefs.endType === 'hook' ? row.endType === 'hook' : row.endType !== 'hook';
  };
  const text = keyword?.trim().toLowerCase() ?? '';
  const filtered = rows
    .filter(matchesEnd)
    .filter((row) => {
      if (!text) return true;
      const haystack = [
        row.narration ?? '',
        String(row.startEpisode),
        String(row.endEpisode),
        String(row.no),
        (row.startMs / 1000).toFixed(1),
      ].join(' ').toLowerCase();
      return haystack.includes(text);
    });
  return [...filtered].sort((a, b) => {
    if (prefs.sort === 'score') return comboScore(b) - comboScore(a) || a.no - b.no;
    if (prefs.sort === 'duration') return (b.endMs - b.startMs) - (a.endMs - a.startMs) || a.no - b.no;
    return a.no - b.no;
  });
}

export interface ComposeInput {
  estimate: ComboEstimate | null;
  selection?: number[];
  order?: number[];
  pickedAll?: boolean;
  prefs?: Partial<ComposePrefs>;
}

/**
 * 新预估回包到达:保留仍存在的勾选与顺序,清理消失的序号;
 * 不替我全选、不重置用户手选。pickedAll 只在序号集合完整时保持。
 */
export function applyComposeInput(
  previous: ComboState,
  estimateCombo: ComboEstimate | null,
  input: Readonly<Partial<Omit<ComposeInput, 'estimate'>>> | null = null,
): ComboState {
  const rest = input ?? {};
  const live = new Set((estimateCombo?.combos ?? []).map((row) => row.no));
  const keep = (list: readonly number[] | undefined): number[] =>
    [...new Set((list ?? []).filter((no) => live.has(no)))];
  const selection = keep(rest.selection ?? previous.selection);
  // order 是网格展示顺序,必须覆盖全部可用组合(不只是手选):手选/既有序在前,新出现的按源序号追加
  const order = keep(rest.order ?? previous.order).filter((no) => selection.includes(no));
  for (const no of selection) if (!order.includes(no)) order.push(no);
  for (const row of estimateCombo?.combos ?? []) if (!order.includes(row.no)) order.push(row.no);
  const pickedAll = Boolean(rest.pickedAll ?? previous.pickedAll)
    && live.size > 0
    && [...live].every((no) => selection.includes(no));
  return {
    estimate: estimateCombo,
    selection,
    order,
    pickedAll,
    prefs: { ...previous.prefs, ...(rest.prefs ?? {}) },
  };
}

/** 智能挑 10:不足 10 条全选;超过 10 条按可用序取前 10;手选序号原样保留在前 */
export function applySmartPick(estimateCombo: ComboEstimate | null, selection: readonly number[]): number[] {
  const rows = estimateCombo?.combos ?? [];
  if (rows.length === 0) return [];
  if (rows.length <= DEFAULT_COMPOSE_PREFS.smartPick) {
    const live = new Set(rows.map((row) => row.no));
    const picked = [...new Set(selection)].filter((no) => live.has(no));
    for (const row of rows) if (!picked.includes(row.no)) picked.push(row.no);
    return picked;
  }
  const live = new Set(rows.map((row) => row.no));
  const picked = [...new Set(selection)].filter((no) => live.has(no));
  for (const row of rows) {
    if (picked.length >= DEFAULT_COMPOSE_PREFS.smartPick) break;
    if (!picked.includes(row.no)) picked.push(row.no);
  }
  return picked.slice(0, DEFAULT_COMPOSE_PREFS.smartPick);
}

/** 全选:保留当前顺序,补齐可用组合 */
export function pickAll(state: ComboState): ComboState {
  const rows = state.estimate?.combos ?? [];
  const order = [...state.order];
  for (const row of rows) if (!order.includes(row.no)) order.push(row.no);
  return { ...state, selection: [...order], order, pickedAll: true };
}

export type StartEngine = 'none' | 'smart' | 'all';

/** 开摆引擎:不开 / 智能挑10 / 全部选上;切换的是勾选,不触碰参数与顺序 */
export function applyStartEngine(state: ComboState, engine: StartEngine): ComboState {
  if (engine === 'none') return { ...state, selection: [], order: [], pickedAll: false };
  if (engine === 'all') return pickAll(state);
  const selection = applySmartPick(state.estimate, state.selection);
  return { ...state, selection, order: selection, pickedAll: false };
}

/** 拖拽/键盘移动一次一位;越界返回原顺序(不产生无效写入) */
export function moveCombo(order: readonly number[], index: number, delta: number): number[] {
  const target = index + delta;
  if (index < 0 || index >= order.length || target < 0 || target >= order.length) return [...order];
  const next = [...order];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

/** 勾选切换:新增追加到末尾,取消从勾选与顺序同时移除 */
export function toggleComboSelection(state: ComboState, no: number): ComboState {
  if (state.selection.includes(no)) {
    return {
      ...state,
      selection: state.selection.filter((item) => item !== no),
      order: state.order.filter((item) => item !== no),
      pickedAll: false,
    };
  }
  return { ...state, selection: [...state.selection, no], order: [...state.order, no], pickedAll: false };
}