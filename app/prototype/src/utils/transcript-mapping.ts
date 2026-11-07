/**
 * 理解页产线产物换算纯函数。
 *
 * 输入全部来自 desktop.pipelineArtifacts()(bridge.ts 的 PipelineArtifacts):
 * - 集列表 ← offsets.files(真实文件名 + 时长)
 * - 台词表 ← subs_abs.rows(文件内 a/b + 绝对 aAbs/bAbs)
 * - 切点候选 ← plan.tsv 行(绝对秒 start/end)
 * - 句分布 ← 台词行按绝对秒落 48 桶
 *
 * 绝对秒 → 文件@文件内秒 的换算在此独立实现(与剪辑页 utils/cut-mapping.ts 互不依赖,
 * 避免同域文件互锁);换算规则:取最后一个 start <= t 的文件,at = t - start。
 */
import type { OffsetsFile, PipelineArtifacts } from '../desktop/bridge';

/** 句分布图固定 48 桶(沿用旧波形图 48 根柱的视觉密度) */
export const SENTENCE_BARS_BUCKET_COUNT = 48;

/** 单集信息:offsets.files[].n 是集号,与 subs_abs.n 同域 */
export interface EpisodeInfo {
  n: number;
  /** 真实素材文件名(offsets 探测名,缺失时回退「文件N」) */
  name: string;
  /** 文件时长(秒,探测不到为 null) */
  dur: number | null;
  /** 被 plan 切点引用的次数(起点集、终点集各计 1;0 = 未进入排片) */
  usedCount: number;
}

/** 台词行:文件内 a–b 用于时间码展示,aAbs–bAbs 用于句分布落桶 */
export interface SubLine {
  aAbs: number;
  bAbs: number;
  a: number;
  b: number;
  text: string;
}

/** 切点候选卡:plan.tsv 一行的展示投影(机制级,无内容级判断) */
export interface EndpointCard {
  no: number;
  title: string;
  /** 开头句原文(plan open 列) */
  open: string;
  /** 结尾句原文(plan endq 列) */
  endq: string;
  /** 「文件名 @ 分:秒.s」(绝对秒换算) */
  startPoint: string;
  endPoint: string;
}

/** 绝对秒定位结果:所在文件(n)+ 文件名 + 文件内秒 */
export interface FileAt {
  n: number;
  name: string;
  at: number;
}

const EPSILON = 1e-9;

/**
 * 绝对秒 → 所在素材文件@文件内秒。
 * 规则:取最后一个 start <= t 的文件(边界秒归属后一个文件);at 超出该文件时长时按 dur 收口。
 * offsets 缺失 / t 非法 / 早于第一个文件 → null。
 */
export function locateAbsSecond(files: OffsetsFile[], t: number): FileAt | null {
  if (!Number.isFinite(t)) return null;
  let hit: OffsetsFile | null = null;
  for (const file of files) {
    if (file.n === null || file.start === null) continue;
    if (file.start <= t + EPSILON) {
      if (hit === null || (file.start ?? -Infinity) >= (hit.start ?? -Infinity)) {
        hit = file;
      }
    }
  }
  if (hit === null || hit.n === null) return null;
  const start = hit.start ?? 0;
  const at = Math.max(0, t - start);
  const dur = hit.dur;
  const clampedAt = dur !== null && dur > 0 ? Math.min(at, dur) : at;
  return { n: hit.n, name: hit.name ?? `文件${hit.n}`, at: clampedAt };
}

/** 秒 → 「分:秒.s」时间码(分不补零,例:754.26 → 12:34.2;非法/负数 → 「—」) */
export function formatClipped(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const whole = Math.floor(seconds);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  const tenth = Math.floor((seconds - whole) * 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenth}`;
}

/** 绝对秒 → 「文件名 @ 分:秒.s」;定位失败显示「—」 */
export function formatFileAt(files: OffsetsFile[], t: number): string {
  const loc = locateAbsSecond(files, t);
  return loc ? `${loc.name} @ ${formatClipped(loc.at)}` : '—';
}

/**
 * 集列表 ← offsets.files 派生:每集统计被 plan 行区间覆盖的次数
 * (起→终之间的每个文件都算被该条引用,与剪辑页「已用集数」的区间口径一致,
 *  避免跨集切点的中间集被误标「未用」)。offsets 缺失时返回空列表。
 */
export function episodesOf(artifacts: PipelineArtifacts | null): EpisodeInfo[] {
  const files = artifacts?.offsets?.files ?? [];
  const planRows = artifacts?.plan?.rows ?? [];
  const usedCounts = new Map<number, number>();
  for (const row of planRows) {
    const startLoc = locateAbsSecond(files, row.start);
    const endLoc = locateAbsSecond(files, Math.max(row.start, row.end - 0.001));
    if (!startLoc || !endLoc) continue;
    for (let n = startLoc.n; n <= endLoc.n; n += 1) {
      usedCounts.set(n, (usedCounts.get(n) ?? 0) + 1);
    }
  }
  return files
    .filter((file): file is OffsetsFile & { n: number } => file.n !== null)
    .map((file) => ({
      n: file.n,
      name: file.name ?? `文件${file.n}`,
      dur: file.dur,
      usedCount: usedCounts.get(file.n) ?? 0,
    }));
}

/** 某一集的字幕行(按 aAbs 升序;不改动入参,filter 已产生新数组) */
export function subsOfEpisode(artifacts: PipelineArtifacts | null, n: number): SubLine[] {
  const rows = artifacts?.subs?.rows ?? [];
  return rows
    .filter((row) => row.n === n)
    .sort((x, y) => x.aAbs - y.aAbs)
    .map((row) => ({ aAbs: row.aAbs, bAbs: row.bAbs, a: row.a, b: row.b, text: row.text }));
}

/**
 * 句分布 ← 台词行按 aAbs 落 48 桶,每桶计数按最大桶归一化到 0–1。
 * total 为该集时长(<=0 或 null → 全 0);aAbs 超出 [0,total] 收口到首末桶。
 */
export function sentenceBars(
  rows: ReadonlyArray<{ aAbs: number }>,
  total: number | null,
): number[] {
  const buckets = new Array<number>(SENTENCE_BARS_BUCKET_COUNT).fill(0);
  if (!total || total <= 0) return buckets;
  for (const row of rows) {
    const t = row.aAbs;
    if (!Number.isFinite(t)) continue;
    const raw = Math.floor((t / total) * SENTENCE_BARS_BUCKET_COUNT);
    const idx = Math.min(SENTENCE_BARS_BUCKET_COUNT - 1, Math.max(0, raw));
    buckets[idx] += 1;
  }
  const max = Math.max(...buckets);
  return max > 0 ? buckets.map((count) => count / max) : buckets;
}

/**
 * 切点候选卡 ← plan.rows 派生(机制级排条,非内容级推荐)。
 * start/end 绝对秒经 offsets 换算为「文件名 @ 分:秒.s」;offsets 缺失时显示「—」。
 */
export function planEndpointCards(artifacts: PipelineArtifacts | null): EndpointCard[] {
  const files = artifacts?.offsets?.files ?? [];
  const rows = artifacts?.plan?.rows ?? [];
  return rows.map((row) => ({
    no: row.no,
    title: row.title,
    open: row.open,
    endq: row.endq,
    startPoint: formatFileAt(files, row.start),
    endPoint: formatFileAt(files, row.end),
  }));
}
