/**
 * W5.4 A/B 实验对比(纯函数)：同剧多变体按实验组聚合 → CTR 差异 + 简单 t 检验置信区间。
 * 数据源 = 平台回流行(PerfRow)。分组口径：
 * - 行可带显式 group 字段(前端/主进程聚合时标注)；
 * - 否则按素材名的变体后缀 -V1..-V12 归组(W3.2 变体工厂命名约定)；
 * - 都没有 → 'other'(不编造分组)。
 * 统计口径：Welch t 检验(两组行样本的 CTR 均值差),95% CI 用 Welch–Satterthwaite 自由度;
 * p 值用正态近似(样本量小、只做方向参考,如实标注近似口径)。
 * 可判定性：每组 ≥2 行且合并方差 >0,否则返回 null —— 绝不编造显著性。
 */

/** 回流行(bridge.PerfRow / perf-store row 的最窄子集) */
export interface AbRowLike {
  name: string;
  spend: number;
  ctr: number;
  conversions: number;
  /** 显式实验组标记(可选);缺省按 name 的变体后缀推断 */
  group?: string;
}

/** 实验组聚合摘要 */
export interface AbGroupSummary {
  group: string;
  /** 该组行数(素材条数) */
  count: number;
  /** 总消耗(元) */
  spend: number;
  /** 消耗加权平均 CTR(%) */
  ctr: number;
  /** 总转化 */
  conversions: number;
  /** 组内 CTR 样本(供 t 检验) */
  ctrSamples: number[];
}

/** 两组对比结果 */
export interface AbComparison {
  /** 实验组 A(CTR 高的一组) */
  a: string;
  /** 基准组 B(CTR 低的一组) */
  b: string;
  /** CTR 差值(百分点) = A − B */
  diff: number;
  test: WelchResult;
  /** 简化判读:p<0.05 且 CI 不跨 0 */
  significant: boolean;
}

export interface AbCompareResult {
  groups: AbGroupSummary[];
  /** 未归组行数(归到 other 组,不丢数据) */
  ungrouped: number;
  /** 两组对比;不足两组/不可判定为 null */
  comparison: AbComparison | null;
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * 行 → 实验组名：显式 group 优先；否则取变体后缀(-V1..-V12 / V1)；否则 other。
 * W3.2 命名约定：变体在原素材名后追加 -V2 之类后缀。
 */
export function groupOfRow(row: AbRowLike | null | undefined): string {
  if (!row) return 'other';
  if (typeof row.group === 'string' && row.group.trim()) return row.group.trim();
  const name = typeof row.name === 'string' ? row.name : '';
  // 变体名形如「原名-V2 描述」:取最后一个 -Vn 段;不带分隔符的尾部 Vn(如「素材V3」)也认
  const match = name.match(/[-_ ]\(?(V\d{1,2})\)?[^V]*$/i) ?? name.match(/(V\d{1,2})\s*$/i);
  return match ? match[1].toUpperCase() : 'other';
}

/** 行列表 → 按组聚合摘要(组按名称排序稳定输出;纯函数不改入参) */
export function aggregateGroups(rows: ReadonlyArray<AbRowLike> | null | undefined): {
  groups: AbGroupSummary[];
  ungrouped: number;
} {
  const buckets = new Map<string, AbRowLike[]>();
  let ungrouped = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row.name !== 'string' || !row.name) continue;
    const group = groupOfRow(row);
    if (group === 'other') ungrouped += 1;
    const list = buckets.get(group) ?? [];
    list.push(row);
    buckets.set(group, list);
  }
  const groups: AbGroupSummary[] = [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([group, list]) => {
      const spend = list.reduce((sum, r) => sum + (Number(r.spend) || 0), 0);
      const ctr = spend > 0
        ? list.reduce((sum, r) => sum + (Number(r.ctr) || 0) * (Number(r.spend) || 0), 0) / spend
        : 0;
      return {
        group,
        count: list.length,
        spend: Math.round(spend * 100) / 100,
        ctr: Math.round(ctr * 100) / 100,
        conversions: list.reduce((sum, r) => sum + (Number(r.conversions) || 0), 0),
        ctrSamples: list.map((r) => Number(r.ctr)).filter((n) => Number.isFinite(n)),
      };
    });
  return { groups, ungrouped };
}

const mean = (xs: number[]): number => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
/** 样本方差(除以 n-1);n<2 → NaN */
const variance = (xs: number[]): number => {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
};

export interface WelchResult {
  /** Welch t 统计量 = (meanA − meanB) / se */
  t: number;
  /** Welch–Satterthwaite 自由度 */
  df: number;
  /** 双侧 p 值(正态近似;小样本只作方向参考) */
  p: number;
  /** 均值差 95% 置信区间(百分点) */
  ciLow: number;
  ciHigh: number;
}

/** 标准正态分布 CDF( Abramowitz–Stegun 近似,足够 p 值判读) */
const normalCdf = (x: number): number => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly =
    t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const cdf = 1 - (Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI)) * poly;
  return x >= 0 ? cdf : 1 - cdf;
};

/**
 * Welch t 检验：两组 CTR 行样本 → t/df/p/95%CI。
 * 不可判定(任一组 <2 行或合并方差为 0)返回 null —— 不编造显著性。
 */
export function welchTTest(
  a: ReadonlyArray<AbRowLike> | null | undefined,
  b: ReadonlyArray<AbRowLike> | null | undefined,
): WelchResult | null {
  const sa = (a ?? []).map((r) => Number(r?.ctr)).filter((n) => Number.isFinite(n));
  const sb = (b ?? []).map((r) => Number(r?.ctr)).filter((n) => Number.isFinite(n));
  if (sa.length < 2 || sb.length < 2) return null;
  const va = variance(sa);
  const vb = variance(sb);
  const se2 = va / sa.length + vb / sb.length;
  if (!Number.isFinite(se2) || se2 <= 0) return null;
  const meanA = mean(sa);
  const meanB = mean(sb);
  const t = (meanA - meanB) / Math.sqrt(se2);
  const df = se2 ** 2 / ((va / sa.length) ** 2 / (sa.length - 1) + (vb / sb.length) ** 2 / (sb.length - 1));
  const p = 2 * (1 - normalCdf(Math.abs(t)));
  // 95% CI 用正态近似 z=1.96(与 p 同口径,小样本偏保守提示)
  const half = 1.96 * Math.sqrt(se2);
  return {
    t: round3(t),
    df: round3(df),
    p: round3(p),
    ciLow: round3(meanA - meanB - half),
    ciHigh: round3(meanA - meanB + half),
  };
}

/** 行列表 → 分组聚合 + 最强对比(CTR 最高组 vs 最低组,均需可判定) */
export function compareGroups(rows: ReadonlyArray<AbRowLike> | null | undefined): AbCompareResult {
  const { groups, ungrouped } = aggregateGroups(rows);
  if (groups.length < 2) return { groups, ungrouped, comparison: null };
  const byCtr = [...groups].sort((x, y) => y.ctr - x.ctr);
  const top = byCtr[0];
  const bottom = byCtr[byCtr.length - 1];
  const bucketOf = (group: string): AbRowLike[] =>
    (Array.isArray(rows) ? rows : []).filter((r) => r && groupOfRow(r) === group);
  const test = welchTTest(bucketOf(top.group), bucketOf(bottom.group));
  if (!test) return { groups, ungrouped, comparison: null };
  const diff = round3(top.ctr - bottom.ctr);
  return {
    groups,
    ungrouped,
    comparison: {
      a: top.group,
      b: bottom.group,
      diff,
      test,
      significant: test.p < 0.05 && test.ciLow > 0,
    },
  };
}
