import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiPoint } from '../desktop/bridge';
import type { CandidateDecision } from './selection-state';
import {
  acceptedPointIds,
  candidateCounts,
  filterCandidates,
  isVisualOnly,
  needsReview,
  scorePercent,
} from './selection-candidates';

function point(id: string, patch: Partial<AiPoint> = {}): AiPoint {
  return {
    point_id: id, episode: 1, sub_index: 0, start_ms: 1000, end_ms: 5000,
    type: 'highlight', score: 0.8, description: '身份反转', tag: '反转',
    assigned_narration: '他竟是董事长', ...patch,
  };
}

const points = [
  point('a', { confidence: 0.42 }),
  point('b', { episode: 2, confidence: 0.6, description: '第二集悬念', assigned_narration: '另一句旁白' }),
  point('c', { assigned_narration: '', narration_candidates: [], description: '' }),
  point('d', { confidence: 0.99 }),
];
const decisions: Record<string, CandidateDecision> = { a: 'accepted', b: 'rejected', d: 'accepted' };

test('candidate filters cover all, pending, accepted, review, and visual-only', () => {
  assert.deepEqual(filterCandidates(points, decisions, 'all', '').map((p) => p.point_id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(filterCandidates(points, decisions, 'pending', '').map((p) => p.point_id), ['c']);
  assert.deepEqual(filterCandidates(points, decisions, 'accepted', '').map((p) => p.point_id), ['a', 'd']);
  assert.deepEqual(filterCandidates(points, decisions, 'review', '').map((p) => p.point_id), ['a']);
  assert.deepEqual(filterCandidates(points, decisions, 'visual', '').map((p) => p.point_id), ['c']);
});

test('only a real confidence below 0.6 needs review; missing or boundary values do not', () => {
  assert.equal(needsReview(point('low', { confidence: 0.599 })), true);
  assert.equal(needsReview(point('boundary', { confidence: 0.6 })), false);
  assert.equal(needsReview(point('missing', { confidence: undefined })), false);
  assert.equal(needsReview(point('legacy-score', { score: 0.1 })), false);
  assert.equal(needsReview(point('nan', { confidence: Number.NaN })), false);
});

test('visual-only means a highlight without any real narration, not a low score or hook', () => {
  assert.equal(isVisualOnly(point('visual', { assigned_narration: '', narration_candidates: [] })), true);
  assert.equal(isVisualOnly(point('spoken', { assigned_narration: '有旁白' })), false);
  assert.equal(isVisualOnly(point('hook', { type: 'hook', assigned_narration: '' })), false);
});

test('search matches narration, description, candidates and episode labels case-insensitively', () => {
  assert.deepEqual(filterCandidates(points, decisions, 'all', '董事长').map((p) => p.point_id), ['a', 'd']);
  assert.deepEqual(filterCandidates(points, decisions, 'all', '第2集').map((p) => p.point_id), ['b']);
  assert.deepEqual(filterCandidates(points, decisions, 'all', 'E2').map((p) => p.point_id), ['b']);
  assert.deepEqual(filterCandidates(points, decisions, 'all', '  ').length, 4);
  assert.deepEqual(filterCandidates(points, decisions, 'all', '没有这句'), []);
});

test('counts and accepted IDs preserve source order and never treat rejected as accepted', () => {
  assert.deepEqual(candidateCounts(points, decisions), { accepted: 2, pending: 1, rejected: 1, review: 1 });
  assert.deepEqual(acceptedPointIds(points, decisions), ['a', 'd']);
  assert.deepEqual(acceptedPointIds(points, {}), []);
});

test('score display supports current 0..1 and legacy 0..100 values without fabricating precision', () => {
  assert.equal(scorePercent(point('current', { score: 0.876 })), '87.6');
  assert.equal(scorePercent(point('legacy', { score: 88 })), '88.0');
  assert.equal(scorePercent(point('invalid', { score: Number.NaN })), '—');
});
