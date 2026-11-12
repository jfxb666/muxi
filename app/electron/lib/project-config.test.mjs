'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  GROUPS, PARAM_SCHEMA, DEFAULTS, PRESETS,
  normalizeValue, normalizeProjectConfig, buildSpecOverrides, unknownKeys,
  applyPresetConfig,
} = require('./project-config.cjs');

test('schema 每项字段完整且 key 唯一', () => {
  const keys = PARAM_SCHEMA.map((p) => p.key);
  assert.equal(new Set(keys).size, keys.length, 'key 必须唯一');
  for (const p of PARAM_SCHEMA) {
    assert.ok(p.label, `${p.key} 缺 label`);
    assert.ok(GROUPS.includes(p.group), `${p.key} 分组不在 GROUPS 内`);
    assert.ok(['number', 'boolean', 'string', 'enum', 'string[]'].includes(p.type), `${p.key} type 非法`);
    assert.notEqual(p.default, undefined, `${p.key} 缺 default`);
    if (p.type === 'enum') assert.ok(p.options && p.options.length, `${p.key} enum 缺 options`);
  }
});

test('DEFAULTS 覆盖全部 key 且不可变', () => {
  for (const p of PARAM_SCHEMA) assert.deepEqual(DEFAULTS[p.key], p.default);
  assert.ok(Object.isFrozen(DEFAULTS));
});

test('数值按 min/max 夹取，非法值回落默认', () => {
  assert.equal(normalizeValue('timelineCount', undefined), undefined, '未知 key 返回 undefined');
  assert.equal(normalizeValue('customQuantity', 9999), 500);
  assert.equal(normalizeValue('customQuantity', -3), 1);
  assert.equal(normalizeValue('customQuantity', 'abc'), 20);
  assert.equal(normalizeValue('minTotal', 20), 20, '0–600 内原样保留');
  assert.equal(normalizeValue('minTotal', -5), 0, '低于下限夹到 0');
});

test('enum 只接受白名单，非法值回落默认', () => {
  assert.equal(normalizeValue('preferMode', 'rich'), 'rich');
  assert.equal(normalizeValue('preferMode', 'nonsense'), 'rich');
  assert.equal(normalizeValue('llmProvider', 'ollama'), 'ollama');
});

test('布尔与字符串归一化', () => {
  assert.equal(normalizeValue('llmEnabled', 'false'), false);
  assert.equal(normalizeValue('llmEnabled', 1), true);
  assert.equal(normalizeValue('llmBaseUrl', 123), '123');
});

test('string[] 只保留非空字符串，非数组回落默认，且不共享默认实例', () => {
  assert.deepEqual(normalizeValue('headTemplates', ['a.mp4', 123, '', null]), ['a.mp4']);
  assert.deepEqual(normalizeValue('headTemplates', 'oops'), []);
  const cfg = normalizeProjectConfig({});
  cfg.headTemplates.push('x.mp4');
  assert.deepEqual(DEFAULTS.headTemplates, []);
});

test('时长双端颠倒时自动交换，保证 min <= max', () => {
  const cfg = normalizeProjectConfig({ minTotal: 400, maxTotal: 100 });
  assert.equal(cfg.minTotal, 100);
  assert.equal(cfg.maxTotal, 400);
});

test('合并 patch 保留已有配置，未知键不进入结果', () => {
  const cfg = normalizeProjectConfig({ customQuantity: 33, bogus: 9 }, { headSharePct: 55 });
  assert.equal(cfg.customQuantity, 33);
  assert.equal(cfg.headSharePct, 55);
  assert.equal(cfg.llmProvider, 'api');
  assert.equal('bogus' in cfg, false);
  assert.equal('timelineCount' in cfg, false, 'timelineCount 是 target 不是参数 key');
});

test('buildSpecOverrides 按 target 映射，排除 target=null 的项', () => {
  const spec = buildSpecOverrides({ customQuantity: 25, minTotal: 90, maxTotal: 240, headSharePct: 60 });
  assert.equal(spec.timelineCount, 25);
  assert.equal(spec.minTotal, 90);
  assert.equal(spec.maxTotal, 240);
  assert.equal(spec.headSharePct, 60);
  assert.equal('language' in spec, false);
  assert.equal(spec.orientation, 'follow', 'orientation 现为 T3 画幅策略 target,默认跟随素材');
  assert.equal('llmApiKey' in spec, false, 'Key 绝不能进 spec');
});

test('默认配置的关键口径与 05 方案一致', () => {
  const cfg = normalizeProjectConfig({});
  assert.equal(cfg.customQuantity, 20);
  assert.equal(cfg.minTotal, 120);
  assert.equal(cfg.maxTotal, 300);
  assert.equal(cfg.headRangeEpisodes, 20);
  assert.equal(cfg.headSharePct, 70);
  assert.equal(cfg.llmProvider, 'api', '默认走大模型 API，不是 Ollama');
  assert.equal(cfg.narrationCandidates, 3);
  assert.equal(cfg.videoSpeed, 'none');
  assert.equal(cfg.narrationToDraft, false, '旁白默认只做元数据，不破坏 0 文本轨');
  assert.equal(cfg.endPad, 0.35);
});

test('预设切换整组参数', () => {
  const count = normalizeProjectConfig(PRESETS.count);
  assert.equal(count.preferMode, 'count');
  assert.equal(count.quantityMode, 'max');
  assert.equal(count.avoidSimilar, false);
  const rich = normalizeProjectConfig(PRESETS.rich);
  assert.equal(rich.preferMode, 'rich');
  assert.equal(rich.firstEpisodeExtra, 3);
});

test('unknownKeys 报告导入配置里的未知字段', () => {
  assert.deepEqual(unknownKeys({ customQuantity: 3, bogus: 1, other: 2 }), ['bogus', 'other']);
  assert.deepEqual(unknownKeys({}), []);
});

test('applyPresetConfig: default 纯重置回 schema 默认', () => {
  const reset = applyPresetConfig('default');
  assert.deepEqual(reset, normalizeProjectConfig({}));
  assert.equal(reset.customQuantity, 20);
  assert.equal(reset.maxOverlapPct, 65);
  assert.equal(reset.preferMode, 'rich');
});

test('applyPresetConfig: count/rich 基于默认而非当前值（整组切换）', () => {
  const count = applyPresetConfig('count');
  assert.equal(count.preferMode, 'count');
  assert.equal(count.quantityMode, 'max');
  assert.equal(count.avoidSimilar, false);
  assert.equal(count.customQuantity, 20, ' unspecified 项回到默认，不继承当前值');
  const rich = applyPresetConfig('rich');
  assert.equal(rich.preferMode, 'rich');
  assert.equal(rich.firstEpisodeExtra, 3);
});

test('applyPresetConfig: 未知名回落 default', () => {
  assert.deepEqual(applyPresetConfig('bogus'), applyPresetConfig('default'));
});
