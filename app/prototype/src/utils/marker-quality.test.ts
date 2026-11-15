/**
 * 打点质量 selector 测试（W1.4 E4）。
 * 运行:npx tsx --test src/utils/marker-quality.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveMarkerQuality, DENSITY_WARN_PER_10MIN } from './marker-quality.ts';
import type { AiPoint } from '../desktop/bridge.ts';

const point = (
  episode: number,
  start_ms: number,
  end_ms: number,
  type: 'highlight' | 'hook' = 'highlight',
): Pick<AiPoint, 'episode' | 'start_ms' | 'end_ms' | 'type'> => ({ episode, start_ms, end_ms, type });

test('覆盖率=去重叠点秒数/总秒数;重叠点合并不重复计', () => {
  const q = deriveMarkerQuality({
    // 0-60s 与 30-90s 重叠 → 合并 90s;总时长 180s → 50%
    points: [point(1, 0, 60_000), point(1, 30_000, 90_000)],
    episodes: [{ episode: 1, durationSec: 180 }],
  });
  assert.equal(q.episodes[0].coveredSec, 90);
  assert.equal(Math.round(q.coveragePct ?? -1), 50);
});

test('密度=每集点数/10分钟;阈值以下出预警文案', () => {
  // 20 分钟 3 个点 = 1.5/10min < 2 → 预警
  const q = deriveMarkerQuality({
    points: [point(3, 0, 10_000), point(3, 20_000, 30_000), point(3, 40_000, 50_000)],
    episodes: [{ episode: 3, durationSec: 1200 }],
  });
  assert.equal(q.episodes[0].densityPer10Min, 1.5);
  assert.equal(q.warnings.length, 1);
  assert.match(q.warnings[0], /第 3 集.*密度低.*复看/);
});

test('高密度集不预警;无时长数据的集不参与也不误报', () => {
  const q = deriveMarkerQuality({
    points: [point(1, 0, 60_000), point(1, 120_000, 180_000), point(2, 0, 30_000)],
    episodes: [
      { episode: 1, durationSec: 600 }, // 10 分钟 2 点 = 2.0，不预警
      { episode: 2, durationSec: null }, // 无 probe 数据
    ],
  });
  assert.equal(q.episodes[0].advice, null);
  assert.equal(q.episodes[1].coveragePct, null);
  assert.equal(q.episodes[1].densityPer10Min, null);
  assert.equal(q.warnings.length, 0);
  // 全剧覆盖率只计有时长的集：ep1 覆盖 (60+60)s / 600s = 20%，ep2 无时长不计
  assert.equal(Math.round(q.coveragePct ?? -1), 20);
});

test('全剧聚合:覆盖率跨集累加,密度取各集均值', () => {
  const q = deriveMarkerQuality({
    points: [
      point(1, 0, 60_000),
      point(2, 0, 120_000),
      point(2, 180_000, 240_000),
    ],
    episodes: [
      { episode: 1, durationSec: 600 },
      { episode: 2, durationSec: 1200 },
    ],
  });
  // 覆盖 ep1 60s + ep2 (120+60)s = 240s / 1800s = 13.3%
  assert.equal(Math.round(q.coveragePct ?? -1), 13);
  // 密度 (1/10min + 2/20min)/2 = (1 + 1)/2 = 1.0
  assert.equal(q.densityPer10Min, 1);
  assert.equal(q.totalPoints, 3);
  assert.equal(q.highlightCount, 3);
  assert.equal(q.hookCount, 0);
});

test('空数据:全 null 不抛错;阈值常量可复核', () => {
  const q = deriveMarkerQuality({ points: [], episodes: [] });
  assert.equal(q.totalPoints, 0);
  assert.equal(q.coveragePct, null);
  assert.equal(q.densityPer10Min, null);
  assert.deepEqual(q.warnings, []);
  assert.equal(DENSITY_WARN_PER_10MIN, 2);

  const noDuration = deriveMarkerQuality({
    points: [point(1, 0, 60_000, 'hook')],
    episodes: [{ episode: 1, durationSec: null }],
  });
  assert.equal(noDuration.coveragePct, null);
  assert.equal(noDuration.hookCount, 1);
});
