/**
 * 交付纯逻辑(v3.1 Task 9):只导出勾选且排序后的真实组合,失败阻断,成功可精确追溯。
 *
 * 三条硬规矩:
 * 1. 未勾选/未体检/体检有失败 → 不给运行,不造"已通过";
 * 2. draft/mp4/both 只是把用户的出口选择翻成真实产线参数,不在这里决定真假;
 * 3. manifest 只在成功后按 projectId 落盘,comboId 必须能唯一定位,否则不写。
 */

/** 交付出口:draft=只出剪映草稿,mp4=直出 MP4,both=草稿 + MP4 */
export type DeliveryMode = 'draft' | 'mp4' | 'both';

export const DELIVERY_MODES: ReadonlyArray<{ value: DeliveryMode; label: string; hint: string }> = [
  { value: 'draft', label: '剪映草稿', hint: '在剪映里继续精修' },
  { value: 'mp4', label: '成片 MP4', hint: '直接拿到无字幕干净画面' },
  { value: 'both', label: '草稿 + MP4', hint: '两者都要' },
];

/** 体检项在界面上的稳定 id:失败项要能定位回这里 */
export interface DeliveryCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  /** 缺数据未判定(不是失败,但也不算通过) */
  unrun?: boolean;
}

export interface DeliveryReport {
  runState: 'not-run' | 'ready';
  items: DeliveryCheck[];
}

/**
 * 体检门禁:not-run / 没有项 / 有 fail / 有空项 → blocked。
 * reasons 是给人看的具体原因,不是"未通过"三个字。
 */
export function deliveryGate(report: DeliveryReport | null): {
  blocked: boolean;
  reasons: string[];
} {
  if (!report) return { blocked: true, reasons: ['还没做交付体检'] };
  if (report.runState === 'not-run') {
    return { blocked: true, reasons: ['产线还没跑过,体检项都还没判定'] };
  }
  const items = Array.isArray(report.items) ? report.items : [];
  if (items.length === 0) return { blocked: true, reasons: ['体检没有返回任何项目'] };
  const failed = items.filter((item) => item.status === 'fail');
  const missing = items.filter((item) => item.status !== 'pass');
  const reasons: string[] = [];
  if (failed.length > 0) {
    reasons.push(`${failed.length} 项体检失败:${failed.map((item) => item.label).join('、')}`);
  }
  if (missing.length > 0 && failed.length === 0) {
    reasons.push(`${missing.length} 项体检未通过(警告或未判定)`);
  }
  return { blocked: reasons.length > 0, reasons };
}

/** 失败项置顶、其余保持后端顺序;不改入参 */
export function orderedChecks(items: DeliveryCheck[]): DeliveryCheck[] {
  const fail = items.filter((item) => item.status === 'fail');
  const rest = items.filter((item) => item.status !== 'fail');
  return [...fail, ...rest];
}

export interface DeliveryCombo {
  no: number;
  startMs: number;
  endMs: number;
  startEpisode?: number;
  endEpisode?: number;
  pointId?: string;
  endType?: string;
}

export interface DeliverySelection {
  /** 预估组合全量(网格来源) */
  combos: DeliveryCombo[];
  /** 勾选序号 */
  selection: number[];
  /** 网格展示顺序;缺省/空数组 = 按预估序号补序 */
  order?: number[];
}

/**
 * 勾选集 → 实际交付序列:按 order 排序,只留勾选的,序号重复只算一次。
 * 空选择返回空数组(调用方据此拒绝运行,不静默出全部)。
 */
export function deliveryRows<T extends DeliveryCombo>(input: {
  combos: T[];
  selection: number[];
  order?: number[];
}): T[] {
  const picked = new Set(input.selection);
  if (picked.size === 0) return [];
  const byNo = new Map<number, T>();
  for (const combo of input.combos) {
    if (picked.has(combo.no) && !byNo.has(combo.no)) byNo.set(combo.no, combo);
  }
  const ordered: T[] = [];
  const seen = new Set<number>();
  for (const no of Array.isArray(input.order) ? input.order : []) {
    const row = byNo.get(no);
    if (!row || seen.has(no)) continue;
    seen.add(no);
    ordered.push(row);
  }
  // order 没覆盖到的勾选项按预估序补尾:不静默丢条
  for (const no of [...byNo.keys()].sort((a, b) => a - b)) {
    if (!seen.has(no)) ordered.push(byNo.get(no) as T);
  }
  return ordered;
}

/** 出口 → 产线参数:mp4/both 才开 renderMp4,draft 明确关闭 */
export function deliverySpecPatch(mode: DeliveryMode): {
  renderMp4: boolean;
  syncMp4Dir: boolean;
} {
  const renderMp4 = mode === 'mp4' || mode === 'both';
  return { renderMp4, syncMp4Dir: renderMp4 };
}

export interface DeliveryRunPlan {
  ok: boolean;
  reasons: string[];
  specPatch: { renderMp4: boolean; syncMp4Dir: boolean };
  rows: DeliveryCombo[];
}

/** 运行前总闸:没勾选 / 体检未过 → ok:false,reasons 写清到底卡在哪 */
export function planDeliveryRun(
  input: DeliverySelection,
  report: DeliveryReport | null,
  mode: DeliveryMode,
): DeliveryRunPlan {
  const gate = deliveryGate(report);
  const rows = deliveryRows(input);
  const reasons = [...gate.reasons];
  if (rows.length === 0) reasons.unshift('还没勾选要交付的组合');
  return {
    ok: reasons.length === 0,
    reasons,
    specPatch: deliverySpecPatch(mode),
    rows,
  };
}

/** 真实产物:只读取产线回的 drafts/mp4Files,不补造 */
export type DeliveryArtifactKind = 'draft' | 'mp4';

export interface DeliveryArtifact {
  kind: DeliveryArtifactKind;
  path: string;
  label: string;
}

export interface DeliveryOutcome {
  ok: boolean;
  /** 失败/部分成功的真实原因 */
  error?: string;
  canceled?: boolean;
  artifacts: DeliveryArtifact[];
  /** 真实条数:草稿数与 MP4 数,分别如实,不互相顶替 */
  counts: { drafts: number; mp4: number };
  warnings: string[];
  /** draft=草稿都好了但没要 MP4;mp4=要的 MP4 没齐;both=两样都要齐 */
  complete: boolean;
  /** 草稿名:产线回填优先,未回填才用 spec 名 */
  draftName: string;
}

/**
 * 产线结果 → 交付结果。
 * mp4 模式下 MP4 没出来(渲染失败被降级为 warning)不算成功,这是真实的"部分成功"。
 */
export function summarizeDelivery(
  result:
    | {
        ok?: boolean;
        error?: string;
        canceled?: boolean;
        draftPath?: string;
        mp4Files?: string[];
        warnings?: string[];
        [key: string]: unknown;
      }
    | null,
  input: { mode: DeliveryMode; draftName: string },
): DeliveryOutcome {
  const empty: DeliveryOutcome = {
    ok: false,
    artifacts: [],
    counts: { drafts: 0, mp4: 0 },
    warnings: [],
    complete: false,
    draftName: input.draftName,
  };
  if (!result) {
    return { ...empty, error: '产线没有返回结果' };
  }
  const warnings = Array.isArray(result.warnings)
    ? result.warnings.filter((item): item is string => typeof item === 'string')
    : [];
  if (result.canceled) {
    return { ...empty, canceled: true, error: '导出已取消', warnings };
  }
  if (result.ok !== true) {
    return {
      ...empty,
      error: typeof result.error === 'string' && result.error.trim() ? result.error : '产线返回失败但没有给出原因',
      warnings,
    };
  }
  const draftPath = typeof result.draftPath === 'string' ? result.draftPath.trim() : '';
  const mp4Files = Array.isArray(result.mp4Files)
    ? result.mp4Files.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : [];
  const drafts: DeliveryArtifact[] = draftPath
    ? [{ kind: 'draft', path: draftPath, label: '剪映草稿' }]
    : [];
  const mp4s: DeliveryArtifact[] = mp4Files.map((path) => ({
    kind: 'mp4',
    path,
    label: '成片 MP4',
  }));
  const counts = { drafts: drafts.length, mp4: mp4s.length };
  const needDraft = input.mode === 'draft' || input.mode === 'both';
  const needMp4 = input.mode === 'mp4' || input.mode === 'both';
  const complete = (!needDraft || counts.drafts > 0) && (!needMp4 || counts.mp4 > 0);
  const draftName =
    typeof result.draftName === 'string' && result.draftName.trim() ? result.draftName.trim() : input.draftName;
  return {
    ok: complete,
    ...(complete ? {} : { error: needMp4 && counts.mp4 === 0 ? '要了 MP4 但没有成片产出' : '要了草稿但没有草稿产出' }),
    artifacts: [...drafts, ...mp4s],
    counts,
    warnings,
    complete,
    draftName,
  };
}

/** 交付 manifest:复盘精确关联的唯一凭据 */
export interface DeliveryManifest {
  projectId: string;
  draftName: string;
  draftPath: string;
  pointIds: string[];
  exportedAt: string;
  mode: DeliveryMode;
  combos: number;
  /** 每条交付组合的 hookType;缺真实钩子类型时为空数组,不猜 */
  hookTypes: string[];
  /** comboId 能唯一定位时的编号;无法唯一确定就不写 */
  comboIds: number[];
}

export interface ManifestInput {
  projectId: string;
  outcome: DeliveryOutcome;
  rows: DeliveryCombo[];
  exportedAt: string;
  mode: DeliveryMode;
}

/**
 * 只把这次真实交付出去的范围写进 manifest:
 * - 失败/部分成功 → 不写(返回 null),复盘不该看到没出包的东西;
 * - rows 为空 → 不写,不凭 draftName 猜组合;
 * - pointIds 只收真实存在的 pointId,去重保序。
 */
export function buildManifest(input: ManifestInput): DeliveryManifest | null {
  if (!input.outcome.ok || !input.outcome.complete) return null;
  const projectId = input.projectId.trim();
  if (!projectId) return null;
  const rows = input.rows.filter((row) => Number.isFinite(row.no));
  if (rows.length === 0) return null;
  const pointIds: string[] = [];
  for (const row of rows) {
    const id = typeof row.pointId === 'string' ? row.pointId.trim() : '';
    if (id && !pointIds.includes(id)) pointIds.push(id);
  }
  const hookTypes: string[] = [];
  for (const row of rows) {
    const type = typeof row.endType === 'string' ? row.endType.trim() : '';
    if (type && !hookTypes.includes(type)) hookTypes.push(type);
  }
  const draftArtifact = input.outcome.artifacts.find((item) => item.kind === 'draft');
  return {
    projectId,
    draftName: input.outcome.draftName,
    draftPath: draftArtifact?.path ?? '',
    pointIds,
    exportedAt: input.exportedAt,
    mode: input.mode,
    combos: rows.length,
    hookTypes,
    comboIds: rows.map((row) => row.no),
  };
}

export type DeliveryManifestStore = Record<string, DeliveryManifest>;

/** 读 manifest:坏 JSON/非对象/条目不合法 → 空表,界面显示"没有交付记录"而不是崩 */
export function parseManifests(value: unknown): DeliveryManifestStore {
  if (typeof value === 'string') {
    try {
      return parseManifests(JSON.parse(value) as unknown);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const store: DeliveryManifestStore = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const projectId = typeof record.projectId === 'string' ? record.projectId : '';
    const draftName = typeof record.draftName === 'string' ? record.draftName : '';
    if (!projectId || !draftName) continue;
    store[key] = {
      projectId,
      draftName,
      draftPath: typeof record.draftPath === 'string' ? record.draftPath : '',
      pointIds: Array.isArray(record.pointIds)
        ? record.pointIds.filter((id): id is string => typeof id === 'string')
        : [],
      exportedAt: typeof record.exportedAt === 'string' ? record.exportedAt : '',
      mode: record.mode === 'mp4' || record.mode === 'both' ? record.mode : 'draft',
      combos: typeof record.combos === 'number' && Number.isFinite(record.combos) ? record.combos : 0,
      hookTypes: Array.isArray(record.hookTypes)
        ? record.hookTypes.filter((type): type is string => typeof type === 'string')
        : [],
      comboIds: Array.isArray(record.comboIds)
        ? record.comboIds.filter((no): no is number => typeof no === 'number' && Number.isFinite(no))
        : [],
    };
  }
  return store;
}

/** 写 manifest:同 projectId 覆盖(项目只保留最近一次成功交付),不改入参 */
export function withManifest(
  store: DeliveryManifestStore,
  manifest: DeliveryManifest | null,
): DeliveryManifestStore {
  if (!manifest) return store;
  return { ...store, [manifest.projectId]: manifest };
}