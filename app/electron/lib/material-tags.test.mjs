import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildMaterialTags, parseSubsTsv } = require('./material-tags.cjs');

const subsRows = [
  { episode: 1, a_abs: 0, b_abs: 42, text: '第一句' },
  { episode: 1, a_abs: 43, b_abs: 90, text: '第二句' },
  { episode: 3, a_abs: 0, b_abs: 60, text: '第三集' },
];

const points = [
  { point_id: 'hp_1', episode: 1, start_ms: 1000, end_ms: 2000, type: 'highlight', score: 0.9 },
  { point_id: 'hp_2', episode: 1, start_ms: 5000, end_ms: 6000, type: 'highlight', score: 0.8 },
  { point_id: 'hk_1', episode: 1, start_ms: 9000, end_ms: 10000, type: 'hook', score: 0.7 },
  { point_id: 'hk_2', episode: 3, start_ms: 11000, end_ms: 12000, type: 'hook', score: 0.6 },
];

describe('buildMaterialTags: 素材打标聚合', () => {
  it('按集号升序聚合高光/钩子计数并附精简点列表', () => {
    const out = buildMaterialTags(subsRows, points, {});
    assert.deepEqual(out.episodes.map((e) => e.episode), [1, 3]);
    assert.equal(out.episodes[0].highlightCount, 2);
    assert.equal(out.episodes[0].hookCount, 1);
    assert.equal(out.episodes[0].pointCount, 3);
    assert.equal(out.episodes[1].hookCount, 1);
    assert.equal(out.totalPoints, 4);
    assert.deepEqual(
      out.episodes[0].points.map((p) => p.point_id),
      ['hp_1', 'hp_2', 'hk_1'],
    );
    assert.equal(out.episodes[0].points[0].score, 0.9);
  });

  it('有 probe 才给时长；没有就 null，不估算不造假', () => {
    const without = buildMaterialTags(subsRows, points, {});
    assert.equal(without.episodes[0].durationSec, null);
    const withProbe = buildMaterialTags(subsRows, points, { 1: { durationSec: 117.5 } });
    assert.equal(withProbe.episodes[0].durationSec, 117.5);
    assert.equal(withProbe.episodes[1].durationSec, null);
  });

  it('probe 清单里的无台词分集并入全集:durationSec 取 probeMap、points 为空数组', () => {
    const out = buildMaterialTags(subsRows, points, { 1: { durationSec: 117.5 }, 2: { durationSec: 88 } });
    assert.deepEqual(out.episodes.map((e) => e.episode), [1, 2, 3]);
    const ep2 = out.episodes[1];
    assert.equal(ep2.durationSec, 88);
    assert.deepEqual(ep2.points, []);
    assert.equal(ep2.pointCount, 0);
    assert.equal(ep2.highlightCount, 0);
    assert.equal(ep2.hookCount, 0);
  });

  it('无台词分集上的打点位不再静默丢失', () => {
    const withEp2Point = [
      ...points,
      { point_id: 'hk_9', episode: 2, start_ms: 0, end_ms: 1000, type: 'hook', score: 0.5 },
    ];
    const out = buildMaterialTags(subsRows, withEp2Point, { 2: { durationSec: 88 } });
    const ep2 = out.episodes.find((e) => e.episode === 2);
    assert.deepEqual(ep2.points.map((p) => p.point_id), ['hk_9']);
    assert.equal(ep2.hookCount, 1);
    assert.equal(out.totalPoints, 5);
  });

  it('空台词表 / 空点集返回空结果且不抛', () => {
    const empty = buildMaterialTags([], [], {});
    assert.deepEqual(empty.episodes, []);
    assert.equal(empty.totalPoints, 0);
    assert.deepEqual(buildMaterialTags(subsRows, [], {}).episodes.map((e) => e.pointCount), [0, 0]);
  });

  it('parseSubsTsv 与产线同口径：有表头跳过、无表头不丢第一行', () => {
    const withHeader = 'n\ta\tb\ta_abs\tb_abs\ttext\n1\t0\t1\t0.0\t1.0\t第一句\n';
    const withoutHeader = '1\t0\t1\t0.0\t1.0\t第一句\n2\t1\t2\t2.0\t3.0\t第二句\n';
    assert.equal(parseSubsTsv(withHeader).length, 1);
    assert.equal(parseSubsTsv(withHeader)[0].text, '第一句');
    assert.equal(parseSubsTsv(withoutHeader).length, 2);
    assert.equal(parseSubsTsv(withoutHeader)[0].text, '第一句');
  });
});
