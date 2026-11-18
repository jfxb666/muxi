import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReview,
  hookRanking,
  type PerfInputRow,
  type ReviewManifest,
} from './selection-review.ts';

const manifest: ReviewManifest = {
  projectId: 'p1',
  draftName: '剧一-v3',
  draftPath: 'D:/drafts/剧一-v3',
  pointIds: ['hp_1', 'hp_2'],
  exportedAt: '2026-11-19T02:00:00.000Z',
  mode: 'both',
  combos: 2,
  hookTypes: ['hook'],
  comboIds: [1, 2],
};

/** 缺省 spend/ctr 用 10/1 与显式传 0 区分开,测试才看得出"0 不是缺数据" */
const rows = (items: Array<Partial<PerfInputRow> & { name: string }>): PerfInputRow[] =>
  items.map((item) => ({
    name: item.name,
    spend: item.spend ?? 10,
    ctr: item.ctr ?? 1,
    conversions: item.conversions ?? 1,
  }));

test('没有投放数据:指标一律 null(界面显示 —),不显示 0', () => {
  const review = buildReview({
    manifest,
    perf: { ok: true, rows: [] },
    usage: null,
  });
  assert.equal(review.kpis.deliveredCombos, 2);
  assert.equal(review.kpis.spend, null);
  assert.equal(review.kpis.ctr, null);
  assert.equal(review.kpis.conversions, null);
  assert.equal(review.kpis.aiCost, null);
  assert.equal(review.coverage.perfRows, 0);
  assert.equal(review.coverage.matchedRows, 0);
  assert.deepEqual(review.matched, []);
  assert.match(review.emptyReason ?? '', /没有.*投放/);
});

test('只有 manifest 里 draftName 精确相等的投放行才算进 KPI,包含/相似一律不算', () => {
  const review = buildReview({
    manifest,
    perf: {
      ok: true,
      rows: rows([
        { name: '剧一-v3', spend: 100, ctr: 2, conversions: 5 },
        { name: '剧一-v3-副本', spend: 999, ctr: 99, conversions: 99 },
        { name: '剧一', spend: 888, ctr: 88, conversions: 88 },
        { name: '剧一-v30', spend: 777, ctr: 77, conversions: 77 },
      ]),
    },
    usage: { ok: true, hasData: true, project: { cost: 1.5 }, total: { cost: 3 } } as never,
  });
  assert.equal(review.kpis.spend, 100);
  assert.equal(review.kpis.ctr, 2);
  assert.equal(review.kpis.conversions, 5);
  assert.equal(review.kpis.aiCost, 1.5);
  assert.equal(review.coverage.perfRows, 4);
  assert.equal(review.coverage.matchedRows, 1);
  assert.equal(review.coverage.unmatchedRows, 3);
  // 未关联行如实列出,界面要说清"这些不算进 KPI"
  assert.deepEqual(
    review.unmatched.map((row) => row.name),
    ['剧一-v3-副本', '剧一', '剧一-v30'],
  );
});

test('同名多行不同数值:按平台合计口径累加,不判歧义', () => {
  const review = buildReview({
    manifest,
    perf: {
      ok: true,
      rows: rows([
        { name: '剧一-v3', spend: 50, ctr: 1, conversions: 1 },
        { name: '剧一-v3', spend: 70, ctr: 3, conversions: 3 },
      ]),
    },
    usage: null,
  });
  assert.equal(review.kpis.spend, 120);
  assert.equal(review.determinate, true);
  assert.equal(review.coverage.matchedRows, 2);
  assert.equal(review.coverage.unmatchedRows, 0);
});

test('历史无 manifest:所有行都算未关联,理由说明缺少交付记录', () => {
  const review = buildReview({
    manifest: null,
    perf: { ok: true, rows: rows([{ name: '剧一', spend: 30 }]) },
    usage: null,
  });
  assert.equal(review.kpis.spend, null);
  assert.equal(review.determinate, false);
  assert.match(review.unlinkedReason ?? '', /没有交付记录/);
  assert.equal(review.unmatched.length, 1);
});

test('投放 API 失败:保留可用部分并标注缺失,不把失败读成 0', () => {
  const review = buildReview({
    manifest,
    perf: { ok: false, reason: '报表文件损坏', rows: [] },
    usage: { ok: false, hasData: false } as never,
  });
  assert.equal(review.perfFailed, true);
  assert.equal(review.perfReason, '报表文件损坏');
  assert.equal(review.usageFailed, true);
  assert.equal(review.kpis.spend, null);
  assert.equal(review.kpis.aiCost, null);
});

test('钩子投放排行只按精确匹配行分组,消耗加权口径写明', () => {
  // 各家平台导出的是日行:同一草稿名多行是常态,合计才是这次交付的投放结果
  const exact = rows([
    { name: '剧一-v3', spend: 60, ctr: 2, conversions: 4 },
    { name: '剧一-v3', spend: 40, ctr: 4, conversions: 6 },
    { name: '别剧-v3', spend: 500, ctr: 9, conversions: 9 },
  ]);
  const review = buildReview({
    manifest,
    perf: { ok: true, rows: exact },
    usage: null,
  });
  assert.equal(review.kpis.spend, 100);
  // CTR 消耗加权,不是简单平均: (60×2+40×4)/100
  assert.ok(Math.abs((review.kpis.ctr ?? -1) - 2.8) < 1e-9, `ctr=${review.kpis.ctr}`);
  assert.equal(review.kpis.ctrFormula, '消耗加权:(Σ 消耗×CTR) ÷ Σ 消耗');
  assert.equal(review.coverage.matchedRows, 2);
  assert.equal(review.determinate, true);

  const ranking = hookRanking(review, [
    { pointId: 'hp_1', hookType: 'hook', score: 0.9 },
    { pointId: 'hp_2', hookType: 'reversal', score: 0.5 },
  ]);
  assert.equal(ranking.length, 2);
  // 排行只用真实钩子类型与真实投放,不拿 score 当投放表现
  assert.deepEqual(
    ranking.map((item) => item.hookType),
    ['hook', 'reversal'],
  );
  for (const item of ranking) {
    assert.equal(item.spend, null);
  }
});

test('同名且三项数值完全相同:视为重复导出,只算一次,不重复计消耗', () => {
  const review = buildReview({
    manifest,
    perf: {
      ok: true,
      platform: '巨量引擎',
      importedAt: '2026-11-18T10:00:00.000Z',
      rows: [
        { name: '剧一-v3', spend: 50, ctr: 1, conversions: 1 },
        { name: '剧一-v3', spend: 50, ctr: 1, conversions: 1 },
      ],
    },
    usage: null,
  });
  // 两行完全相同是同一份导出被放了两次,不是两条投放
  assert.equal(review.kpis.spend, 50);
  assert.equal(review.determinate, true);
  assert.equal(review.coverage.matchedRows, 1);
  // 重复的那份仍然存在报表里,界面要如实显示它没算进 KPI
  assert.equal(review.coverage.unmatchedRows, 1);
  assert.equal(review.unmatched.length, 1);
});

test('消耗为 0 的匹配行:CTR 不能凭空加权,显示 — 而不是 0', () => {
  const review = buildReview({
    manifest,
    perf: {
      ok: true,
      rows: rows([
        { name: '剧一-v3', spend: 0, ctr: 5, conversions: 2 },
        { name: '剧一-v3', spend: 0, ctr: 3, conversions: 1 },
      ]),
    },
    usage: null,
  });
  assert.equal(review.kpis.spend, 0);
  assert.equal(review.kpis.ctr, null);
  assert.equal(review.kpis.conversions, 3);
});