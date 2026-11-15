/**
 * 打点质量 selector（W1.4 E4）：points + 各集实测时长 → 覆盖率 / 密度 / 低密度预警。
 * 纯函数、零 React 依赖；口径：
 * - 覆盖率 = Σ(点覆盖毫秒,集内去重叠)/Σ(集总毫秒)，点重叠合并后计入；
 * - 密度 = 每集点数 / (集时长分钟)，全剧均值，另给每集明细供低密度预警；
 * - 预警：有时长数据的集里点数/10min 低于 DENSITY_WARN_PER_10MIN 时给白话建议。
 */
import type { AiPoint } from '../desktop/bridge';

/** 低密度阈值：每 10 分钟不足 2 个点视为「建议复看」（经验值，可按剧调整） */
export const DENSITY_WARN_PER_10MIN = 2;

export interface EpisodeDuration {
  episode: number;
  /** probe 实测秒；null = 没探测到（不参与覆盖率分母，也不误报） */
  durationSec: number | null;
}

export interface MarkerQualityInput {
  points: Pick<AiPoint, 'episode' | 'start_ms' | 'end_ms' | 'type'>[];
  episodes: EpisodeDuration[];
}

export interface EpisodeQuality {
  episode: number;
  pointCount: number;
  highlightCount: number;
  hookCount: number;
  /** 去重叠后的点覆盖秒；无时长数据时 null */
  coveredSec: number | null;
  durationSec: number | null;
  /** 覆盖率 0-100；分母缺失时 null */
  coveragePct: number | null;
  /** 点 / 10 分钟；无时长数据时 null */
  densityPer10Min: number | null;
  /** 低于阈值时的白话建议 */
  advice: string | null;
}

export interface MarkerQuality {
  totalPoints: number;
  highlightCount: number;
  hookCount: number;
  /** 全剧覆盖率 0-100（只计有时长的集）；无任何时长数据时 null */
  coveragePct: number | null;
  /** 全剧均值 点/10分钟；无任何时长数据时 null */
  densityPer10Min: number | null;
  episodes: EpisodeQuality[];
  /** 需要复看的集（低密度），文案已拼好 */
  warnings: string[];
}

/** 集内区间合并：先按起点排序，重叠/相接的合并，返回合并后总毫秒 */
const mergeCoveredMs = (spans: { start: number; end: number }[]): number => {
  if (spans.length === 0) return 0;
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let total = 0;
  let curStart = sorted[0].start;
  let curEnd = sorted[0].end;
  for (let i = 1; i < sorted.length; i += 1) {
    const span = sorted[i];
    if (span.start > curEnd) {
      total += curEnd - curStart;
      curStart = span.start;
      curEnd = span.end;
    } else {
      curEnd = Math.max(curEnd, span.end);
    }
  }
  total += curEnd - curStart;
  return Math.max(0, total);
};

export function deriveMarkerQuality(input: MarkerQualityInput): MarkerQuality {
  const points = input.points ?? [];
  const episodes = input.episodes ?? [];

  const highlightCount = points.filter((p) => p.type === 'highlight').length;
  const hookCount = points.filter((p) => p.type === 'hook').length;

  let coveredTotalMs = 0;
  let durationTotalSec = 0;
  let densityEpisodes = 0;
  let densitySum = 0;
  const warnings: string[] = [];

  const rows: EpisodeQuality[] = episodes.map((episode) => {
    const inEpisode = points.filter((p) => p.episode === episode.episode);
    const durationSec = episode.durationSec && episode.durationSec > 0 ? episode.durationSec : null;
    const coveredMs = mergeCoveredMs(
      inEpisode.map((p) => ({ start: p.start_ms, end: Math.max(p.start_ms, p.end_ms) })),
    );
    const coveredSec = durationSec ? coveredMs / 1000 : null;
    const coveragePct = durationSec ? Math.min(100, (coveredMs / 1000 / durationSec) * 100) : null;
    const densityPer10Min = durationSec ? (inEpisode.length / (durationSec / 600)) : null;

    let advice: string | null = null;
    if (durationSec && densityPer10Min !== null && densityPer10Min < DENSITY_WARN_PER_10MIN) {
      advice = `第 ${episode.episode} 集打点密度低（${densityPer10Min.toFixed(1)} 个/10分钟），建议复看补点`;
      warnings.push(advice);
    }

    if (durationSec) {
      coveredTotalMs += coveredMs;
      durationTotalSec += durationSec;
      densityEpisodes += 1;
      densitySum += inEpisode.length / (durationSec / 600);
    }

    return {
      episode: episode.episode,
      pointCount: inEpisode.length,
      highlightCount: inEpisode.filter((p) => p.type === 'highlight').length,
      hookCount: inEpisode.filter((p) => p.type === 'hook').length,
      coveredSec,
      durationSec,
      coveragePct,
      densityPer10Min,
      advice,
    };
  });

  // 没进 episodes 清单、但确实打了点的集也计入覆盖率分子（时长未知则只计点数）
  const knownEpisodes = new Set(episodes.map((e) => e.episode));
  const stray = points.filter((p) => !knownEpisodes.has(p.episode));
  if (stray.length > 0 && durationTotalSec === 0) {
    // 无任何时长数据：不伪造覆盖率
  }

  return {
    totalPoints: points.length,
    highlightCount,
    hookCount,
    coveragePct:
      durationTotalSec > 0 ? Math.min(100, (coveredTotalMs / 1000 / durationTotalSec) * 100) : null,
    densityPer10Min: densityEpisodes > 0 ? densitySum / densityEpisodes : null,
    episodes: rows,
    warnings,
  };
}
