/**
 * 参数分层测试(W3.3 E5,测试先行):
 * 新手 3 组默认露出(每条时长/出片数量/整体偏好)/ 进阶折叠 / 专家折叠;
 * 旧 11 个参数键全覆盖不丢失、不重复——分层只改露出策略,不改参数与落盘语义。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PARAM_TIER_LABEL,
  TIERED_PARAM_GROUPS,
  defaultOpenGroups,
  groupTier,
  keysByTier,
  type ParamTier,
} from './param-tiers';

const LEGACY_KEYS = [
  'minTotal',
  'maxTotal',
  'headRangeEpisodes',
  'headSharePct',
  'openPerHead',
  'endMatch',
  'quantityMode',
  'customQuantity',
  'preferMode',
  'avoidSimilar',
  'firstEpisodeExtra',
];

test('分层组:11 个参数键全覆盖、不重复、不新增', () => {
  const keys = TIERED_PARAM_GROUPS.flatMap((g) => g.keys);
  assert.equal(keys.length, LEGACY_KEYS.length);
  assert.deepEqual([...keys].sort(), [...LEGACY_KEYS].sort());
  assert.equal(new Set(keys).size, keys.length);
});

test('新手层默认露出 3 组:每条时长 / 出片数量 / 整体偏好', () => {
  const novice = TIERED_PARAM_GROUPS.filter((g) => g.tier === 'novice');
  assert.deepEqual(
    novice.map((g) => g.title),
    ['每条时长', '出片数量', '整体偏好'],
  );
});

test('进阶层:片头/片尾/相似控制;专家层:特殊规则', () => {
  assert.deepEqual(
    TIERED_PARAM_GROUPS.filter((g) => g.tier === 'advanced').map((g) => g.title),
    ['片头设置', '片尾设置', '相似控制'],
  );
  assert.deepEqual(
    TIERED_PARAM_GROUPS.filter((g) => g.tier === 'expert').map((g) => g.title),
    ['特殊规则'],
  );
});

test('defaultOpenGroups:只展开新手 3 组,其余折叠', () => {
  const open = defaultOpenGroups();
  const trueKeys = Object.keys(open).filter((k) => open[k]);
  assert.equal(trueKeys.length, 3);
  for (const g of TIERED_PARAM_GROUPS) {
    assert.equal(open[g.title] ?? false, g.tier === 'novice', g.title);
  }
});

test('排序:新手在前,进阶居中,专家在后', () => {
  const order: ParamTier[] = ['novice', 'advanced', 'expert'];
  const tiers = TIERED_PARAM_GROUPS.map((g) => order.indexOf(g.tier));
  const sorted = [...tiers].sort((a, b) => a - b);
  assert.deepEqual(tiers, sorted);
});

test('groupTier / keysByTier / PARAM_TIER_LABEL', () => {
  assert.equal(groupTier('preferMode'), 'novice');
  assert.equal(groupTier('avoidSimilar'), 'advanced');
  assert.equal(groupTier('firstEpisodeExtra'), 'expert');
  assert.deepEqual(keysByTier('novice').sort(), ['customQuantity', 'maxTotal', 'minTotal', 'preferMode', 'quantityMode'].sort());
  assert.deepEqual(keysByTier('expert'), ['firstEpisodeExtra']);
  assert.equal(PARAM_TIER_LABEL.novice, '新手');
  assert.equal(PARAM_TIER_LABEL.advanced, '进阶');
  assert.equal(PARAM_TIER_LABEL.expert, '专家');
});
