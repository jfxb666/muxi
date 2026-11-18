import type { PreviewSegment } from '../desktop/bridge';

/** 预览窗口:整组、开头 5 秒、结尾 5 秒(PRD:头尾 5 秒按整组时间轴计算) */
export type PlaybackWindow = 'full' | 'head5' | 'tail5';

export const PLAYBACK_WINDOWS: readonly { id: PlaybackWindow; label: string }[] = [
  { id: 'full', label: '完整组合' },
  { id: 'head5', label: '开场 5 秒' },
  { id: 'tail5', label: '结尾 5 秒' },
];

/** 播放区间:fromSec/toSec 是集内秒,spanStartSec/spanEndSec 是整组时间轴上的秒 */
export interface PlaybackSpan {
  episode: number;
  path: string;
  fromSec: number;
  toSec: number;
  spanStartSec: number;
  spanEndSec: number;
}

export type PlaybackPlan =
  | { ok: true; window: PlaybackWindow; totalSec: number; spans: PlaybackSpan[] }
  | { ok: false; window: PlaybackWindow; reason: string };

const WINDOW_SEC = 5;

function validSegment(segment: PreviewSegment): boolean {
  return Boolean(segment)
    && typeof segment.path === 'string'
    && segment.path.length > 0
    && Number.isFinite(segment.atSec)
    && segment.atSec >= 0
    && Number.isFinite(segment.durationSec)
    && segment.durationSec > 0;
}

/**
 * 把 previewResolve 的片段拼成整组时间轴,再按窗口裁出要播放的区间。
 * 只丢弃非法条目、不改入参;全部不可播时给真实原因,不返回空画面。
 */
export function resolvePlaybackSegments(input: {
  segments: PreviewSegment[];
  window: PlaybackWindow;
}): PlaybackPlan {
  const window = input?.window === 'head5' || input?.window === 'tail5' ? input.window : 'full';
  const segments = Array.isArray(input?.segments) ? input.segments.filter(validSegment) : [];
  if (segments.length === 0) return { ok: false, window, reason: '这条组合没有可播放的原片片段' };

  // 整组时间轴:每段在组内的起止秒
  const placed = segments.map((segment) => ({ segment, startSec: 0, endSec: 0 }));
  let cursor = 0;
  for (const item of placed) {
    item.startSec = cursor;
    cursor += item.segment.durationSec;
    item.endSec = cursor;
  }
  const groupLength = cursor;

  const fromSec = window === 'head5' ? 0 : window === 'tail5' ? Math.max(0, groupLength - WINDOW_SEC) : 0;
  const toSec = window === 'head5' || window === 'tail5' ? Math.min(groupLength, fromSec + WINDOW_SEC) : groupLength;

  const spans: PlaybackSpan[] = [];
  for (const item of placed) {
    const overlapStart = Math.max(fromSec, item.startSec);
    const overlapEnd = Math.min(toSec, item.endSec);
    if (overlapEnd - overlapStart <= 0) continue;
    spans.push({
      episode: item.segment.episode,
      path: item.segment.path,
      fromSec: item.segment.atSec + (overlapStart - item.startSec),
      toSec: item.segment.atSec + (overlapEnd - item.startSec),
      spanStartSec: overlapStart - fromSec,
      spanEndSec: overlapEnd - fromSec,
    });
  }

  return { ok: true, window, totalSec: Math.max(0, toSec - fromSec), spans };
}