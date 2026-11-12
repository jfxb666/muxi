import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  analyzeHintText,
  demoMaterialDir,
  demoTagsFor,
  DEMO_DATASETS,
  gridRowsFromTags,
} from './oneclick-material';
import type { MaterialTagEpisode, MaterialTagsResult } from '../desktop/bridge';
import { useOneclickStore } from '../stores/oneclick.store';

const ep = (overrides: Partial<MaterialTagEpisode> & { episode: number }): MaterialTagEpisode => ({
  durationSec: 1250,
  highlightCount: 2,
  hookCount: 1,
  pointCount: 3,
  points: [],
  ...overrides,
});

const tagsOf = (episodes: MaterialTagEpisode[]): MaterialTagsResult => ({
  ok: true,
  episodes,
  totalPoints: episodes.reduce((sum, e) => sum + e.pointCount, 0),
});

test('gridRowsFromTags:失败结果返回空数组', () => {
  assert.deepEqual(gridRowsFromTags({ ok: false, episodes: [], totalPoints: 0 }), []);
});

test('gridRowsFromTags:按集号升序,时长 mm:ss,高光/钩子数照抄', () => {
  const rows = gridRowsFromTags(
    tagsOf([ep({ episode: 2, durationSec: 1250 }), ep({ episode: 1, durationSec: 65 })]),
  );
  assert.deepEqual(
    rows.map((r) => [r.episode, r.durationText]),
    [
      [1, '01:05'],
      [2, '20:50'],
    ],
  );
  assert.equal(rows[0].highlightCount, 2);
  assert.equal(rows[0].hookCount, 1);
  assert.equal(rows[0].pointCount, 3);
});

test('gridRowsFromTags:durationSec null → 「—」,不估算', () => {
  const rows = gridRowsFromTags(tagsOf([ep({ episode: 1, durationSec: null })]));
  assert.equal(rows[0].durationText, '—');
});

test('DEMO_DATASETS:三套演示集,剧名与已分析集数固定(渲染态演示)', () => {
  assert.equal(DEMO_DATASETS.length, 3);
  assert.deepEqual(
    DEMO_DATASETS.map((d) => [d.name, d.totalEpisodes, d.analyzedEpisodes]),
    [
      ['当你抬头时 · 第一季', 12, 6],
      ['蓝芯机甲:觉醒时刻', 12, 12],
      ['热干面里的良心', 12, 0],
    ],
  );
});

test('DEMO_DATASETS:三套切换渲染态各不相同(已分析集数与打点总量)', () => {
  const rendered = DEMO_DATASETS.map((d) => {
    const tags = demoTagsFor(d);
    assert.equal(tags.ok, true);
    assert.equal(tags.episodes.length, d.totalEpisodes);
    const analyzed = tags.episodes.filter((e) => e.pointCount > 0).length;
    assert.equal(analyzed, d.analyzedEpisodes, d.name);
    return { points: tags.totalPoints, pending: analyzed < d.totalEpisodes };
  });
  assert.ok(rendered[0].points > 0);
  assert.ok(rendered[1].points > rendered[0].points);
  assert.equal(rendered[2].points, 0);
});

test('demoTagsFor:未分析集无时长无打点(网格渲染「—」与「待分析」)', () => {
  const tags = demoTagsFor(DEMO_DATASETS[0]);
  const pending = tags.episodes.filter((e) => e.pointCount === 0);
  assert.equal(pending.length, 6);
  assert.ok(pending.every((e) => e.durationSec === null));
  const analyzed = tags.episodes.filter((e) => e.pointCount > 0);
  assert.ok(analyzed.every((e) => e.durationSec !== null));
});

test('demoMaterialDir:示例项目根 → 素材目录,容忍结尾分隔符', () => {
  assert.equal(demoMaterialDir('C:\\MUXI\\tools\\sample-project'), 'C:\\MUXI\\tools\\sample-project/素材');
  assert.equal(demoMaterialDir('C:\\MUXI\\tools\\sample-project\\'), 'C:\\MUXI\\tools\\sample-project/素材');
  assert.equal(demoMaterialDir(''), '');
});

test('analyzeHintText:未配 Key → 「未使用 LLM,已用本地规则」', () => {
  assert.equal(
    analyzeHintText({
      ok: true,
      used: false,
      reason: '已在设置中关闭 AI 语义分析,使用现有标记点。',
      points: [],
      cacheHit: false,
      warnings: [],
    }),
    '未使用 LLM,已用本地规则',
  );
});

test('analyzeHintText:全量命中缓存 → 「本次 0 次模型调用」', () => {
  assert.equal(
    analyzeHintText({
      ok: true,
      used: true,
      reason: '分析完成',
      points: [],
      cacheHit: true,
      warnings: [],
      batchesTotal: 3,
      batchesCached: 3,
      batchesCalled: 0,
    }),
    '本次 0 次模型调用',
  );
});

test('analyzeHintText:增量复用 → 「复用 N 批,新分析 M 批」', () => {
  assert.equal(
    analyzeHintText({
      ok: true,
      used: true,
      reason: '分析完成',
      points: [],
      cacheHit: false,
      warnings: [],
      batchesTotal: 5,
      batchesCached: 2,
      batchesCalled: 3,
    }),
    '复用 2 批,新分析 3 批',
  );
});

test('analyzeHintText:无批次统计 / 失败 / null → 无提示走 reason 行', () => {
  assert.equal(
    analyzeHintText({ ok: true, used: true, reason: '分析完成', points: [], cacheHit: false, warnings: [] }),
    null,
  );
  assert.equal(
    analyzeHintText({ ok: false, used: false, reason: 'x', points: [], cacheHit: false, warnings: [] }),
    null,
  );
  assert.equal(analyzeHintText(null), null);
});

test('store P0-1:resetProjectState 清空新增字段并回到初始态', () => {
  const s = useOneclickStore.getState();
  s.setStage(2);
  s.setTags(tagsOf([ep({ episode: 1 })]));
  s.setAnalyzing(true);
  s.setAnalyzeResult({
    ok: true,
    used: true,
    reason: '分析完成',
    points: [],
    cacheHit: true,
    warnings: [],
    batchesTotal: 1,
    batchesCached: 1,
    batchesCalled: 0,
  });
  useOneclickStore.getState().resetProjectState();
  const next = useOneclickStore.getState();
  assert.equal(next.stage, 1);
  assert.equal(next.projectName, '');
  assert.equal(next.materialDir, '');
  assert.equal(next.tags, null);
  assert.equal(next.demoId, '');
  assert.equal(next.analyzing, false);
  assert.equal(next.analyzeResult, null);
});

test('store P0-1:loadProject 载入新剧时清空演示集与分析残留', () => {
  useOneclickStore.getState().applyDemo(DEMO_DATASETS[1], 'D:/demo');
  assert.equal(useOneclickStore.getState().demoId, DEMO_DATASETS[1].id);
  useOneclickStore.getState().loadProject('D:/原素材/新剧', '新剧');
  const next = useOneclickStore.getState();
  assert.equal(next.materialDir, 'D:/原素材/新剧');
  assert.equal(next.projectName, '新剧');
  assert.equal(next.demoId, '');
  assert.equal(next.tags, null);
  assert.equal(next.analyzing, false);
  assert.equal(next.analyzeResult, null);
});

test('store applyDemo:演示集切换填充剧名 / 真实示例路径 / 渲染态网格', () => {
  useOneclickStore.getState().loadProject('D:/old', '旧剧');
  useOneclickStore.getState().applyDemo(DEMO_DATASETS[0], 'C:/sample/素材');
  const next = useOneclickStore.getState();
  assert.equal(next.projectName, DEMO_DATASETS[0].name);
  assert.equal(next.materialDir, 'C:/sample/素材');
  assert.equal(next.demoId, DEMO_DATASETS[0].id);
  assert.equal(next.tags?.ok, true);
  assert.equal(next.tags?.episodes.length, 12);
  assert.equal(next.tags?.episodes.filter((e) => e.pointCount > 0).length, 6);
});
