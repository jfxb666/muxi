/**
 * oneclick 点级工作集纯函数与乐观同步器(Task 4):时间轴 / 点详情的所有点级改动
 * 都走「本地乐观落库 → aiPointsUpsert/aiPointsDelete 点级 IPC → 失败回滚 + toast」。
 * 整份覆盖接口(主进程 setAiPoints)禁止在新代码出现(计划 Review Focus 1):
 * 本文件只封装这两个点级 IPC,测试用探针钉死调用序列。
 */
import type { AiPoint, AiPointsDeleteResult, AiPointsUpsertResult } from '../desktop/bridge';

/** 打点撤销条目:upsert 记改动前的点(新增时 prev=null),delete 记被删的点。
 *  类型住在纯函数层(本文件),store 引用之——避免 store↔points 循环 import */
export type PointUndoEntry =
  | { kind: 'upsert'; pointId: string; prev: AiPoint | null }
  | { kind: 'delete'; pointId: string; prev: AiPoint };

/** 手动加点的默认 span(v6 原型:高光 4s / 钩子 3s) */
export const DEFAULT_MANUAL_SPAN_MS: Record<AiPoint['type'], number> = {
  highlight: 4_000,
  hook: 3_000,
};

/** 点级乐观更新:同 point_id 原位覆盖(不重复),新点追加;纯函数,不改入参 */
export function applyPointUpsert(points: AiPoint[], point: AiPoint): AiPoint[] {
  const idx = points.findIndex((p) => p.point_id === point.point_id);
  if (idx < 0) return [...points, point];
  return points.map((p, i) => (i === idx ? point : p));
}

/** 点级乐观删除:按 point_id 移除;纯函数,不改入参 */
export function applyPointRemove(points: AiPoint[], pointId: string): AiPoint[] {
  return points.filter((p) => p.point_id !== pointId);
}

/**
 * 旁白轮换(dir 1=下一句 / -1=上一句):在 narration_candidates 内循环,
 * 结果作为 assigned_narration 的写入值返回。无候选时 index=-1、text=当前句。
 * assigned 是候选外的自定义句:正向从头取,反向从末尾取。
 */
export function cycleNarration(
  point: Pick<AiPoint, 'narration_candidates' | 'assigned_narration'>,
  dir: 1 | -1,
): { index: number; text: string } {
  const candidates = point.narration_candidates ?? [];
  const assigned = point.assigned_narration ?? '';
  if (candidates.length === 0) return { index: -1, text: assigned };
  const current = candidates.indexOf(assigned);
  if (current < 0) {
    return dir === 1
      ? { index: 0, text: candidates[0] }
      : { index: candidates.length - 1, text: candidates[candidates.length - 1] };
  }
  const next = (current + dir + candidates.length) % candidates.length;
  return { index: next, text: candidates[next] };
}

/** 时间轴比例(0~1)→ 毫秒;越界收敛到 [0, durationMs],非法时长归 0 */
export function msFromRatio(ratio: number, durationMs: number): number {
  if (!Number.isFinite(ratio) || !Number.isFinite(durationMs) || durationMs <= 0) return 0;
  const ms = Math.round(ratio * durationMs);
  if (ms < 0) return 0;
  return ms > durationMs ? durationMs : ms;
}

/**
 * 打点编辑生成锁(评审 round1):演示集或识别/合成进行中冻结点级编辑,
 * 返回拦截 toast 文案;null = 放行。marker-timeline 与 point-detail 共用,
 * 「桌面端不可用」分支依赖各宿主自己的 sync 实例,留在宿主侧判断。
 */
export interface PointEditGateState {
  demoId: string;
  analyzing: boolean;
  runPhase: string;
}

export function pointEditGuardMessage(state: PointEditGateState): string | null {
  if (state.demoId) return '演示数据,不参与打点';
  if (state.analyzing || state.runPhase === 'running') return '生成中,暂不能打点';
  return null;
}

/** 点级 IPC 客户端窄接口:desktop 桥的结构子集,测试可注入 mock */
export interface PointSyncClient {
  aiPointsUpsert(point: Partial<AiPoint>): Promise<AiPointsUpsertResult>;
  aiPointsDelete(pointId: string): Promise<AiPointsDeleteResult>;
}

/** 乐观同步的宿主端口:store 点列表 + 用户提示;pushUndo 可选(测试/mock 可不传) */
export interface PointSyncPort {
  getPoints(): AiPoint[];
  setPoints(points: AiPoint[]): void;
  toast(message: string): void;
  /** 改动成功后入撤销栈;不传则不留撤销步 */
  pushUndo?(entry: PointUndoEntry): void;
}

export interface PointSync {
  /** 新增:先落临时点(乐观),IPC 成功后采纳主进程回传列表;返回生效 point_id(失败 null) */
  add(input: Omit<AiPoint, 'point_id'> & { point_id?: string }): Promise<string | null>;
  /** 局部更新:提交体 = 原点整体 + 补丁(保留全部原字段,F1 透传);失败回滚 */
  update(pointId: string, patch: Partial<Omit<AiPoint, 'point_id'>>): Promise<boolean>;
  /** 删除:乐观移除,失败回滚 */
  remove(pointId: string): Promise<boolean>;
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * 创建点级乐观同步器:所有改动只经 aiPointsUpsert / aiPointsDelete,
 * 任何 IPC 失败都回滚到改动前快照并 toast;调用序列永不出现整份覆盖接口。
 * 成功的 add/update/remove 都向 port.pushUndo 留一步撤销(失败回滚不入栈)。
 */
export function createPointSync(client: PointSyncClient, port: PointSyncPort): PointSync {
  let tempSeq = 0;
  const pushUndo = port.pushUndo;

  const rollback = (snapshot: AiPoint[], action: string, error: unknown): false => {
    port.setPoints(snapshot);
    port.toast(`${action}失败:${errorText(error)}`);
    return false;
  };

  return {
    async add(input) {
      const snapshot = port.getPoints();
      const tempId = `temp-${++tempSeq}`;
      port.setPoints(applyPointUpsert(snapshot, { ...input, point_id: input.point_id ?? tempId }));
      try {
        const body: Partial<AiPoint> = { ...input };
        if (!body.point_id) delete body.point_id; // 缺省 id 由主进程分配
        const result = await client.aiPointsUpsert(body);
        if (!result.ok) {
          rollback(snapshot, '保存打点', result.error ?? '未知错误');
          return null;
        }
        if (result.points) port.setPoints(result.points);
        const effectiveId = result.pointId ?? input.point_id ?? tempId;
        pushUndo?.({ kind: 'upsert', pointId: effectiveId, prev: null });
        return effectiveId;
      } catch (error) {
        rollback(snapshot, '保存打点', error);
        return null;
      }
    },
    async update(pointId, patch) {
      const snapshot = port.getPoints();
      const original = snapshot.find((p) => p.point_id === pointId);
      if (!original) {
        port.toast('打点不存在,请刷新后重试');
        return false;
      }
      const body: AiPoint = { ...original, ...patch, point_id: pointId };
      port.setPoints(applyPointUpsert(snapshot, body));
      try {
        const result = await client.aiPointsUpsert(body);
        if (!result.ok) return rollback(snapshot, '保存打点', result.error ?? '未知错误');
        if (result.points) port.setPoints(result.points);
        pushUndo?.({ kind: 'upsert', pointId, prev: original });
        return true;
      } catch (error) {
        return rollback(snapshot, '保存打点', error);
      }
    },
    async remove(pointId) {
      const snapshot = port.getPoints();
      const removed = snapshot.find((p) => p.point_id === pointId) ?? null;
      port.setPoints(applyPointRemove(snapshot, pointId));
      try {
        const result = await client.aiPointsDelete(pointId);
        if (!result.ok) return rollback(snapshot, '删除打点', result.error ?? '未知错误');
        if (result.points) port.setPoints(result.points);
        if (removed) pushUndo?.({ kind: 'delete', pointId, prev: removed });
        return true;
      } catch (error) {
        return rollback(snapshot, '删除打点', error);
      }
    },
  };
}
