/** 播放舞台比例:按实测宽高自适应,绝不退回写死的 16/9 或 9/16 */

export interface StageStyleInput {
  videoW: number | null;
  videoH: number | null;
  probeW?: number | null;
  probeH?: number | null;
  fullscreen: boolean;
}

const valid = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const pick = (
  width: number | null | undefined,
  height: number | null | undefined,
): { width: number; height: number } | null =>
  valid(width) && valid(height)
    ? { width: Math.round(width), height: Math.round(height) }
    : null;

export const stageStyle = ({
  videoW,
  videoH,
  probeW,
  probeH,
  fullscreen,
}: StageStyleInput): { aspectRatio: string | undefined; maxHeight: string | undefined } => {
  if (fullscreen) return { aspectRatio: undefined, maxHeight: undefined };
  const dims = pick(videoW, videoH) ?? pick(probeW, probeH);
  return {
    aspectRatio: dims ? `${dims.width} / ${dims.height}` : undefined,
    // 统一高度上限,不按横竖二分:竖屏实测比例也不会把控制条顶出首屏;
    // <video> 用 object-contain,任意比例都不裁切、不拉伸
    maxHeight: 'min(70vh, 720px)',
  };
};
