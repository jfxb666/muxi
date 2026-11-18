import type { AiPoint } from '../desktop/bridge';
import type { CandidateDecision } from './selection-state';

export type CandidateFilter = 'all' | 'pending' | 'accepted' | 'review' | 'visual';

export function needsReview(point: AiPoint): boolean {
  return typeof point.confidence === 'number'
    && Number.isFinite(point.confidence)
    && point.confidence < 0.6;
}

export function isVisualOnly(point: AiPoint): boolean {
  const candidates = point.narration_candidates ?? [];
  return point.type === 'highlight'
    && !point.assigned_narration?.trim()
    && !candidates.some((text) => text.trim());
}

export function filterCandidates(
  points: AiPoint[],
  decisions: Record<string, CandidateDecision>,
  filter: CandidateFilter,
  query: string,
): AiPoint[] {
  const keyword = query.trim().toLocaleLowerCase();
  return points.filter((point) => {
    const decision = decisions[point.point_id] ?? 'pending';
    if (filter === 'pending' && decision !== 'pending') return false;
    if (filter === 'accepted' && decision !== 'accepted') return false;
    if (filter === 'review' && !needsReview(point)) return false;
    if (filter === 'visual' && !isVisualOnly(point)) return false;
    if (!keyword) return true;
    const searchable = [
      point.description, point.content, point.assigned_narration, point.tag,
      ...(point.narration_candidates ?? []),
      String(point.episode), `第${point.episode}集`, `e${point.episode}`,
    ].filter(Boolean).join('\n').toLocaleLowerCase();
    return searchable.includes(keyword);
  });
}

export function candidateCounts(
  points: AiPoint[],
  decisions: Record<string, CandidateDecision>,
): { accepted: number; pending: number; rejected: number; review: number } {
  return points.reduce((counts, point) => {
    const decision = decisions[point.point_id] ?? 'pending';
    counts[decision] += 1;
    if (needsReview(point)) counts.review += 1;
    return counts;
  }, { accepted: 0, pending: 0, rejected: 0, review: 0 });
}

export function acceptedPointIds(
  points: AiPoint[],
  decisions: Record<string, CandidateDecision>,
): string[] {
  return points.filter((point) => decisions[point.point_id] === 'accepted').map((point) => point.point_id);
}

export function scorePercent(point: AiPoint): string {
  if (!Number.isFinite(point.score)) return '—';
  const value = point.score >= 0 && point.score <= 1 ? point.score * 100 : point.score;
  return value.toFixed(1);
}
