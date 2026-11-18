import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  runEstimate,
  debouncedEstimate,
  filterOverrides,
  maxModeDisablesCount,
  estimateSummary,
  preRunConfigPatch,
  estimateBadgeTotal,
  createEstimateGate,
} from './selection-estimate';
import type { ComboEstimateResult } from '../desktop/bridge';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('debouncedEstimate: 重复触发只执行最后一次参数', async () => {
  const calls: number[] = [];
  const d = debouncedEstimate((n: number) => {
    calls.push(n);
  }, 30);
  d.run(1);
  d.run(2);
  d.run(3);
  await sleep(90);
  assert.equal(calls.length, 1);
  assert.equal(calls[0], 3);
});

test('debouncedEstimate: cancel 取消未触发的调用', async () => {
  const calls: number[] = [];
  const d = debouncedEstimate((n: number) => {
    calls.push(n);
  }, 30);
  d.run(1);
  d.cancel();
  await sleep(90);
  assert.equal(calls.length, 0);
});

test('filterOverrides: 只放行 F4 白名单 11 键 + W5.1 genre,preferMode 与未知键剔除', () => {
  const patch = {
    timelineCount: 8,
    customQuantity: 8,
    quantityMode: 'custom',
    minTotal: 90,
    maxTotal: 240,
    headRangeEpisodes: 10,
    headSharePct: 60,
    openPerHead: 2,
    endMatch: 'nearest',
    avoidSimilar: true,
    firstEpisodeExtra: 2,
    genre: '逆袭',
    preferMode: 'count',
    llmEnabled: false,
    unknownKey: 1,
  };
  const out = filterOverrides(patch);
  assert.deepEqual(Object.keys(out).sort(), [
    'avoidSimilar',
    'customQuantity',
    'endMatch',
    'firstEpisodeExtra',
    'genre',
    'headRangeEpisodes',
    'headSharePct',
    'maxTotal',
    'minTotal',
    'openPerHead',
    'quantityMode',
    'timelineCount',
  ]);
  assert.equal('preferMode' in out, false);
  assert.equal(out.genre, '逆袭');
});

test('filterOverrides: 空补丁返回空对象', () => {
  assert.deepEqual(filterOverrides({}), {});
  assert.deepEqual(filterOverrides({ preferMode: 'rich' }), {});
});

test('maxModeDisablesCount: 仅 max 模式禁用数量输入', () => {
  assert.equal(maxModeDisablesCount('max'), true);
  assert.equal(maxModeDisablesCount('custom'), false);
  assert.equal(maxModeDisablesCount(undefined), false);
});

test('estimateSummary: S1 分解 + S2 合计等于 N', () => {
  const combo = (endType: string, bucket?: string) => ({
    no: 0, startMs: 0, endMs: 0, startEpisode: 1, endEpisode: 1,
    openType: 'highlight', endType, ...(bucket ? { bucket } : {}),
  });
  const result = {
    total: 6,
    available: 20,
    headQuota: 4,
    tailQuota: 2,
    warnings: [],
    combos: [
      combo('hook'),
      combo('hook'),
      combo('hook'),
      combo('highlight_fallback'),
      combo('hook', 's2'),
      combo('highlight_fallback', 's2'),
    ],
  } as unknown as ComboEstimateResult;
  const s = estimateSummary(result);
  assert.equal(s.total, 6);
  assert.equal(s.s1, 4);
  assert.equal(s.s2, 2);
  assert.equal(s.s1 + s.s2, s.total);
  // W7.1:总数只在 headline 层(调用方展示),lines 不再重复「共 N 条」
  assert.ok(!s.lines.some((l) => l.includes('共 6 条')));
  assert.equal(s.headline, '可用组合 20');
  const all = s.lines.join('\n');
  assert.ok(all.includes('高光-钩子'));
  assert.ok(all.includes('高光-原片结尾'));
  assert.ok(all.includes('第一集额外'));
});

test('estimateSummary: N=0 只给可操作提示,不显示假数字', () => {
  const result = {
    total: 0,
    available: 0,
    headQuota: 0,
    tailQuota: 0,
    warnings: ['当前时长区间 120–300 秒内没有任何「起点→止点」可用组合；请放宽时长或补充标记点。'],
    combos: [],
  } as unknown as ComboEstimateResult;
  const s = estimateSummary(result);
  assert.equal(s.total, 0);
  assert.equal(s.s1, 0);
  assert.equal(s.s2, 0);
  assert.ok(s.lines.some((l) => l.includes('放宽') || l.includes('高光')));
  assert.ok(s.lines.every((l) => !/^共 \d+ 条/.test(l)));
  assert.equal(s.headline, '暂无可组合');
});

test('estimateSummary: 无预估结果时输出空行,由调用方展示空态', () => {
  const s = estimateSummary(null);
  assert.equal(s.total, 0);
  assert.deepEqual(s.lines, []);
});

test('runEstimate: overrides 扁平直传桥接参数,不二次包裹(C1 形状钉子)', async () => {
  const seen: unknown[] = [];
  const overrides = { minTotal: 120, maxTotal: 300 };
  const port = {
    comboEstimate: async (arg: Record<string, unknown>) => {
      seen.push(arg);
      return { total: 7 } as ComboEstimateResult;
    },
  };
  const result = await runEstimate(port, overrides);
  assert.deepEqual(result, { total: 7 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], overrides); // 引用相等:传进去的就是扁平对象本身
});

test('runEstimate: 无桥接或调用失败返回 null,不抛出', async () => {
  assert.equal(await runEstimate(null, {}), null);
  assert.equal(await runEstimate(undefined, {}), null);
  const boom = { comboEstimate: async () => { throw new Error('x'); } };
  assert.equal(await runEstimate(boom, {}), null);
});

test('runEstimate: pointIds 透传桥接第二参数,未传不携带(v3.1 候选三态)', async () => {
  const seen: Array<{ overrides?: Record<string, unknown>; pointIds?: string[] }> = [];
  const port = {
    comboEstimate: async (overrides?: Record<string, unknown>, pointIds?: string[]) => {
      seen.push({ overrides, pointIds });
      return { total: 3 } as ComboEstimateResult;
    },
  };
  await runEstimate(port, { minTotal: 120 }, ['hp_1']);
  assert.deepEqual(seen[0], { overrides: { minTotal: 120 }, pointIds: ['hp_1'] });
  await runEstimate(port, { minTotal: 120 });
  assert.deepEqual(seen[1], { overrides: { minTotal: 120 }, pointIds: undefined });
});

test('preRunConfigPatch: 白名单 overrides + custom 勾选数,custom 覆盖同名键', () => {
  const patch = preRunConfigPatch(
    { minTotal: 120, preferMode: 'rich', customQuantity: 3 },
    'custom',
    5,
  );
  assert.deepEqual(patch, { minTotal: 120, customQuantity: 5 });
});

test('preRunConfigPatch: 非 custom 不带数量键,空补丁返回 null(无需落盘)', () => {
  assert.deepEqual(preRunConfigPatch({ maxTotal: 300 }, 'auto', 5), { maxTotal: 300 });
  assert.equal(preRunConfigPatch({}, 'auto', 5), null);
  assert.equal(preRunConfigPatch({ preferMode: 'rich' }, 'max', 5), null);
});

test('estimateBadgeTotal: 有预估给真实条数,未预估给「—」不造值', () => {
  const result = { total: 9, combos: [] } as unknown as ComboEstimateResult;
  assert.equal(estimateBadgeTotal(result), '9');
  assert.equal(estimateBadgeTotal(null), '—');
});

test('createEstimateGate: 领号-验号,invalidate 作废在途回包', () => {
  const gate = createEstimateGate();
  const first = gate.begin();
  assert.equal(gate.isLatest(first), true);
  const second = gate.begin();
  assert.equal(gate.isLatest(first), false);
  assert.equal(gate.isLatest(second), true);
  gate.invalidate();
  assert.equal(gate.isLatest(second), false);
  const third = gate.begin();
  assert.equal(gate.isLatest(third), true);
});
