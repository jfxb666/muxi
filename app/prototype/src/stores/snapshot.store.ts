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

const INITIAL_VERSIONS: CutTableVersion[] = [
  { id: 'v-p1-1', projectId: 'p-001', label: 'v1', createdAt: '2026-10-28 14:02', cutsCount: 15, note: '首版切点，片尾按顺序均分' },
  { id: 'v-p1-2', projectId: 'p-001', label: 'v2', createdAt: '2026-11-01 09:31', cutsCount: 15, note: 'T06 结尾改为半句前 1 句' },
  { id: 'v-p1-3', projectId: 'p-001', label: 'v3', createdAt: '2026-11-05 16:44', cutsCount: 15, note: 'T13 声画失步，起点后移 0.4s' },
  { id: 'v-p2-1', projectId: 'p-002', label: 'v1', createdAt: '2026-10-12 11:20', cutsCount: 15, note: '首版切点' },
  { id: 'v-p2-2', projectId: 'p-002', label: 'v2', createdAt: '2026-10-20 15:05', cutsCount: 15, note: '结尾唯一性重排' },
  { id: 'v-p2-3', projectId: 'p-002', label: 'v3', createdAt: '2026-10-26 10:12', cutsCount: 15, note: '片尾 2 留边' },
  { id: 'v-p2-4', projectId: 'p-002', label: 'v4', createdAt: '2026-10-30 17:40', cutsCount: 15, note: 'T04 落点前移' },
  { id: 'v-p2-5', projectId: 'p-002', label: 'v5', createdAt: '2026-11-03 09:08', cutsCount: 15, note: '交付版' },
  { id: 'v-p3-1', projectId: 'p-003', label: 'v1', createdAt: '2026-11-04 13:10', cutsCount: 0, note: '尚未排片' },
];

const INITIAL_SNAPSHOTS: DraftSnapshot[] = [
  {
    id: 's-1',
    projectId: 'p-001',
    versionId: 'v-p1-2',
    versionLabel: 'v2',
    createdAt: '2026-11-01 09:36',
    cutsCount: 15,
    plainPath: 'D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\夜色沉溺_v2\\draft_content.json',
    tablePath: 'D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\夜色沉溺_v2\\cut-table.csv',
    reportPath: 'D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\夜色沉溺_v2\\build-report.json',
    state: '已保存（密文）',
    report: { cuts: 15, endingUnique: '15/15', reuse: '1.0×', totalDuration: '58:04', conflicts: '0 阻断 / 2 提示' },
  },
  {
    id: 's-2',
    projectId: 'p-001',
    versionId: 'v-p1-3',
    versionLabel: 'v3',
    createdAt: '2026-11-05 16:51',
    cutsCount: 15,
    plainPath: 'D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\夜色沉溺_v3\\draft_content.json',
    tablePath: 'D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\夜色沉溺_v3\\cut-table.csv',
    reportPath: 'D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\夜色沉溺_v3\\build-report.json',
    state: '明文',
    report: { cuts: 15, endingUnique: '15/15', reuse: '1.0×', totalDuration: '58:04', conflicts: '0 阻断 / 1 提示（T13 声画）' },
  },
  {
    id: 's-3',
    projectId: 'p-002',
    versionId: 'v-p2-5',
    versionLabel: 'v5',
    createdAt: '2026-11-03 09:15',
    cutsCount: 15,
    plainPath: 'D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\她比星光璀璨_v5\\draft_content.json',
    tablePath: 'D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\她比星光璀璨_v5\\cut-table.csv',
    reportPath: 'D:\\JianYingPro\\Projects\\Drafts\\_snapshots\\她比星光璀璨_v5\\build-report.json',
    state: '已保存（密文）',
    report: { cuts: 15, endingUnique: '15/15', reuse: '1.0×', totalDuration: '57:22', conflicts: '0 阻断 / 0 提示' },
  },
];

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
