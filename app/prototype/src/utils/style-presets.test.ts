import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activePresetId, applyPreset, CLEAR_STYLE_PRESET, STYLE_PRESETS } from './style-presets';

test('STYLE_PRESETS: 首发四预设映射完整(id/名称/两键文案齐全且 id 唯一)', () => {
  assert.equal(STYLE_PRESETS.length, 4);
  assert.deepEqual(
    STYLE_PRESETS.map((p) => p.name),
    ['打脸逆袭', '身份揭露', '甜宠误会', '复仇爽感'],
  );
  for (const p of STYLE_PRESETS) {
    assert.ok(p.id.length > 0, `${p.name} id 为空`);
    assert.ok(p.customHighlightAspects.length > 0, `${p.name} 高光文案为空`);
    assert.ok(p.customHookAspects.length > 0, `${p.name} 钩子文案为空`);
  }
  assert.equal(new Set(STYLE_PRESETS.map((p) => p.id)).size, 4);
});

test('STYLE_PRESETS: 四预设两键文案互不相同(各覆盖一种风格)', () => {
  assert.equal(new Set(STYLE_PRESETS.map((p) => p.customHighlightAspects)).size, 4);
  assert.equal(new Set(STYLE_PRESETS.map((p) => p.customHookAspects)).size, 4);
});

test('applyPreset: 只输出两键补丁,值与预设常量逐字一致', () => {
  for (const p of STYLE_PRESETS) {
    const patch = applyPreset(p);
    assert.deepEqual(Object.keys(patch).sort(), ['customHighlightAspects', 'customHookAspects']);
    assert.equal(patch.customHighlightAspects, p.customHighlightAspects);
    assert.equal(patch.customHookAspects, p.customHookAspects);
  }
});

test('applyPreset: 用补丁覆盖手填两键后与预设常量相等(预设覆盖手填)', () => {
  const p = STYLE_PRESETS[0];
  const patch = applyPreset(p);
  const config = { customHighlightAspects: '手填的高光策略', customHookAspects: '手填的钩子策略' };
  const next = { ...config, ...patch };
  assert.equal(next.customHighlightAspects, p.customHighlightAspects);
  assert.equal(next.customHookAspects, p.customHookAspects);
});

test('清除回退: CLEAR_STYLE_PRESET 两键清空恢复手填基准', () => {
  assert.deepEqual(Object.keys(CLEAR_STYLE_PRESET).sort(), ['customHighlightAspects', 'customHookAspects']);
  assert.equal(CLEAR_STYLE_PRESET.customHighlightAspects, '');
  assert.equal(CLEAR_STYLE_PRESET.customHookAspects, '');
});

test('activePresetId: 两键逐字等于预设常量才激活', () => {
  for (const p of STYLE_PRESETS) {
    const patch = applyPreset(p);
    assert.equal(activePresetId(patch.customHighlightAspects, patch.customHookAspects), p.id);
  }
});

test('activePresetId: 只中一键/手填文案/空值都不激活', () => {
  const p = STYLE_PRESETS[0];
  assert.equal(activePresetId(p.customHighlightAspects, '手填钩子策略'), '');
  assert.equal(activePresetId('手填高光策略', p.customHookAspects), '');
  assert.equal(activePresetId('', ''), '');
  assert.equal(activePresetId(undefined, undefined), '');
});

test('激活态派生往返: 应用预设可检出,清除回退后无预设激活', () => {
  const p = STYLE_PRESETS[1];
  assert.equal(activePresetId(applyPreset(p).customHighlightAspects, applyPreset(p).customHookAspects), p.id);
  assert.equal(
    activePresetId(CLEAR_STYLE_PRESET.customHighlightAspects, CLEAR_STYLE_PRESET.customHookAspects),
    '',
  );
});
