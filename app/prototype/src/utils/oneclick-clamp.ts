/**
 * oneclick 交互钳制纯函数(评审 round2):组件内不易直测的边界钳制提到这里,
 * 用 node:test 钉死行为。
 */

/** 作品名称输入上限(与 export-panel 输入框 maxLength 同源) */
export const EXPORT_NAME_MAX = 140;

/** 作品名称长度收口:输入框 maxLength 只约束键入,token 按钮等程序化写入同样钳制(M5) */
export function clampExportName(name: string, max: number = EXPORT_NAME_MAX): string {
  return name.length <= max ? name : name.slice(0, max);
}

/**
 * 手动打点 span 钳制(M6):起点贴到时间轴右缘时向左收,保证 end - start ≥ minSpanMs
 * (跨度不足就贴住边界,不产生零长/非法点);片源时长不足以容纳最小 span 时返回 null。
 */
export function clampManualPoint(
  startMs: number,
  durationMs: number,
  defaultSpanMs: number,
  minSpanMs: number,
): { startMs: number; endMs: number } | null {
  if (!Number.isFinite(durationMs) || durationMs < minSpanMs) return null;
  const span = Math.max(defaultSpanMs, minSpanMs);
  const start = Number.isFinite(startMs) ? startMs : 0;
  const clampedStart = Math.max(0, Math.min(start, durationMs - minSpanMs));
  return { startMs: clampedStart, endMs: Math.min(clampedStart + span, durationMs) };
}
