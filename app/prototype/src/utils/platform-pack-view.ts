/**
 * W4.1 平台适配出包:渲染层视图工具。
 * 组合(combos)本身不携带 hookType/pointId(组合器透传字段有限),
 * 这里从点级工作集(points)推导每条组合的结尾钩子类型,喂给主进程标题模板。
 */
import type { AiPoint, ComboItem, PlatformPackResult } from '../desktop/bridge';

/** 平台选择项(与主进程 PLATFORM_SPECS 同域;前端展示用,数值口径以主进程为准) */
export const PACK_PLATFORMS = [
  { key: 'douyin', label: '抖音', maxDurationSec: 60 },
  { key: 'kuaishou', label: '快手', maxDurationSec: 120 },
  { key: 'channels', label: '视频号', maxDurationSec: 60 },
] as const;

export type PackPlatformKey = (typeof PACK_PLATFORMS)[number]['key'];

/** 出包请求里的组合子集(只需主进程用到的字段) */
export type PackComboInput = {
  no: number;
  startMs: number;
  endMs: number;
  startEpisode: number;
  endEpisode: number;
  narration?: string;
  hookType?: string;
};

/**
 * 组合的结尾钩子类型:在结束集上找「时间窗覆盖或紧邻组合尾点之前」的钩子点,
 * 取 end_ms 最靠后的那个;没有匹配(跨集尾点缺失/未打钩子)返回 undefined,
 * 主进程模板按悬念兜底。
 */
export function hookTypeForCombo(
  combo: Pick<ComboItem, 'endEpisode' | 'endMs'>,
  points: AiPoint[],
): string | undefined {
  const comboEnd = Number(combo.endMs) || 0;
  let best: AiPoint | null = null;
  let bestEnd = -1;
  for (const point of points) {
    if (point.type !== 'hook') continue;
    if (Number(point.episode) !== Number(combo.endEpisode)) continue;
    const end = Number(point.end_ms ?? point.start_ms) || 0;
    // 容差 1.5s:结尾点可能略超出组合尾点(组合按整秒截断)
    if (end <= comboEnd + 1500 && end > bestEnd) {
      best = point;
      bestEnd = end;
    }
  }
  const hookType = best?.hook_type;
  return typeof hookType === 'string' && hookType.trim() ? hookType.trim() : undefined;
}

/** estimate.combos + 勾选集 → 出包请求 combos(带推导的 hookType) */
export function toPackCombos(
  combos: ComboItem[],
  selection: number[],
  points: AiPoint[],
): PackComboInput[] {
  return combos
    .filter((combo) => selection.includes(combo.no))
    .map((combo) => ({
      no: combo.no,
      startMs: combo.startMs,
      endMs: combo.endMs,
      startEpisode: combo.startEpisode,
      endEpisode: combo.endEpisode,
      ...(combo.narration ? { narration: combo.narration } : {}),
      ...(() => {
        const hookType = hookTypeForCombo(combo, points);
        return hookType ? { hookType } : {};
      })(),
    }));
}

/** 出包结果一行摘要:条数/合规/待修正/已写入,驾驶舱与导出区共用口径 */
export function packResultSummary(result: PlatformPackResult | null): {
  total: number;
  valid: number;
  invalid: number;
  written: number;
} {
  const items = result?.items ?? [];
  return {
    total: items.length,
    valid: items.filter((item) => item.valid).length,
    invalid: items.filter((item) => !item.valid).length,
    written: items.filter((item) => item.written).length,
  };
}
