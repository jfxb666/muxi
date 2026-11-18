import type {
  DesktopPipelineSpec,
  TaskProgressEvent,
} from '../desktop/bridge';

/** 生成进度五阶段(探测 → OCR → AI 标记 → 组合 → 建稿) */
export type OneclickRunStage = 'probe' | 'ocr' | 'ai' | 'plan' | 'draft';

/**
 * 命名 token → 渲染值;{序号} 按条内序号(1 起,两位补零),
 * {日期}/{时分秒} 整批取同一时刻,{素材名称}/{漫剧名} 取各条素材名。
 */
const NAMING_TOKENS = ['序号', '日期', '时分秒', '素材名称', '漫剧名'] as const;

const pad2 = (n: number) => String(n).padStart(2, '0');

const stampParts = (now: Date) => ({
  date: `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`,
  hms: `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`,
});

/**
 * 按命名模板逐条渲染作品名。
 *
 * seen 传 ReadonlySet<string> = 开启去重:撞已用名或批内同名时追加 -0N 后缀;
 * 传 null = 不去重,同名照常产出(与「自动解决命名重复」开关一一对应)。
 * 返回名不带扩展名,展示层自行拼 .draft。
 */
export function applyNamingToken(
  template: string,
  titles: string[],
  seen: ReadonlySet<string> | null,
): string[] {
  const { date, hms } = stampParts(new Date());
  const used = seen ? new Set(seen) : null;
  return titles.map((title, index) => {
    let name = template.replace(/\{([^{}]+)\}/g, (raw, token: string) => {
      switch (token) {
        case '序号':
          return pad2(index + 1);
        case '日期':
          return date;
        case '时分秒':
          return hms;
        case '素材名称':
        case '漫剧名':
          return titles[index] ?? '';
        default:
          return raw;
      }
    });
    if (!used) return name;
    if (used.has(name)) {
      let n = 1;
      let candidate = `${name}-${pad2(n)}`;
      while (used.has(candidate)) {
        n += 1;
        candidate = `${name}-${pad2(n)}`;
      }
      name = candidate;
    }
    used.add(name);
    return name;
  });
}

/** 产线子任务 → 五阶段归一表;键与 run_pipeline emit 的 task 名一致 */
const PIPELINE_TASK_STAGE: Record<string, OneclickRunStage> = {
  probe: 'probe',
  ocr: 'ocr',
  merge: 'ocr',
  ai: 'ai',
  plan: 'plan',
  validate: 'plan',
  draft: 'draft',
  verify: 'draft',
  snapshot: 'draft',
  template: 'draft',
  legacy: 'draft',
};

/** 产线进度事件 → 五阶段;非产线事件或未知子任务返回 null(界面保持原阶段) */
export function stageFromProgress(
  ev: Pick<TaskProgressEvent, 'task' | 'pipelineTask'>,
): OneclickRunStage | null {
  if (ev.task !== 'pipeline') return null;
  const raw =
    typeof ev.pipelineTask === 'string' ? ev.pipelineTask.trim().toLowerCase() : '';
  return PIPELINE_TASK_STAGE[raw] ?? null;
}

/** composeSelectionToSpec 的输入:勾选集 + 命名配置 + 工程标识 */
export interface ComposeSpecInput {
  materialDir: string;
  projectName: string;
  /** 作品名称模板,可含命名 token;空白回落 projectName */
  exportName: string;
  /** 「自动解决命名重复」开关 */
  nameDedupe: boolean;
  /** 草稿库已占用名(去重避让来源) */
  usedDraftNames: string[];
  /** 勾选的预估组合序号(combo.no) */
  selection: number[];
  /** 预估组合全量(按勾选序号挑选随 spec 下发;产线按其 start/end 出片) */
  combos?: Array<{
    no: number;
    startMs: number;
    endMs: number;
    startEpisode?: number;
    endEpisode?: number;
  }>;
  /** 用户拖拽后的组合序(combo.no 列表);给了则 combos 输出按该序重排,顺序即产出顺序 */
  order?: number[];
}

/** 基础名上限,与导入页 pipelineRun 的 draftName 截断口径一致 */
const DRAFT_NAME_MAX = 40;

/**
 * 勾选集 → DesktopPipelineSpec:timelineCount/customQuantity 落勾选条数,
 * draftName 取命名预览第一条(与界面三条预览同源,落地名与预览一致)。
 * customQuantity 走 spec 索引签名;主进程参数中心会以已保存配置覆盖同键,
 * 勾选数真正到达产线由 GenerateBar 在 run 前经 setProjectConfig 同步。
 */
/** 命名预览(三条):与 composeSelectionToSpec 的 draftName 同一推导,供导出区实时展示 */
export function namingPreviews(input: ComposeSpecInput): string[] {
  const base =
    (input.projectName.trim() || '未命名作品').slice(0, DRAFT_NAME_MAX);
  const template = input.exportName.trim() || base;
  const seen = input.nameDedupe ? new Set(input.usedDraftNames) : null;
  return applyNamingToken(template, [base, base, base], seen);
}

export function composeSelectionToSpec(input: ComposeSpecInput): DesktopPipelineSpec {
  const picked = [...new Set(input.selection)];
  const previews = namingPreviews(input);
  // 勾选组合随 spec 下发:产线以预览时的同一条 start/end 出片,避免二次重排跑偏
  const comboRows = (input.combos ?? [])
    .filter((combo) => picked.includes(combo.no))
    .map((combo) => ({
      no: combo.no,
      startMs: combo.startMs,
      endMs: combo.endMs,
      ...(Number.isFinite(combo.startEpisode) ? { startEpisode: combo.startEpisode } : {}),
      ...(Number.isFinite(combo.endEpisode) ? { endEpisode: combo.endEpisode } : {}),
    }));
  // 用户拖拽顺序进 spec:combos 数组行序即产出顺序。order 只在覆盖当前勾选集时生效,
  // 缺序号按组合序补尾(不静默丢条);order 缺省/为空保持预估序(旧行为)。
  let orderedRows = comboRows;
  if (input.order && input.order.length > 0) {
    const orderSet = new Set(input.order);
    const byNo = new Map(comboRows.map((row) => [row.no, row]));
    const head = input.order
      .filter((no) => byNo.has(no))
      .map((no) => byNo.get(no) as (typeof comboRows)[number]);
    const tail = comboRows.filter((row) => !orderSet.has(row.no));
    orderedRows = [...head, ...tail];
  }
  return {
    jobId: crypto.randomUUID(),
    draftName: previews[0] ?? '未命名作品',
    materialDir: input.materialDir,
    timelineCount: picked.length,
    customQuantity: picked.length,
    ...(orderedRows.length > 0 ? { combos: orderedRows } : {}),
  };
}
