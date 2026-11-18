import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiPoint, ComboEstimate, ComboItem, ProjectParamSchemaItem } from '../desktop/bridge';
import {
  ADVANCED_GROUP_ORDER,
  COMMON_KEYS,
  DEFAULT_COMPOSE_PREFS,
  applyComposeInput,
  advancedGroups,
  applySmartPick,
  applyStartEngine,
  bootComboState,
  effectiveConfig,
  moveCombo,
  pickAll,
  rankCombos,
  resolveAcceptedIds,
  type ComboState,
} from './selection-compose';

const point = (id: string, score = 0.8): AiPoint => ({
  point_id: id,
  episode: 1,
  start_ms: 0,
  end_ms: 1000,
  score,
  type: 'highlight',
  sub_index: 0,
  tag: '',
  description: '',
  assigned_narration: '',
});

const combos: ComboItem[] = [
  { no: 1, startMs: 0, endMs: 120_000, startEpisode: 1, endEpisode: 1, openType: 'conflict', endType: 'highlight', endHookScore: 60 },
  { no: 2, startMs: 0, endMs: 180_000, startEpisode: 1, endEpisode: 2, openType: 'conflict', endType: 'hook', endHookScore: 88 },
  { no: 3, startMs: 0, endMs: 90_000, startEpisode: 2, endEpisode: 2, openType: 'suspense', endType: 'hook', endHookScore: 75 },
  { no: 4, startMs: 0, endMs: 150_000, startEpisode: 2, endEpisode: 3, openType: 'suspense', endType: 'highlight', endHookScore: 40 },
];

const estimate = (rows: ComboItem[]): ComboEstimate => ({
  total: rows.length,
  available: rows.length,
  headQuota: 0,
  tailQuota: 0,
  warnings: [],
  combos: rows,
});

test('常用区六项固定且无第七组:内容风格/时长/条数/开场/去重/黄金3秒', () => {
  assert.deepEqual(
    COMMON_KEYS.map((item) => item.title),
    ['内容风格', '单条时长', '出片条数', '开场方式', '去重', '黄金3秒'],
  );
  for (const item of COMMON_KEYS) {
    assert.ok(item.keys.length > 0, `${item.title} 必须绑定真实 schema 键`);
    for (const key of item.keys) assert.equal(typeof key, 'string');
  }
});

test('高级区按 schema 动态生成:排除常用键、无重复、按分组顺序且组内保序', () => {
  const schema: ProjectParamSchemaItem[] = [
    { key: 'customHighlightAspects', group: 'AI 分析', label: '高光偏好', type: 'string', default: '' },
    { key: 'openPerHead', group: '组合策略', label: '每个开头产出', type: 'number', default: 2 },
    { key: 'goldenCut', group: '成片', label: '黄金3秒重剪', type: 'boolean', default: true },
    { key: 'preferMode', group: '组合策略', label: '偏好', type: 'enum', default: 'rich' },
    { key: 'minTotal', group: '成片', label: '最短时长', type: 'number', default: 120 },
    { key: 'maxTotal', group: '成片', label: '最长时长', type: 'number', default: 300 },
    { key: 'avoidSimilar', group: '组合策略', label: '规避相似', type: 'boolean', default: true },
    { key: 'customQuantity', group: '成片', label: '指定条数', type: 'number', default: 20 },
    { key: 'quantityMode', group: '成片', label: '生成数量', type: 'enum', default: 'custom' },
    { key: 'endingSegmentCount', group: '素材', label: '片尾分段数', type: 'number', default: 6 },
    { key: 'language', group: '工程', label: '素材语言', type: 'enum', default: 'auto' },
    { key: 'preferMode', group: '组合策略', label: '偏好(重复项)', type: 'enum', default: 'rich' },
  ];
  const groups = advancedGroups(schema);
  const keys = groups.flatMap((group) => group.items.map((item) => item.key));

  // 常用六项全部排除
  for (const key of ['customHighlightAspects', 'minTotal', 'maxTotal', 'quantityMode', 'customQuantity', 'avoidSimilar', 'goldenCut']) {
    assert.ok(!keys.includes(key), `${key} 属于常用区,不能出现在高级区`);
  }
  // schema 去重
  assert.equal(keys.filter((key) => key === 'preferMode').length, 1);
  // 剩余项一个不少(openPerHead 属常用「开场方式」,不进高级区)
  assert.deepEqual(new Set(keys), new Set(['preferMode', 'endingSegmentCount', 'language']));
  // 分组成组顺序:ADVANCED_GROUP_ORDER 优先,schema 未声明的分组按出现顺序追加
  const titles = groups.map((group) => group.title);
  assert.deepEqual(titles, ['组合策略', '素材', '工程']);
  // 未列入 ADVANCED_GROUP_ORDER 的分组也不丢
  assert.deepEqual(ADVANCED_GROUP_ORDER.includes('素材'), true);
  // 组内保持 schema 顺序(openPerHead 属常用区已排除)
  assert.deepEqual(groups[0].items.map((item) => item.key), ['preferMode']);
});

test('有效参数=真实 config 叠加未保存 overrides,未知覆盖键被忽略', () => {
  const config = { minTotal: 120, maxTotal: 300, quantityMode: 'custom', customQuantity: 20, preferMode: 'rich' };
  const schemaKeys = ['minTotal', 'maxTotal', 'quantityMode', 'customQuantity', 'preferMode'];
  const effective = effectiveConfig(config, { minTotal: 180, quantityMode: 'max', lucky: 1 }, undefined, schemaKeys);
  assert.equal(effective.minTotal, 180);
  assert.equal(effective.quantityMode, 'max');
  assert.equal(effective.maxTotal, 300, '未覆盖键回落到真实 config');
  assert.ok(!('lucky' in effective), '不向组合器注入 schema 外键');
});

test('开场方式只映射真实键:前 N 集范围/每个开头产出/黄金3秒,不引入不存在的键', () => {
  const effective = effectiveConfig(
    { headRangeEpisodes: 5, openPerHead: 1, goldenCut: false },
    {},
    { headRangeEpisodes: 20, openPerHead: 2, goldenCut: true },
  );
  assert.equal(effective.headRangeEpisodes, 20, '开场方式覆盖片头范围');
  assert.equal(effective.openPerHead, 2);
  assert.equal(effective.goldenCut, true, '黄金开场沿用真实 key goldenCut(combo_planner:425 消费)');
  assert.ok(!('playerStart' in effective), 'playerStart 在仓库中不存在,不得写入');
});

test('已采纳 ID 由候选三态真实推导:顺序保持源顺序,取消采纳立即移除', () => {
  const points = [point('a'), point('b'), point('c')];
  assert.deepEqual(
    resolveAcceptedIds(points, { a: 'accepted', b: 'rejected', c: 'accepted' }),
    ['a', 'c'],
  );
  assert.deepEqual(resolveAcceptedIds(points, {}), [], '没有采纳点就是显式空集,不回退全部点');
});

test('智能挑 10:不足 10 全选,超过 10 按可用序取前 10,手选序号保留', () => {
  const few = estimate(combos);
  assert.deepEqual(applySmartPick(few, [3]), [3, 1, 2, 4], '不足 10 条时全选可用组合,已手选保留在前');

  const many = estimate(Array.from({ length: 15 }, (_, index) => ({ ...combos[index % combos.length], no: index + 1 })));
  assert.deepEqual(applySmartPick(many, []), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], '按可用序取前 10');

  // 回包不重置手选:已手选的尾部序号保留在前,再按可用序补齐到 10
  assert.deepEqual(applySmartPick(many, [12]), [12, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('状态优先/评分排序只重排展示顺序,勾选与出片顺序由 order 决定', () => {
  const hookFirst = rankCombos(combos, { endType: 'hook', sort: 'source' }, null);
  assert.deepEqual(hookFirst.map((row) => row.no), [2, 3], '状态优先=只看悬念收尾(hook)');

  const byScore = rankCombos(combos, { endType: 'all', sort: 'score' }, null);
  assert.deepEqual(byScore.map((row) => row.no), [2, 3, 1, 4], '评分降序(88/75/60/40)');

  const bySource = rankCombos(combos, { endType: 'all', sort: 'source' }, null);
  assert.deepEqual(bySource.map((row) => row.no), [1, 2, 3, 4], '按来源序=组合真实序号');
});

test('拖拽/键盘移动一次一位:越界不动,且写回数字序号顺序', () => {
  const order = moveCombo([2, 3, 1], 1, -1);
  assert.deepEqual(order, [3, 2, 1]);
  assert.deepEqual(moveCombo([3, 2, 1], 0, -1), [3, 2, 1], '首位上移不动');
  assert.deepEqual(moveCombo([3, 2, 1], 2, 1), [3, 2, 1], '末位下移不动');
});

test('显卡作用:新组合回包保留旧勾选/顺序中仍存在的序号,消失的序号被清理', () => {
  const previous = bootComboState();
  const next: ComboState = applyComposeInput(previous, estimate(combos));
  assert.deepEqual(next.estimate?.combos.map((row) => row.no), [1, 2, 3, 4]);
  const withPick: ComboState = { ...next, selection: [3, 1], order: [3, 1] };
  const afterStale = applyComposeInput(withPick, estimate(combos.slice(0, 2)));
  assert.deepEqual(afterStale.selection, [1], '消失的序号 3 被清理,保留 1');
  assert.deepEqual(afterStale.order, [1, 2], '手选的 1 排在前,其余可用组合按源序号跟随');
  // 预估值变化不自动替我全选
  assert.deepEqual(afterStale.selection, [1]);
  assert.equal(afterStale.pickedAll, false);
});

test('勾选与顺序写回 store 的入参:只写真实序号,不越界', () => {
  const previous: ComboState = applyComposeInput(bootComboState(), estimate(combos));
  const next = applyComposeInput(previous, estimate(combos), { selection: [1, 9], order: [9, 1], pickedAll: false });
  assert.deepEqual(next.selection, [1], '越界序号不写入');
  assert.deepEqual(next.order, [1, 2, 3, 4], '越界序号剔除后,其余可用组合仍全部可见');
});

test('默认偏好声明完整:排序/结尾筛选/状态优先均有确定默认值', () => {
  assert.deepEqual(DEFAULT_COMPOSE_PREFS, { endType: 'all', sort: 'source', smartPick: 10 });
});

test('开摆引擎 pickAll 与智能挑10 互斥且都可撤销', () => {
  const base = applyComposeInput(bootComboState(), estimate(combos));
  assert.deepEqual(pickAll(base).selection, [1, 2, 3, 4]);
  assert.equal(applyStartEngine(base, 'smart').pickedAll, false);
  assert.equal(applyStartEngine(base, 'all').pickedAll, true);
  assert.equal(applyStartEngine(base, 'none').selection.length, 0);
});

test('新预估到达时,若此前没有手选顺序,order 应承载全部可用组合(否则网格一条也显示不出来)', () => {
  const estimate = {
    total: 2, available: 2, headQuota: 1, tailQuota: 1, warnings: [],
    combos: [
      { no: 1, startMs: 0, endMs: 60_000, startEpisode: 1, endEpisode: 1, openType: 'hook', endType: 'hook' },
      { no: 2, startMs: 0, endMs: 60_000, startEpisode: 1, endEpisode: 2, openType: 'hook', endType: 'highlight' },
    ],
  } as ComboEstimate;
  const next = applyComposeInput(bootComboState(), estimate);
  assert.deepEqual(next.order, [1, 2], '未手选时 order 等于全部可用组合的源顺序');
  assert.deepEqual(next.selection, [], '不替我全选');
});

test('新预估到达时保留用户既有手选顺序,新出现的组合按源顺序追加', () => {
  const estimate = {
    total: 3, available: 3, headQuota: 2, tailQuota: 1, warnings: [],
    combos: [
      { no: 1, startMs: 0, endMs: 60_000, startEpisode: 1, endEpisode: 1, openType: 'hook', endType: 'hook' },
      { no: 2, startMs: 0, endMs: 60_000, startEpisode: 1, endEpisode: 2, openType: 'hook', endType: 'hook' },
      { no: 3, startMs: 0, endMs: 60_000, startEpisode: 1, endEpisode: 3, openType: 'hook', endType: 'hook' },
    ],
  } as ComboEstimate;
  const previous = { ...bootComboState(), selection: [2], order: [2] };
  const next = applyComposeInput(previous, estimate);
  assert.deepEqual(next.order, [2, 1, 3], '已手选的排前,其余按源序号追加');
  assert.deepEqual(next.selection, [2], '手选保持');
});
