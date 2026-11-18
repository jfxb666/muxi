import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiPoint } from '../desktop/bridge.ts';
import {
  createSelectionStore,
  cycleDecision,
  initialSelectionProject,
  parseSelectionPersisted,
  serializeSelectionPersisted,
  summarizeAccepted,
  toggleDecision,
  type CandidateDecision,
  parseRecentProject,
} from './selection-state.ts';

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

test('candidate decisions cycle and clicking the active decision returns to pending', () => {
  assert.equal(cycleDecision(undefined), 'accepted');
  assert.equal(cycleDecision('accepted'), 'pending');
  assert.equal(cycleDecision('pending'), 'rejected');
  assert.equal(cycleDecision('rejected'), 'accepted');
  assert.equal(toggleDecision(undefined, 'accepted'), 'accepted');
  assert.equal(toggleDecision('accepted', 'accepted'), 'pending');
  assert.equal(toggleDecision('pending', 'rejected'), 'rejected');
  assert.equal(toggleDecision('rejected', 'rejected'), 'pending');
});

test('persisted state rejects corrupt JSON, wrong versions, and invalid decisions', () => {
  assert.deepEqual(parseSelectionPersisted('{broken'), { version: 1, decisionsByProject: {} });
  assert.deepEqual(parseSelectionPersisted({ version: 2, decisionsByProject: { a: { p: 'accepted' } } }), {
    version: 1,
    decisionsByProject: {},
  });
  assert.deepEqual(parseSelectionPersisted({
    version: 1,
    decisionsByProject: {
      a: { p: 'accepted', q: 'rejected', bad: 'yes' },
      bad: null,
    },
  }), { version: 1, decisionsByProject: { a: { p: 'accepted', q: 'rejected' } } });
  assert.deepEqual(serializeSelectionPersisted({ a: { p: 'accepted' } }), {
    version: 1,
    decisionsByProject: { a: { p: 'accepted' } },
  });
});

test('loadProject resets transient output while retaining only that project decisions', () => {
  const store = createSelectionStore();
  store.getState().loadProject({ projectId: 'a', title: 'A', materialDir: '/a', workDir: '/work/a' });
  store.getState().setPoints([point(0)]);
  store.getState().setDecision('point-0', 'accepted');
  store.getState().updateProject({
    estimate: { total: 0, available: 0, headQuota: 0, tailQuota: 0, warnings: [], combos: [] },
    selection: [1],
    order: [1],
    runResult: { ok: true },
    analyzing: true,
    generating: true,
  });

  store.getState().loadProject({ projectId: 'b', title: 'B', materialDir: '/b', workDir: '/work/b' });
  assert.deepEqual(store.getState().decisions, {});
  assert.equal(store.getState().estimate, null);
  assert.deepEqual(store.getState().selection, []);
  assert.deepEqual(store.getState().order, []);
  assert.equal(store.getState().runResult, null);
  assert.equal(store.getState().analyzing, false);
  assert.equal(store.getState().generating, false);

  store.getState().loadProject({ projectId: 'a', title: 'A', materialDir: '/a', workDir: '/work/a' });
  assert.deepEqual(store.getState().decisions, { 'point-0': 'accepted' });
  store.getState().setPoints([point(1)]);
  assert.deepEqual(store.getState().decisions, {});
  assert.deepEqual(store.getState().decisionsByProject.a, {});
});

test('initialSelectionProject contains no cross-project media or runtime state', () => {
  const initial = initialSelectionProject('fresh');
  assert.equal(initial.projectId, 'fresh');
  assert.deepEqual(initial.points, []);
  assert.equal(initial.tags, null);
  assert.equal(initial.estimate, null);
  assert.deepEqual(initial.decisions, {});
  assert.equal(initial.analyzing, false);
  assert.equal(initial.generating, false);
});

// ---- v3.1 Task7 续:独立页面跳转后冷启动只能重放,不能重启已完成的扫描 ----

test('冷启动回填不重新扫描:只有显式新建工程才带 analyzing', () => {
  const cold = initialSelectionProject('p1');
  assert.equal(cold.analyzing, false, '冷启动回填默认不扫描');
  assert.equal(cold.analysisMode, null);
  const created = { ...initialSelectionProject('p1'), analyzing: true, analysisMode: 'quick' as const };
  assert.equal(created.analyzing, true, '新建工程显式要求扫描');
  assert.equal(created.analysisMode, 'quick');
});

// ---- v3.1 Task7 续:最近工程记忆(独立页跳转后 store 内存态丢失) ----

test('最近工程只记真实工程标识,脏数据一律丢弃', () => {
  assert.deepEqual(parseRecentProject(null), null, '没有记录就是 null,不猜');
  assert.deepEqual(parseRecentProject({ projectId: 'p1', title: '剧一', mode: 'deep' }), { projectId: 'p1' });
  assert.deepEqual(parseRecentProject({ projectId: 'p1', title: '剧一', mode: 'quick' }), { projectId: 'p1' });
  assert.deepEqual(parseRecentProject({ projectId: '  ' }), null, '空 id 不能当工程');
  assert.deepEqual(parseRecentProject({ projectId: 42 }), null);
  assert.deepEqual(parseRecentProject('p1'), null, '字符串不是合法记录');
});
