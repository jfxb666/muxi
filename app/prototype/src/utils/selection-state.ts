import type { AiPoint } from '../desktop/bridge';

export type CandidateDecision = 'accepted' | 'pending' | 'rejected';
export type AcceptanceStatus = 'need-more' | 'ready' | 'over-limit';

export interface AcceptedSummary {
  count: number;
  durationSec: number;
  averageScore: number | null;
  status: AcceptanceStatus;
  remaining: number;
}

export function summarizeAccepted(
  points: readonly AiPoint[],
  decisions: Readonly<Record<string, CandidateDecision | undefined>>,
): AcceptedSummary {
  const accepted = points.filter((point) => decisions[point.point_id] === 'accepted');
  const count = accepted.length;
  const durationSec = accepted.reduce(
    (total, point) => total + (point.end_ms - point.start_ms) / 1000,
    0,
  );
  const averageScore = count === 0
    ? null
    : accepted.reduce((total, point) => total + point.score, 0) / count;
  const status: AcceptanceStatus = count < 8 ? 'need-more' : count > 20 ? 'over-limit' : 'ready';

  return {
    count,
    durationSec,
    averageScore,
    status,
    remaining: Math.max(0, 8 - count),
  };
}
