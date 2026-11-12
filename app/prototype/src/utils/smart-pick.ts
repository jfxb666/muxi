/**
 * 智能挑片(Task 8 / v5 创新 2):按钩子强度演示评分,默认挑 10 条。
 * 演示口径:钩子结尾主导得分,时长贴合 3.5 分钟小幅加成,带旁白文案再加分。
 */
import type { ComboItem } from '../desktop/bridge';

export const SMART_PICK_LIMIT = 10;

/** 演示评分 0–1:钩子 0.6 / 原片 0.15 起步;时长贴合 ×0.3;旁白 +0.1 */
export function smartPickScore(combo: ComboItem): number {
  const hook = combo.endType === 'hook' ? 0.6 : 0.15;
  const minutes = Math.max(0, (combo.endMs - combo.startMs) / 60000);
  const fit = Math.exp(-Math.pow(minutes / 3.5 - 1, 2));
  const narration = combo.narration ? 0.1 : 0;
  return Math.min(1, hook + fit * 0.3 + narration);
}

/** 按得分降序取前 limit 条,同分按序号升序;不改入参 */
export function smartPick(combos: readonly ComboItem[], limit: number = SMART_PICK_LIMIT): ComboItem[] {
  return [...combos]
    .sort((a, b) => smartPickScore(b) - smartPickScore(a) || a.no - b.no)
    .slice(0, Math.max(0, limit));
}
