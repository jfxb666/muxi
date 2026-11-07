/**
 * 切点换算纯函数:M1 产线产物(plan.tsv 全剧绝对秒 + offsets.json 各文件累计起点)
 * → 剪辑页/播放器用的 file@at 形态。
 *
 * 只依赖 desktop/bridge 的类型(类型擦除,无运行时依赖),可在 tsx --test 下直接测试。
 */
import type { OffsetsFile, PlanRow } from '../desktop/bridge';

/** 绝对秒 → 所在文件(集号)与文件内秒 */
export interface FileAt {
  file: number;
  at: number;
}

/**
 * plan.tsv 的 start/end 是全剧累计绝对秒;offsets.files[].start 是各文件累计起点。
 * 换算规则:取最后一个 start<=t 的文件,at = t - start。
 * - 空 files / t 非有限 / t 早于第一个文件起点 → null(不造数据)
 * - t 恰好落在文件边界时归属后一个文件(at = 0)
 * - t 超出总时长 → 归最后一个文件,at 可超出其时长(播放侧按文件尾截停)
 */
export function absToFileAt(t: number, files: OffsetsFile[]): FileAt | null {
  if (!Number.isFinite(t)) return null;
  const usable = files
    .map((f, i) => ({ f, i }))
    .filter((x) => x.f.start !== null && Number.isFinite(x.f.start as number))
    .sort((a, b) => (a.f.start as number) - (b.f.start as number) || a.i - b.i);
  if (usable.length === 0) return null;
  if (t < (usable[0].f.start as number)) return null;
  let hit = usable[0];
  for (const x of usable) {
    if ((x.f.start as number) <= t) hit = x;
    else break;
  }
  return { file: hit.f.n ?? hit.i + 1, at: t - (hit.f.start as number) };
}

/** 秒 → mm:ss;无效值显示 — */
export function fmtMMSS(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return '—';
  const total = Math.floor(sec);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * 剪辑页切点行。
 * 上半部分是产线真字段(plan 行 + offsets 换算);下半部分「展示投影」由真字段推导,
 * 用于让既有渲染 / 快照 / AI 回填逻辑不改数据源形态(值全部来自产物,无演示数据)。
 */
export interface TimelineCut {
  // —— 产线真字段 ——
  no: number;
  /** 起点所在集号(offsets.files[].n);换算失败为 0 */
  startFile: number;
  /** 起点文件内秒 */
  startAt: number;
  /** 终点所在集号 */
  endFile: number;
  /** 终点文件内秒 */
  endAt: number;
  /** 条时长(秒) = end - start */
  seconds: number;
  /** 全剧绝对起止(plan.tsv 原值,相邻条重叠检测用) */
  absStart: number;
  absEnd: number;
  /** 开头句 / 结尾句(plan.tsv open·endq 列) */
  open: string;
  endq: string;
  /** 片尾段号(plan.tsv tail 列);空串 = 未分配 */
  tail: string;
  /** tail 的数字形式("t1" → 1,与 spec_draft.json rows[].ending 一致);未分配为 null */
  endingSeg: number | null;
  title: string;
  // —— 展示投影(推导值)——
  id: string;
  index: string;
  epRange: string;
  duration: string;
  startLine: string;
  endLine: string;
  endingId: string;
  endingName: string;
  status: 'ok' | 'warning';
  statusText?: string;
  locked: boolean;
}

/**
 * plan.tsv 行 → 剪辑页切点行。
 * 注意 end 是排他边界:当 end 恰好等于下一文件累计起点时(endAt=0 且跨文件),
 * 语义是「播完上一文件即止」,回退为上一文件的文件尾。
 */
export function buildTimelineCuts(rows: PlanRow[], files: OffsetsFile[]): TimelineCut[] {
  return rows.map((row) => {
    const start = absToFileAt(row.start, files);
    const end = absToFileAt(row.end, files);
    const startFile = start?.file ?? 0;
    const startAt = start?.at ?? 0;
    let endFile = end?.file ?? startFile;
    let endAt = end?.at ?? 0;
    if (endAt <= 0 && endFile > startFile) {
      const idx = files.findIndex((f) => (f.n ?? files.indexOf(f) + 1) === endFile);
      const prev = idx > 0 ? files[idx - 1] : null;
      if (prev) {
        endFile = prev.n ?? idx;
        endAt = prev.dur ?? 0;
      }
    }
    const seconds = Math.max(0, row.end - row.start);
    const no = row.no;
    const id = `T${String(no).padStart(2, '0')}`;
    const index = String(no).padStart(2, '0');
    const epRange =
      startFile > 0 && endFile > startFile
        ? `F${startFile}–F${endFile}`
        : startFile > 0
          ? `F${startFile}`
          : '—';
    return {
      no,
      startFile,
      startAt,
      endFile,
      endAt,
      seconds,
      absStart: row.start,
      absEnd: row.end,
      open: row.open,
      endq: row.endq,
      tail: row.tail,
      endingSeg: /^t\d+$/.test(row.tail) ? Number(row.tail.slice(1)) : null,
      title: row.title,
      id,
      index,
      epRange,
      duration: fmtMMSS(seconds),
      startLine: row.open,
      endLine: row.endq,
      endingId: row.tail ? `end-${row.tail}` : '',
      endingName: row.tail ? `片尾段 ${row.tail}` : '',
      status: 'ok' as const,
      statusText: undefined,
      locked: false,
    };
  });
}
