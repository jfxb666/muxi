import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildManifest,
  deliveryGate,
  deliveryRows,
  deliverySpecPatch,
  orderedChecks,
  parseManifests,
  planDeliveryRun,
  summarizeDelivery,
  withManifest,
  type DeliveryCheck,
  type DeliveryOutcome,
  type DeliveryManifest,
  type DeliveryReport,
} from './selection-delivery.ts';

const pass = (id: string): DeliveryCheck => ({ id, label: id, status: 'pass', detail: '' });
const warn = (id: string, unrun = false): DeliveryCheck => ({
  id,
  label: id,
  status: 'warn',
  detail: '',
  unrun,
});
const fail = (id: string): DeliveryCheck => ({ id, label: id, status: 'fail', detail: '磁盘只剩 1GB' });

const ready = (items: DeliveryCheck[]): DeliveryReport => ({ runState: 'ready', items });

const combos = [
  { no: 1, startMs: 10000, endMs: 200000, startEpisode: 1, endEpisode: 2, pointId: 'hp_1', endType: 'hook' },
  { no: 2, startMs: 20000, endMs: 210000, startEpisode: 2, endEpisode: 3, pointId: 'hp_2', endType: 'highlight_fallback' },
  { no: 3, startMs: 30000, endMs: 220000, startEpisode: 3, endEpisode: 4, pointId: 'hp_1', endType: 'hook' },
];

test('体检全过才解锁;未跑/空项/失败/警告都阻断并说清原因', () => {
  assert.equal(deliveryGate(ready([pass('a'), pass('b')])).blocked, false);

  const notRun = deliveryGate({ runState: 'not-run', items: [] });
  assert.equal(notRun.blocked, true);
  assert.match(notRun.reasons[0], /还没判定/);

  assert.equal(deliveryGate(null).blocked, true);

  const empty = deliveryGate(ready([]));
  assert.equal(empty.blocked, true);
  assert.match(empty.reasons[0], /没有返回任何项目/);

  const failed = deliveryGate(ready([pass('a'), fail('disk'), pass('c'), fail('draft-writable')]));
  assert.equal(failed.blocked, true);
  // 失败项点名到具体标签,不是"未通过"三个字
  assert.match(failed.reasons[0], /2 项体检失败:disk、draft-writable/);

  const warned = deliveryGate(ready([pass('a'), warn('tail-reuse')]));
  assert.equal(warned.blocked, true);
  assert.match(warned.reasons[0], /未通过/);
});

test('体检项失败置顶,其余保持原顺序,不改入参', () => {
  const items = [pass('a'), warn('b'), fail('c'), pass('d'), fail('e')];
  const snapshot = JSON.stringify(items);
  const ordered = orderedChecks(items);
  assert.deepEqual(
    ordered.map((item) => item.id),
    ['c', 'e', 'a', 'b', 'd'],
  );
  assert.equal(JSON.stringify(items), snapshot);
});

test('交付序列只含勾选项且按网格顺序;空选择返回空', () => {
  assert.deepEqual(deliveryRows({ combos, selection: [], order: [1, 2, 3] }), []);

  const picked = deliveryRows({ combos, selection: [3, 1], order: [1, 2, 3] });
  assert.deepEqual(
    picked.map((row) => row.no),
    [1, 3],
  );

  // 顺序与网格一致:order 决定出片顺序
  const reordered = deliveryRows({ combos, selection: [1, 3], order: [3, 1, 2] });
  assert.deepEqual(
    reordered.map((row) => row.no),
    [3, 1],
  );

  // order 没覆盖到的勾选项补尾,不静默丢条
  const partial = deliveryRows({ combos, selection: [1, 2, 3], order: [2] });
  assert.deepEqual(
    partial.map((row) => row.no),
    [2, 1, 3],
  );
});

test('出口选择映射真实产线参数:draft 关 MP4,mp4/both 开', () => {
  assert.deepEqual(deliverySpecPatch('draft'), { renderMp4: false, syncMp4Dir: false });
  assert.deepEqual(deliverySpecPatch('mp4'), { renderMp4: true, syncMp4Dir: true });
  assert.deepEqual(deliverySpecPatch('both'), { renderMp4: true, syncMp4Dir: true });
});

test('运行总闸:没勾选或体检未过都不运行,原因合并且空选择原因在最前', () => {
  const blockedByBoth = planDeliveryRun({ combos, selection: [], order: [] }, null, 'draft');
  assert.equal(blockedByBoth.ok, false);
  assert.match(blockedByBoth.reasons[0], /还没勾选/);
  assert.match(blockedByBoth.reasons[1], /还没做交付体检/);

  const gateOnly = planDeliveryRun({ combos, selection: [1] }, ready([pass('a')]), 'both');
  assert.equal(gateOnly.ok, true);
  assert.deepEqual(gateOnly.specPatch, { renderMp4: true, syncMp4Dir: true });
  assert.deepEqual(
    gateOnly.rows.map((row) => row.no),
    [1],
  );

  const failedGate = planDeliveryRun({ combos, selection: [1] }, ready([fail('disk')]), 'mp4');
  assert.equal(failedGate.ok, false);
  assert.match(failedGate.reasons[0], /disk/);
});

test('结果只来自真实 drafts/mp4Files:mp4 要不到就是部分成功', () => {
  const draftOnly = summarizeDelivery(
    { ok: true, draftPath: 'D:/drafts/剧一', mp4Files: [], warnings: ['MP4 直出已开启但未配置 ffmpeg'] },
    { mode: 'mp4', draftName: '剧一' },
  );
  assert.equal(draftOnly.ok, false);
  assert.equal(draftOnly.complete, false);
  assert.match(draftOnly.error ?? '', /没有成片产出/);
  assert.deepEqual(draftOnly.counts, { drafts: 1, mp4: 0 });
  assert.deepEqual(
    draftOnly.artifacts.map((item) => item.kind),
    ['draft'],
  );
  assert.equal(draftOnly.warnings.length, 1);

  const both = summarizeDelivery(
    { ok: true, draftPath: 'D:/drafts/剧一', mp4Files: ['D:/mp4/1.mp4', 'D:/mp4/2.mp4'] },
    { mode: 'both', draftName: '剧一' },
  );
  assert.equal(both.ok, true);
  assert.equal(both.complete, true);
  assert.deepEqual(both.counts, { drafts: 1, mp4: 2 });
  assert.deepEqual(
    both.artifacts.map((item) => item.path),
    ['D:/drafts/剧一', 'D:/mp4/1.mp4', 'D:/mp4/2.mp4'],
  );

  const failed = summarizeDelivery({ ok: false, error: '该目录不可写(E-7001)', stage: 'prepare' }, { mode: 'draft', draftName: '剧一' });
  assert.equal(failed.ok, false);
  assert.equal(failed.error, '该目录不可写(E-7001)');
  assert.deepEqual(failed.artifacts, []);

  const canceled = summarizeDelivery({ ok: false, canceled: true }, { mode: 'draft', draftName: '剧一' });
  assert.equal(canceled.canceled, true);
  assert.equal(canceled.ok, false);

  const silent = summarizeDelivery({ ok: false }, { mode: 'draft', draftName: '剧一' });
  assert.match(silent.error ?? '', /没有给出原因/);

  const noResult = summarizeDelivery(null, { mode: 'draft', draftName: '剧一' });
  assert.equal(noResult.ok, false);
  assert.equal(noResult.draftName, '剧一');
});

test('部分成功与失败绝不写成功 manifest', () => {
  const rows = deliveryRows({ combos, selection: [1, 3], order: [1, 3] });
  const exportedAt = '2026-11-19T02:00:00.000Z';

  const partial: DeliveryOutcome = summarizeDelivery(
    { ok: true, draftPath: 'D:/drafts/剧一', mp4Files: [] },
    { mode: 'both', draftName: '剧一' },
  );
  assert.equal(buildManifest({ projectId: 'p1', outcome: partial, rows, exportedAt, mode: 'both' }), null);

  const failed = summarizeDelivery({ ok: false, error: 'x' }, { mode: 'draft', draftName: '剧一' });
  assert.equal(buildManifest({ projectId: 'p1', outcome: failed, rows, exportedAt, mode: 'draft' }), null);

  const ok: DeliveryOutcome = summarizeDelivery(
    { ok: true, draftPath: 'D:/drafts/剧一', mp4Files: ['D:/mp4/1.mp4'] },
    { mode: 'both', draftName: '剧一' },
  );
  const manifest = buildManifest({ projectId: 'p1', outcome: ok, rows, exportedAt, mode: 'both' });
  assert.ok(manifest);
  assert.equal(manifest?.projectId, 'p1');
  assert.equal(manifest?.draftName, '剧一');
  assert.equal(manifest?.draftPath, 'D:/drafts/剧一');
  assert.equal(manifest?.exportedAt, exportedAt);
  // pointIds 去重保序;hookTypes 只收真实钩子类型
  assert.deepEqual(manifest?.pointIds, ['hp_1']);
  assert.deepEqual(manifest?.hookTypes, ['hook']);
  assert.deepEqual(manifest?.comboIds, [1, 3]);
  assert.equal(manifest?.combos, 2);
});

test('无组合行或缺 projectId 不写 manifest;组合缺 pointId 时留空不猜', () => {
  const ok = summarizeDelivery(
    { ok: true, draftPath: 'D:/drafts/剧一', mp4Files: [] },
    { mode: 'draft', draftName: '剧一' },
  );
  assert.equal(buildManifest({ projectId: '', outcome: ok, rows: [], exportedAt: 'x', mode: 'draft' }), null);
  assert.equal(buildManifest({ projectId: 'p1', outcome: ok, rows: [], exportedAt: 'x', mode: 'draft' }), null);

  const noPointId = buildManifest({
    projectId: 'p1',
    outcome: ok,
    rows: [{ no: 1, startMs: 0, endMs: 1000 }],
    exportedAt: 'x',
    mode: 'draft',
  });
  assert.ok(noPointId);
  assert.deepEqual(noPointId?.pointIds, []);
  assert.deepEqual(noPointId?.hookTypes, []);
});

test('manifest 持久化:坏数据读成空、合法条目原样保留、同工程覆盖', () => {
  assert.deepEqual(parseManifests('not json'), {});
  assert.deepEqual(parseManifests(null), {});
  assert.deepEqual(parseManifests([]), {});
  assert.deepEqual(parseManifests({ p1: { draftName: 'x' } }), {});

  const good: DeliveryManifest = {
    projectId: 'p1',
    draftName: '剧一',
    draftPath: 'D:/drafts/剧一',
    pointIds: ['hp_1'],
    exportedAt: 't',
    mode: 'both',
    combos: 2,
    hookTypes: ['hook'],
    comboIds: [1, 3],
  };
  const parsed = parseManifests({ p1: good });
  assert.deepEqual(parsed.p1, good);

  const json = parseManifests(JSON.stringify({ p1: good }));
  assert.deepEqual(json.p1, good);

  const replaced = withManifest(parsed, { ...good, draftName: '剧一新' });
  assert.equal(replaced.p1.draftName, '剧一新');
  assert.equal(parsed.p1.draftName, '剧一');
  // null manifest 不改表
  assert.equal(withManifest(parsed, null), parsed);
});