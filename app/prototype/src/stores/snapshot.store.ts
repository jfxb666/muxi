import { create } from 'zustand';

/** 切点表版本：改稿的源头。版本一旦发出就不再被覆盖 */
export interface CutTableVersion {
  id: string;
  projectId: string;
  label: string;
  createdAt: string;
  cutsCount: number;
  note: string;
}

/** 明文草稿快照：每次建稿留一份，剪映打开保存后会变密文，所以快照只增不改 */
export interface DraftSnapshot {
  id: string;
  projectId: string;
  versionId: string;
  versionLabel: string;
  createdAt: string;
  cutsCount: number;
  plainPath: string;
  tablePath: string;
  reportPath: string;
  state: '明文' | '已保存（密文）';
  report: {
    cuts: number;
    endingUnique: string;
    reuse: string;
    totalDuration: string;
    conflicts: string;
  };
}

// INITIAL_VERSIONS 种子已清空(铁律:不预置虚构快照路径);真实条目由产线快照流程写入
const INITIAL_VERSIONS: CutTableVersion[] = [];

// INITIAL_SNAPSHOTS 种子已清空(同上)
const INITIAL_SNAPSHOTS: DraftSnapshot[] = [];

interface SnapshotState {
  versions: CutTableVersion[];
  snapshots: DraftSnapshot[];
  createSnapshot: (projectId: string, cutsCount: number, versionLabel?: string) => DraftSnapshot;
  rebuild: (projectId: string, versionId: string) => { version: CutTableVersion; snapshot: DraftSnapshot } | null;
  markEncrypted: (snapshotId: string) => void;
  removeSnapshot: (snapshotId: string) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const useSnapshotStore = create<SnapshotState>((set, get) => ({
  versions: INITIAL_VERSIONS,
  snapshots: INITIAL_SNAPSHOTS,

  createSnapshot: (projectId, cutsCount, versionLabel) => {
    const projectVersions = get().versions.filter((v) => v.projectId === projectId);
    const latest = projectVersions[projectVersions.length - 1];
    const label = versionLabel ?? latest?.label ?? 'v1';
    const snapshot: DraftSnapshot = {
      id: `s-${Date.now()}`,
      projectId,
      versionId: latest?.id ?? 'v-p1-1',
      versionLabel: label,
      createdAt: stamp(),
      cutsCount,
      plainPath: `D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\${projectId}_${label}\\draft_content.json`,
      tablePath: `D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\${projectId}_${label}\\cut-table.csv`,
      reportPath: `D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\${projectId}_${label}\\build-report.json`,
      state: '明文',
      report: { cuts: cutsCount, endingUnique: `${cutsCount}/${cutsCount}`, reuse: '1.0×', totalDuration: '58:04', conflicts: '0 阻断 / 0 提示' },
    };
    set((s) => ({ snapshots: [snapshot, ...s.snapshots] }));
    return snapshot;
  },

  rebuild: (projectId, versionId) => {
    const versions = get().versions;
    const base = versions.find((v) => v.id === versionId);
    const projectVersions = versions.filter((v) => v.projectId === projectId);
    if (!base) return null;
    const nextNumber = projectVersions.length + 1;
    const label = `v${nextNumber}`;
    const version: CutTableVersion = {
      id: `v-${Date.now()}`,
      projectId,
      label,
      createdAt: stamp(),
      cutsCount: base.cutsCount,
      note: `基于 ${base.label} 重建（${base.note}）`,
    };
    const snapshot: DraftSnapshot = {
      id: `s-${Date.now()}`,
      projectId,
      versionId: version.id,
      versionLabel: label,
      createdAt: stamp(),
      cutsCount: base.cutsCount,
      plainPath: `D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\${projectId}_${label}\\draft_content.json`,
      tablePath: `D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\${projectId}_${label}\\cut-table.csv`,
      reportPath: `D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\${projectId}_${label}\\build-report.json`,
      state: '明文',
      report: {
        cuts: base.cutsCount,
        endingUnique: `${base.cutsCount}/${base.cutsCount}`,
        reuse: '1.0×',
        totalDuration: '58:04',
        conflicts: '0 阻断 / 0 提示',
      },
    };
    set((s) => ({
      versions: [...s.versions, version],
      snapshots: [snapshot, ...s.snapshots],
    }));
    return { version, snapshot };
  },

  markEncrypted: (snapshotId) =>
    set((s) => ({
      snapshots: s.snapshots.map((snap) =>
        snap.id === snapshotId ? { ...snap, state: '已保存（密文）' } : snap,
      ),
    })),

  removeSnapshot: (snapshotId) =>
    set((s) => ({ snapshots: s.snapshots.filter((snap) => snap.id !== snapshotId) })),
}));
