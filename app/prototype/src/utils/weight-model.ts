/**
 * W5.2 评分模型数据化(前端镜像):题材 × 钩子类型权重随回流进化。
 * 与 skills/muxi-pipeline/weight_model.py 同口径——规则分 × 权重,
 * 权重 = 结构先验 × 数据乘数(消耗收缩向 1.0),本机拟合不上云。
 *
 * Python 侧 llm_hooks 收尾把 hook_weight / hook_score_weighted 烘焙进钩子点并
 * 落盘 <workDir>/perf/structure_weights.json;本模块提供纯函数镜像,供
 * 梯队看板等消费端在 TS 侧复算/校验同一评分(零 React 依赖)。
 */

/** 钩子类型枚举(与 bridge.HookType / structure_lib.HOOK_TYPES 同值) */
export const WEIGHT_HOOK_TYPES = ['conflict', 'reversal', 'suspense', 'emotion', 'spectacle'] as const;
export type WeightHookType = (typeof WEIGHT_HOOK_TYPES)[number];

/** CTR 基准(%)与消耗半饱和(元):与 hook-tiers.ts PERF_* / Python weight_model 同值 */
export const WEIGHT_CTR_BASELINE = 1.5;
export const WEIGHT_SPEND_SHRINK_K = 250;
/** 单样本 CTR 观测钳位(倍率)与权重终值钳位:防刷量/坏行把权重打飞 */
export const WEIGHT_CTR_OBS_MIN = 0.05;
export const WEIGHT_CTR_OBS_MAX = 6.0;
export const WEIGHT_MIN = 0.1;
export const WEIGHT_MAX = 1.6;

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

const finiteOr = (value: unknown, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** 题材结构先验:题材 → 钩子类型 → 0~1 线性权重(镜像 structure_lib.hook_weight_of) */
export type StructurePrior = Record<string, Partial<Record<WeightHookType, number>>>;

/** 拟合样本:一个钩子点命中的一条回流行(最窄形状,测试友好) */
export interface WeightSample {
  hookType: string;
  /** 素材 CTR(%) */
  ctr: number;
  /** 素材消耗(元) */
  spend: number;
}

/** 权重表(与 Python fit_weight_table 产物同形,snake_case 关键键对齐) */
export interface WeightTable {
  genre: string;
  samples: number;
  weights: Record<WeightHookType, number>;
  perHook: Record<WeightHookType, {
    prior: number;
    mult: number;
    shrink: number;
    ctrRatio: number | null;
    spend: number;
    samples: number;
  }>;
}

/** 拟合题材×钩子类型权重表;无样本 → 权重 = 先验(默认权重)。 */
export function fitWeightTable(genre: string, prior: StructurePrior, samples: ReadonlyArray<WeightSample> | null | undefined): WeightTable {
  const genrePrior = prior?.[genre] ?? {};
  const weights = {} as Record<WeightHookType, number>;
  const perHook = {} as WeightTable['perHook'];
  let total = 0;
  for (const hookType of WEIGHT_HOOK_TYPES) {
    const priorWeight = finiteOr(genrePrior[hookType], 0);
    const rows = (samples ?? []).filter((s) => s && s.hookType === hookType
      && Number.isFinite(Number(s.ctr)) && Number(s.ctr) > 0
      && Number.isFinite(Number(s.spend)) && Number(s.spend) > 0);
    let weight = priorWeight;
    let mult = 1;
    let shrink = 0;
    let ctrRatio: number | null = null;
    let spend = 0;
    if (rows.length > 0) {
      let ratioSum = 0;
      for (const row of rows) {
        ratioSum += clamp(Number(row.ctr) / WEIGHT_CTR_BASELINE, WEIGHT_CTR_OBS_MIN, WEIGHT_CTR_OBS_MAX);
        spend += Number(row.spend);
      }
      ctrRatio = ratioSum / rows.length;
      shrink = spend / (spend + WEIGHT_SPEND_SHRINK_K);
      mult = 1 + shrink * (ctrRatio - 1);
      weight = clamp(priorWeight * mult, WEIGHT_MIN, WEIGHT_MAX);
    }
    total += rows.length;
    weights[hookType] = Math.round(weight * 10000) / 10000;
    perHook[hookType] = {
      prior: priorWeight,
      mult: Math.round(mult * 10000) / 10000,
      shrink: Math.round(shrink * 10000) / 10000,
      ctrRatio: ctrRatio === null ? null : Math.round(ctrRatio * 10000) / 10000,
      spend: Math.round(spend * 100) / 100,
      samples: rows.length,
    };
  }
  return { genre, samples: total, weights, perHook };
}

/** 评分 = 规则分 × 权重,钳位 0-100;非法规则分按 0、非法权重按 1.0(与 Python 同口径)。 */
export function weightedHookScore(ruleScore: number | null | undefined, weight: number | null | undefined): number {
  const s = Number.isFinite(Number(ruleScore)) ? Number(ruleScore) : 0;
  const wRaw = Number(weight);
  const w = Number.isFinite(wRaw) && wRaw > 0 ? wRaw : 1;
  return Math.round(clamp(s * w, 0, 100));
}

/** 权重表 → 某钩子类型的权重;未知类型/缺表 → null(调用方退回规则分)。 */
export function weightOf(table: WeightTable | null | undefined, hookType: string): number | null {
  if (!table?.weights) return null;
  const w = table.weights[hookType as WeightHookType];
  return Number.isFinite(Number(w)) ? Number(w) : null;
}
