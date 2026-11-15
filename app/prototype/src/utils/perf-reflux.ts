/**
 * W4.3 投放回流视图层:平台报表行(perf-store 产物)→ 钩子点的真实数据列。
 * 匹配口径:点描述/理由/标签包含素材名(报表素材名通常带集号+片段词,与点描述同源);
 * 多素材同时命中取消耗最高的一行(投放预算最集中的那条最具参考性)。
 * 纯函数、零 React 依赖;无匹配返回 null,梯队卡如实不显示数据列。
 */
import type { AiPoint } from '../desktop/bridge';

/** perf-store.cjs 的一行(bridge.PerfRow 的结构子集;测试用最窄类型) */
export interface PerfRowLike {
  name: string;
  spend: number;
  ctr: number;
  conversions: number;
}

/** 点上挂的回流数据列 */
export interface PointPerf {
  name: string;
  spend: number;
  ctr: number;
  conversions: number;
}

/** 单点匹配:点描述/理由/标签与素材名互相包含(报表名常带前后缀)即命中 */
export function perfForPoint(
  point: Pick<AiPoint, 'description' | 'content' | 'tag'> | null | undefined,
  rows: ReadonlyArray<PerfRowLike> | null | undefined,
): PointPerf | null {
  const list = Array.isArray(rows) ? rows : [];
  if (!point || list.length === 0) return null;
  const haystacks = [point.description, point.content, point.tag]
    .filter((text): text is string => typeof text === 'string' && text.length > 0);
  if (haystacks.length === 0) return null;
  let best: PerfRowLike | null = null;
  for (const row of list) {
    if (!row || typeof row.name !== 'string' || !row.name) continue;
    const needle = row.name;
    const hit = haystacks.some((text) => text.includes(needle) || needle.includes(text) || text.includes(stripEpisode(needle)));
    if (!hit) continue;
    if (!best || (Number(row.spend) || 0) > (Number(best.spend) || 0)) best = row;
  }
  return best ? { name: best.name, spend: best.spend, ctr: best.ctr, conversions: best.conversions } : null;
}

/** 报表素材名常带集号/变体后缀(E01_雨夜追凶 / 雨夜追凶2):剥掉集号与尾缀数字后按核心词匹配点描述 */
const stripEpisode = (name: string): string =>
  name.replace(/^E\d+\s*[-_]?/i, '').replace(/^第?\d+\s*[集话期]\s*[-_]?/, '').replace(/\d+$/,'').trim();

/** 点列表 → 逐点附回流数据列(perf 字段;不改入参点本身) */
export function attachPerf<T extends AiPoint>(
  points: ReadonlyArray<T> | null | undefined,
  rows: ReadonlyArray<PerfRowLike> | null | undefined,
): Array<T & { perf: PointPerf | null }> {
  return (points ?? []).map((point) => ({ ...point, perf: perfForPoint(point, rows) }));
}
