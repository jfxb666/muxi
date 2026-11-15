/**
 * 变体工厂（W3.2）：单剧情点 × 多开头候选 × 多结尾候选 → 批量变体组合。
 * - 口径（计划 W3.2）：1 剧情点 × 3 开头 × 2 结尾 → 6 变体，命名 -V1..-V6，总上限 12；
 * - 防查重：与现有组合/基底组合时序相同（同集起止毫秒一致）的变体不重复入队；
 * - 纯函数、零 React 依赖；梯队徽章复用 W2.4 comboTier（下游消费）。
 */
import type { AiPoint, ComboItem } from '../desktop/bridge';

/** 变体总上限（计划口径：单剧情点 ≤12 变体） */
export const VARIANT_LIMIT = 12;
/** 开头候选上限（计划口径 ×3） */
export const VARIANT_MAX_OPENINGS = 3;
/** 结尾候选上限（计划口径 ×2） */
export const VARIANT_MAX_ENDINGS = 2;

/** 变体候选点：从 AiPoint 收敛出的最小时序/强度描述 */
export interface VariantSeed {
  pointId: string;
  episode: number;
  startMs: number;
  endMs: number;
  /** 钩子强度分 0-100（缺省按 0 计） */
  hookScore?: number;
  /** 钩子类型（落 variant.endingHook，供卡点/徽章链路复用） */
  hookType?: string;
}

export interface GenerateVariantsInput {
  /** 基底组合：旁白/开头类型等继承自它；其 no 仅在 existing 缺省时兜底编号 */
  base: ComboItem;
  /** 开头候选（剧情点集，按 hook_score 降序取前 3） */
  openings: ReadonlyArray<VariantSeed>;
  /** 结尾候选（剧情点集，按 hook_score 降序取前 2） */
  endings: ReadonlyArray<VariantSeed>;
  /** 现有组合清单（含基底自身）：时序相同的候选跳过，防查重；编号取 max(no)+1 */
  existing?: ReadonlyArray<ComboItem>;
  /** 变体上限，默认 VARIANT_LIMIT=12；≤0 不产出 */
  limit?: number;
}

/** 组合时序键：同集同起止视为同一条（防查重口径） */
const timingKey = (item: Pick<ComboItem, 'startEpisode' | 'endEpisode' | 'startMs' | 'endMs'>): string =>
  `${item.startEpisode}>${item.endEpisode}:${item.startMs}-${item.endMs}`;

/** 统一取强度分：VariantSeed.hookScore 或 AiPoint.hook_score，缺省按 0 */
const scoreOf = (item: { hookScore?: number; hook_score?: number }): number => {
  if (typeof item.hookScore === 'number' && Number.isFinite(item.hookScore)) return item.hookScore;
  if (typeof item.hook_score === 'number' && Number.isFinite(item.hook_score)) return item.hook_score;
  return 0;
};

/** 强度分降序（稳定排序，同分保持原相对顺序） */
const byScoreDesc = <T extends { hookScore?: number; hook_score?: number }>(a: T, b: T): number =>
  scoreOf(b) - scoreOf(a);

/** AiPoint → VariantSeed（点级标记直通） */
export function seedFromPoint(point: AiPoint): VariantSeed {
  return {
    pointId: point.point_id,
    episode: point.episode,
    startMs: point.start_ms,
    endMs: point.end_ms,
    hookScore: point.hook_score,
    hookType: typeof point.hook_type === 'string' ? point.hook_type : undefined,
  };
}

type RoleFilter = 'opening' | 'ending';

/**
 * 选候选：优先用户标记了担当（role_use）的点，其余按强度分降序补位。
 * 只看钩子点（高光点不做变体开头/结尾候选）。
 */
function pickSeeds(points: ReadonlyArray<AiPoint>, role: RoleFilter, limit: number): VariantSeed[] {
  const hooks = (points ?? []).filter((p) => p && p.type === 'hook');
  // 先组内按强度分降序，再「标记担当优先」拼接，最后截断——截断必须在排序之后
  const marked = hooks.filter((p) => p.role_use === role).sort(byScoreDesc);
  const rest = hooks.filter((p) => p.role_use !== role).sort(byScoreDesc);
  return [...marked, ...rest]
    .slice(0, Math.max(0, limit))
    .map(seedFromPoint);
}

/** 开头候选：优先 role_use=opening，再按强度分降序，默认取 3 */
export function pickOpenings(points: ReadonlyArray<AiPoint>, limit = VARIANT_MAX_OPENINGS): VariantSeed[] {
  return pickSeeds(points, 'opening', limit);
}

/** 结尾候选：优先 role_use=ending，再按强度分降序，默认取 2 */
export function pickEndings(points: ReadonlyArray<AiPoint>, limit = VARIANT_MAX_ENDINGS): VariantSeed[] {
  return pickSeeds(points, 'ending', limit);
}

/** 变体组合的 -Vn 标签；非变体返回 null */
export function variantLabelOf(combo: ComboItem): string | null {
  return combo.variantLabel ?? null;
}

/**
 * 生成变体：开头（按分降序）为主序 × 结尾（按分降序）为次序的笛卡尔积，
 * 依次命名 -V1..-Vn；先到 limit 为止。防查重三层：候选内部去重、
 * 与 existing 时序去重、与 base 自身时序去重。
 */
export function generateVariants({
  base,
  openings,
  endings,
  existing = [],
  limit = VARIANT_LIMIT,
}: GenerateVariantsInput): ComboItem[] {
  const cap = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (cap === 0 || !openings?.length || !endings?.length) return [];

  const seenOpen = new Set<string>();
  const seenEnd = new Set<string>();
  const topOpenings: VariantSeed[] = [];
  for (const seed of [...openings].sort(byScoreDesc)) {
    const key = `${seed.episode}:${seed.startMs}-${seed.endMs}`;
    if (seenOpen.has(key)) continue;
    seenOpen.add(key);
    topOpenings.push(seed);
    if (topOpenings.length >= cap) break;
  }
  const topEndings: VariantSeed[] = [];
  for (const seed of [...endings].sort(byScoreDesc)) {
    const key = `${seed.episode}:${seed.startMs}-${seed.endMs}`;
    if (seenEnd.has(key)) continue;
    seenEnd.add(key);
    topEndings.push(seed);
    if (topEndings.length >= cap) break;
  }

  const taken = new Set<string>();
  for (const item of existing ?? []) {
    if (item) taken.add(timingKey(item));
  }

  const maxNo = (existing ?? []).reduce((acc, item) => Math.max(acc, item?.no ?? 0), 0);
  let nextNo = maxNo + 1;

  const variants: ComboItem[] = [];
  for (const opening of topOpenings) {
    for (const ending of topEndings) {
      if (variants.length >= cap) return variants;
      // 时序有效性：同集要求结尾晚于开头起点；跨集要求结尾集号不早于开头集号
      const sameEpisode = ending.episode === opening.episode;
      if (sameEpisode && ending.endMs <= opening.startMs) continue;
      if (ending.episode < opening.episode) continue;
      const candidate: ComboItem = {
        no: nextNo,
        startMs: opening.startMs,
        endMs: ending.endMs,
        startEpisode: opening.episode,
        endEpisode: ending.episode,
        openType: base.openType,
        endType: 'hook',
        narration: base.narration,
        startHookScore: opening.hookScore,
        endHookScore: ending.hookScore,
        endingHook: ending.hookType,
        goldenOpen: true,
        variantOf: base.no,
      };
      const key = timingKey(candidate);
      if (taken.has(key)) continue;
      taken.add(key);
      candidate.variantLabel = `-V${variants.length + 1}`;
      variants.push(candidate);
      nextNo += 1;
    }
  }
  return variants;
}
