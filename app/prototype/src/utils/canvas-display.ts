/**
 * 画布显示口径:只认实测宽高,不写死 1280×720 / 16:9。
 * 输入任意分辨率,输出画布仍由产线 spec_draft.json 决定(剪映单草稿只有一个画布)。
 */
export type Dims = { width: number | null; height: number | null };

export interface CanvasDisplay {
  width: number | null;
  height: number | null;
  aspect: string;
  source: string;
  /** 探测到的不同分辨率档数(混档提示用) */
  distinctCount: number;
}

const valid = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

const toDims = (dims: Dims[]): Array<{ width: number; height: number }> =>
  dims
    .filter((d) => valid(d.width) && valid(d.height))
    .map((d) => ({ width: Math.round(d.width as number), height: Math.round(d.height as number) }));

/** 化简得出整数比(如 1920×1080 → 16:9);无法化简成小整数比时给实测小数比 */
export const formatAspect = (width: number | null, height: number | null): string => {
  if (!valid(width) || !valid(height)) return '未接';
  const w = Math.round(width);
  const h = Math.round(height);
  const g = gcd(w, h);
  const rw = w / g;
  const rh = h / g;
  if (rw <= 32 && rh <= 32) return `${rw}:${rh}`;
  return `≈${(w / h).toFixed(2)}:1`;
};

/** 众数口径与 preflight.cjs whMode / auto_planner.py pick_canvas_fps 一致:同票取高最大、再取宽最大 */
export const modeOf = (dims: Dims[]): { width: number; height: number } | null => {
  const counts = new Map<string, { width: number; height: number; count: number }>();
  for (const dim of toDims(dims)) {
    const key = `${dim.width}x${dim.height}`;
    const entry = counts.get(key);
    if (entry) entry.count += 1;
    else counts.set(key, { ...dim, count: 1 });
  }
  if (counts.size === 0) return null;
  const sorted = [...counts.values()].sort(
    (a, b) => b.count - a.count || b.height - a.height || b.width - a.width,
  );
  return { width: sorted[0].width, height: sorted[0].height };
};

/** 画布来源优先级:产线 spec 画布 > 探测表众数 > 留空「未接/待探测」 */
export const resolveCanvasDisplay = (input: {
  specCanvas?: { width: number; height: number } | null;
  probeDims: Dims[];
}): CanvasDisplay => {
  const dims = toDims(input.probeDims);
  const distinctCount = new Set(dims.map((d) => `${d.width}x${d.height}`)).size;
  const spec = input.specCanvas;
  if (spec && valid(spec.width) && valid(spec.height)) {
    const width = Math.round(spec.width);
    const height = Math.round(spec.height);
    return {
      width,
      height,
      aspect: formatAspect(width, height),
      source: '来源:产线 spec_draft.json 画布',
      distinctCount,
    };
  }
  const mode = modeOf(input.probeDims);
  if (mode) {
    return {
      ...mode,
      aspect: formatAspect(mode.width, mode.height),
      // 不写「尚未运行产线」:产线可能已跑,只是 spec_draft.json 尚未加载/缺失
      source: '来源:探测表众数(未取得 spec_draft.json 画布)',
      distinctCount,
    };
  }
  return {
    width: null,
    height: null,
    aspect: '未接',
    source: '未接/待探测:先选择素材目录完成探测',
    distinctCount: 0,
  };
};

/** 混档只提示,不写「统一输出到最大档 / letterbox / 不缩放」这类无执行代码支撑的结论 */
export const mixHint = (dims: Dims[]): string => {
  const count = new Set(toDims(dims).map((d) => `${d.width}x${d.height}`)).size;
  if (count <= 1) return '当前为单档素材,画布按实测尺寸;仅提示,不阻断';
  return `检测到 ${count} 档分辨率,产线将按众数画布归一;仅提示,不阻断`;
};
