import { create } from 'zustand';
import { desktop } from '../desktop/bridge';
import type { PipelineSnapshot, SnapshotFile } from '../desktop/bridge';

/**
 * 快照 store：真实读取桌面主进程扫描的产线快照（desktop:pipeline-snapshots），
 * 渲染层不造任何演示数据。三态由字段如实表达：
 * - loading=true：正在读取
 * - error 非空：桥接调用抛异常（带可执行下一步）
 * - emptyReason 非空：主进程如实返回 ok:false（没跑过产线 / 本次产线没产出快照）
 */
export interface SnapshotStoreState {
  /** 最近一次产线 workDir 下真实落盘的草稿快照（mtime 倒序，新快照在前） */
  snapshots: PipelineSnapshot[];
  /** 整次产线共用的切点表 snapshot/plan.tsv；缺失为 null */
  plan: SnapshotFile | null;
  /** 快照所在产线工作目录（主进程返回；空串 = 未知） */
  workDir: string;
  /** 正在读取 */
  loading: boolean;
  /** 桥接调用失败的错误信息；空串 = 无错误 */
  error: string;
  /** 主进程如实返回的空态原因；空串 = 有产物 */
  emptyReason: string;
  /** 部分文件/目录读取失败的主进程如实记录（不中断整轮扫描） */
  missing: string[];
  /** 从主进程拉取真实快照（快照面板打开时调用） */
  refresh: () => Promise<void>;
}

const errText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

export const useSnapshotStore = create<SnapshotStoreState>((set, get) => ({
  snapshots: [],
  plan: null,
  workDir: '',
  loading: false,
  error: '',
  emptyReason: '',
  missing: [],

  refresh: async () => {
    if (!desktop?.pipelineSnapshots) {
      // 浏览器直开：没有桌面桥，保持空态，不构造任何数据
      set({
        snapshots: [],
        plan: null,
        workDir: '',
        loading: false,
        error: '',
        missing: [],
        emptyReason: '浏览器预览：快照由桌面主进程扫描，请在 Electron 桌面应用中打开',
      });
      return;
    }
    if (get().loading) return;
    set({ loading: true, error: '' });
    try {
      const result = await desktop.pipelineSnapshots();
      set({
        snapshots: result.items,
        plan: result.plan,
        workDir: result.workDir,
        missing: result.missing,
        loading: false,
        error: '',
        emptyReason: result.ok ? '' : result.reason || '尚未运行分析或本次分析未产出快照',
      });
    } catch (err) {
      set({
        loading: false,
        error: `读取快照失败：${errText(err)}。请重试或重启桌面应用。`,
      });
    }
  },
}));
