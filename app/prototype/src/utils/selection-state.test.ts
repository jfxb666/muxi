import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiPoint } from '../desktop/bridge.ts';
import { summarizeAccepted, type CandidateDecision } from './selection-state.ts';

function point(index: number, overrides: Partial<AiPoint> = {}): AiPoint {
  return {
    point_id: `point-${index}`,
    episode: 1,
    sub_index: index,
    start_ms: index * 20_000,
    end_ms: index * 20_000 + 10_000,
    type: 'highlight',
    score: 80,
    description: `候选 ${index}`,
    tag: 'highlight',
    ...overrides,
  };
}

function acceptedDecisions(points: readonly AiPoint[]): Record<string, CandidateDecision> {
  return Object.fromEntries(points.map((item) => [item.point_id, 'accepted']));
}

const boundaries = [
  { count: 0, durationSec: 0, averageScore: null, status: 'need-more', remaining: 8 },
  { count: 7, durationSec: 70, averageScore: 80, status: 'need-more', remaining: 1 },
  { count: 8, durationSec: 80, averageScore: 80, status: 'ready', remaining: 0 },
  { count: 20, durationSec: 200, averageScore: 80, status: 'ready', remaining: 0 },
  { count: 21, durationSec: 210, averageScore: 80, status: 'over-limit', remaining: 0 },
] as const;

for (const expected of boundaries) {
  test(`summarizeAccepted handles ${expected.count} accepted points`, () => {
    const points = Array.from({ length: expected.count }, (_, index) => point(index));
    assert.deepEqual(summarizeAccepted(points, acceptedDecisions(points)), expected);
  });
}

test('summarizeAccepted uses only accepted points for duration and score', () => {
  const points = [
    point(0, { start_ms: 1_000, end_ms: 3_500, score: 90 }),
    point(1, { start_ms: 5_000, end_ms: 9_000, score: 70 }),
    point(2, { start_ms: 10_000, end_ms: 20_000, score: 10 }),
    point(3, { start_ms: 20_000, end_ms: 30_000, score: 20 }),
  ];
  const decisions: Record<string, CandidateDecision> = {
    'point-0': 'accepted',
    'point-1': 'accepted',
    'point-2': 'pending',
    'point-3': 'rejected',
    'missing-point': 'accepted',
  };

  assert.deepEqual(summarizeAccepted(points, decisions), {
    count: 2,
    durationSec: 6.5,
    averageScore: 80,
    status: 'need-more',
    remaining: 6,
  });
});
