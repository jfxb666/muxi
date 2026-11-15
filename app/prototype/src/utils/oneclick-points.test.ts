/**
 * Task 4 点级纯函数与乐观同步器测试(node:test,tsx 直跑)。
 * Review Focus 1:调用序列钉死不含整份覆盖接口 setAiPoints——探针键用拼接生成,
 * 避免本文件出现源码字面量;mock 里该键一旦被调用就会进 calls,由断言捕获。
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyPointRemove,
  applyPointUpsert,
  createPointSync,
  cycleNarration,
  DEFAULT_MANUAL_SPAN_MS,
  msFromRatio,
  pointEditGuardMessage,
  type PointSyncClient,
  type PointSyncPort,
} from './oneclick-points';
import type { AiPoint } from '../desktop/bridge';
import { useOneclickStore } from '../stores/oneclick.store';

/** 整份覆盖接口探针:拼接避免源码字面量 */
const FORBIDDEN = ['set', 'AiPoints'].join('');

function pt(overrides: Partial<AiPoint> = {}): AiPoint {
  return {
    point_id: 'p1',
    episode: 1,
    sub_index: 0,
    start_ms: 1_000,
    end_ms: 5_000,
    type: 'highlight',
    score: 80,
    description: '测试点',
    tag: '剧情',
    content: '原始内容',
    narration_candidates: ['甲', '乙', '丙'],
    assigned_narration: '甲',
    end_point_reason: '情绪到位',
    hook_type: 'suspense',
    hook_score: 82,
    source: 'ai',
    ...overrides,
  };
}

/** 结构满足 PointSyncClient 的 mock:记录调用序列,按脚本决定成功/失败 */
function makeClient(
  script: { upsert?: 'ok' | 'fail'; remove?: 'ok' | 'fail' } = {},
  server: AiPoint[] = [],
) {
  const calls: { method: string; args: unknown[] }[] = [];
  const client = {
    async aiPointsUpsert(point: Partial<AiPoint>) {
      calls.push({ method: 'aiPointsUpsert', args: [point] });
      if ((script.upsert ?? 'ok') === 'fail') return { ok: false, error: '模拟 IPC 失败' };
      const assigned: AiPoint = { ...(point as AiPoint), point_id: point.point_id ?? `srv-${calls.length}` };
      const idx = server.findIndex((p) => p.point_id === assigned.point_id);
      if (idx >= 0) server[idx] = assigned;
      else server.push(assigned);
      return { ok: true, pointId: assigned.point_id, points: server.map((p) => ({ ...p })) };
    },
    async aiPointsDelete(pointId: string) {
      calls.push({ method: 'aiPointsDelete', args: [pointId] });
      if ((script.remove ?? 'ok') === 'fail') return { ok: false, removed: false, error: '模拟 IPC 失败' };
      const idx = server.findIndex((p) => p.point_id === pointId);
      if (idx >= 0) server.splice(idx, 1);
      return { ok: true, removed: idx >= 0, points: server.map((p) => ({ ...p })) };
    },
    // 探针:整份覆盖接口若被调用会记录进 calls,断言其零调用
    async [FORBIDDEN]() {
      calls.push({ method: FORBIDDEN, args: [] });
      return true;
    },
  } as unknown as PointSyncClient;
  return { client, calls };
}

function makePort(initial: AiPoint[] = []) {
  let current = initial.map((p) => ({ ...p }));
  const toasts: string[] = [];
  const port: PointSyncPort = {
    getPoints: () => current.map((p) => ({ ...p })),
    setPoints: (points) => {
      current = points.map((p) => ({ ...p }));
    },
    toast: (message) => {
      toasts.push(message);
    },
  };
  return { port, snapshot: () => current, toasts };
}

describe('oneclick-points 纯函数', () => {
  it('applyPointUpsert:同 point_id 原位覆盖,不重复,不改入参', () => {
    const a = pt({ point_id: 'p1', start_ms: 100 });
    const b = pt({ point_id: 'p2', start_ms: 200 });
    const base = [a, b];
    const next = applyPointUpsert(base, { ...b, start_ms: 999 });
    assert.equal(next.length, 2);
    assert.equal(next[0], a);
    assert.equal(next[1].start_ms, 999);
    assert.equal(b.start_ms, 200);
    assert.equal(new Set(next.map((p) => p.point_id)).size, 2);
  });

  it('applyPointUpsert:新 point_id 追加到末尾', () => {
    const next = applyPointUpsert([pt()], pt({ point_id: 'p9', start_ms: 42 }));
    assert.equal(next.length, 2);
    assert.equal(next[1].point_id, 'p9');
  });

  it('applyPointRemove:按 point_id 移除且不动其他', () => {
    const a = pt({ point_id: 'p1' });
    const b = pt({ point_id: 'p2' });
    const base = [a, b];
    const next = applyPointRemove(base, 'p1');
    assert.deepEqual(next.map((p) => p.point_id), ['p2']);
    assert.equal(base.length, 2);
  });

  it('cycleNarration:3 候选正向循环,3 次回到原句', () => {
    const first = cycleNarration(pt(), 1);
    assert.deepEqual(first, { index: 1, text: '乙' });
    const second = cycleNarration({ ...pt(), assigned_narration: first.text }, 1);
    assert.deepEqual(second, { index: 2, text: '丙' });
    const third = cycleNarration({ ...pt(), assigned_narration: second.text }, 1);
    assert.deepEqual(third, { index: 0, text: '甲' });
  });

  it('cycleNarration:反向从上一句继续循环', () => {
    assert.deepEqual(cycleNarration(pt(), -1), { index: 2, text: '丙' });
  });

  it('cycleNarration:assigned 不在候选时,正向从头取', () => {
    assert.deepEqual(cycleNarration({ ...pt(), assigned_narration: '自定义' }, 1), { index: 0, text: '甲' });
  });

  it('cycleNarration:无候选返回现状(index=-1),不产生新句', () => {
    assert.deepEqual(cycleNarration({ ...pt(), narration_candidates: undefined }, 1), { index: -1, text: '甲' });
    assert.deepEqual(cycleNarration({ ...pt(), narration_candidates: [] }, -1), { index: -1, text: '甲' });
  });

  it('msFromRatio:比例×时长四舍五入', () => {
    assert.equal(msFromRatio(0.5, 60_000), 30_000);
    assert.equal(msFromRatio(0.25, 1_000), 250);
  });

  it('msFromRatio:越界收敛到 [0, durationMs],非法时长归 0', () => {
    assert.equal(msFromRatio(1.5, 60_000), 60_000);
    assert.equal(msFromRatio(-0.2, 60_000), 0);
    assert.equal(msFromRatio(0.5, 0), 0);
    assert.equal(msFromRatio(0.5, -5), 0);
  });

  it('DEFAULT_MANUAL_SPAN_MS:手动 span 高光 4s / 钩子 3s(v6 原型)', () => {
    assert.deepEqual(DEFAULT_MANUAL_SPAN_MS, { highlight: 4_000, hook: 3_000 });
  });
});

describe('createPointSync 乐观同步(Review Focus 1)', () => {
  it('update:调用序列仅 aiPointsUpsert,整份覆盖接口零调用;提交体保留原字段(F1)', async () => {
    const { client, calls } = makeClient();
    const { port, snapshot, toasts } = makePort([pt()]);
    const sync = createPointSync(client, port);
    const ok = await sync.update('p1', { start_ms: 7_777, end_ms: 8_888, assigned_narration: '乙' });
    assert.equal(ok, true);
    assert.deepEqual(calls.map((c) => c.method), ['aiPointsUpsert']);
    assert.ok(!calls.some((c) => c.method === FORBIDDEN), '整份覆盖接口禁止出现在调用序列');
    const body = calls[0].args[0] as AiPoint;
    assert.equal(body.point_id, 'p1');
    assert.equal(body.start_ms, 7_777);
    assert.equal(body.assigned_narration, '乙');
    // F1 透传走查:未被修改的字段原样保留在提交体
    assert.equal(body.tag, '剧情');
    assert.equal(body.content, '原始内容');
    assert.deepEqual(body.narration_candidates, ['甲', '乙', '丙']);
    assert.equal(body.end_point_reason, '情绪到位');
    assert.equal(body.hook_type, 'suspense');
    assert.equal(body.hook_score, 82);
    assert.equal(body.score, 80);
    assert.equal(body.source, 'ai');
    assert.equal(snapshot()[0].start_ms, 7_777);
    assert.equal(toasts.length, 0);
  });

  it('update:IPC 失败回滚 + toast,调用序列仍无整份覆盖', async () => {
    const { client, calls } = makeClient({ upsert: 'fail' });
    const { port, snapshot, toasts } = makePort([pt()]);
    const sync = createPointSync(client, port);
    const ok = await sync.update('p1', { start_ms: 7_777 });
    assert.equal(ok, false);
    assert.deepEqual(snapshot(), [pt()]);
    assert.equal(toasts.length, 1);
    assert.match(toasts[0], /失败/);
    assert.ok(!calls.some((c) => c.method === FORBIDDEN));
  });

  it('update:点不存在不发 IPC,只 toast', async () => {
    const { client, calls } = makeClient();
    const { port, toasts } = makePort([pt()]);
    const sync = createPointSync(client, port);
    assert.equal(await sync.update('ghost', { start_ms: 1 }), false);
    assert.equal(calls.length, 0);
    assert.equal(toasts.length, 1);
  });

  it('add:乐观临时点,成功采纳服务端 point_id;point_id 缺省提交体不带 id', async () => {
    const { client, calls } = makeClient();
    const { port, snapshot } = makePort();
    const sync = createPointSync(client, port);
    const input = {
      episode: 1,
      sub_index: 0,
      start_ms: 500,
      end_ms: 4_500,
      type: 'highlight' as const,
      score: 0,
      description: '',
      tag: '手动高光',
      source: 'manual' as const,
    };
    const id = await sync.add(input);
    assert.equal(id, 'srv-1');
    assert.deepEqual(calls.map((c) => c.method), ['aiPointsUpsert']);
    assert.equal('point_id' in (calls[0].args[0] as object), false, '缺省 id 由主进程分配');
    assert.equal(snapshot().length, 1);
    assert.equal(snapshot()[0].point_id, 'srv-1');
    assert.equal(snapshot()[0].source, 'manual');
  });

  it('add:失败清掉临时点并回滚 + toast', async () => {
    const { client, calls } = makeClient({ upsert: 'fail' });
    const { port, snapshot, toasts } = makePort();
    const sync = createPointSync(client, port);
    const input = {
      episode: 1,
      sub_index: 0,
      start_ms: 500,
      end_ms: 4_500,
      type: 'hook' as const,
      score: 0,
      description: '',
      tag: '手动钩子',
      source: 'manual' as const,
    };
    const id = await sync.add(input);
    assert.equal(id, null);
    assert.equal(snapshot().length, 0);
    assert.equal(toasts.length, 1);
    assert.ok(!calls.some((c) => c.method === FORBIDDEN));
  });

  it('remove:成功走 aiPointsDelete 并采纳服务端列表', async () => {
    // mock 主进程侧同步持有这两点,删除后回传剩余列表
    const { client, calls } = makeClient({}, [pt(), pt({ point_id: 'p2' })]);
    const { port, snapshot, toasts } = makePort([pt(), pt({ point_id: 'p2' })]);
    const sync = createPointSync(client, port);
    assert.equal(await sync.remove('p1'), true);
    assert.deepEqual(calls.map((c) => c.method), ['aiPointsDelete']);
    assert.deepEqual(snapshot().map((p) => p.point_id), ['p2']);
    assert.equal(toasts.length, 0);
  });

  it('remove:失败回滚 + toast', async () => {
    const { client, calls } = makeClient({ remove: 'fail' });
    const { port, snapshot, toasts } = makePort([pt()]);
    const sync = createPointSync(client, port);
    assert.equal(await sync.remove('p1'), false);
    assert.deepEqual(snapshot(), [pt()]);
    assert.equal(toasts.length, 1);
    assert.ok(!calls.some((c) => c.method === FORBIDDEN));
  });
});

describe('store 点级态(P0-1)', () => {
  it('resetProjectState 清空点级字段', () => {
    useOneclickStore.setState({
      points: [pt()],
      activeEpisode: 3,
      markType: 'hook',
      selectedPointId: 'p1',
    });
    useOneclickStore.getState().resetProjectState();
    const s = useOneclickStore.getState();
    assert.deepEqual(s.points, []);
    assert.equal(s.activeEpisode, 0);
    assert.equal(s.markType, 'highlight');
    assert.equal(s.selectedPointId, '');
  });

  it('setActiveEpisode 切集清空选中,不改 markType', () => {
    useOneclickStore.setState({ activeEpisode: 1, selectedPointId: 'p1', markType: 'hook' });
    useOneclickStore.getState().setActiveEpisode(2);
    const s = useOneclickStore.getState();
    assert.equal(s.activeEpisode, 2);
    assert.equal(s.selectedPointId, '');
    assert.equal(s.markType, 'hook');
    useOneclickStore.getState().resetProjectState();
  });
});

describe('pointEditGuardMessage 生成锁(评审 round1)', () => {
  it('演示集拦截,文案与既有口径一致', () => {
    assert.equal(
      pointEditGuardMessage({ demoId: 'demo-1', analyzing: false, runPhase: 'idle' }),
      '演示数据,不参与打点',
    );
  });

  it('识别中与合成中拦截,done/error/idle 放行', () => {
    assert.equal(
      pointEditGuardMessage({ demoId: '', analyzing: true, runPhase: 'idle' }),
      '生成中,暂不能打点',
    );
    assert.equal(
      pointEditGuardMessage({ demoId: '', analyzing: false, runPhase: 'running' }),
      '生成中,暂不能打点',
    );
    assert.equal(pointEditGuardMessage({ demoId: '', analyzing: false, runPhase: 'done' }), null);
    assert.equal(pointEditGuardMessage({ demoId: '', analyzing: false, runPhase: 'error' }), null);
    assert.equal(pointEditGuardMessage({ demoId: '', analyzing: false, runPhase: 'idle' }), null);
  });

  it('演示集优先于生成中(演示文案先命中)', () => {
    assert.equal(
      pointEditGuardMessage({ demoId: 'demo-1', analyzing: true, runPhase: 'running' }),
      '演示数据,不参与打点',
    );
  });
});

describe('store endingFiles(评审 round1)', () => {
  it('setEndingFiles 写入,resetProjectState 回填空列表', () => {
    useOneclickStore.getState().setEndingFiles(['a.mp4']);
    assert.deepEqual(useOneclickStore.getState().endingFiles, ['a.mp4']);
    useOneclickStore.getState().setEndingFiles(['b.mp4', 'c.mp4']);
    assert.deepEqual(useOneclickStore.getState().endingFiles, ['b.mp4', 'c.mp4']);
    useOneclickStore.getState().resetProjectState();
    assert.deepEqual(useOneclickStore.getState().endingFiles, []);
  });
});
