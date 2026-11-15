/**
 * W6.2 性能加固:长列表虚拟滚动窗口计算(纯函数,无 React 依赖)。
 * 组合表 200+ 行时只渲染视口内 ±overscan 的行,配合上下 spacer 撑起总高。
 */

/** 行数超过该阈值才启用虚拟滚动(小表保持全量渲染,行为与旧版一致) */
export const VIRTUAL_THRESHOLD = 60;

/** 虚拟行高(px):与 compose-grid 行实际渲染高度对齐(封面帧 h-9 + 行上下 padding) */
export const VIRTUAL_ROW_HEIGHT = 53;

/** 视口外上下各多渲染几行,滚动时避免白边 */
export const VIRTUAL_OVERSCAN = 6;

/** 计算当前滚动位置应渲染的行窗口 [start, end)(end 不含,已夹紧到 [0, total]) */
export function visibleWindow(opts: {
  total: number;
  scrollTop: number;
  viewportHeight: number;
  rowHeight?: number;
  overscan?: number;
}): { start: number; end: number } {
  const total = Math.max(0, Math.floor(opts.total));
  const rowHeight = opts.rowHeight && opts.rowHeight > 0 ? opts.rowHeight : VIRTUAL_ROW_HEIGHT;
  const overscan = Math.max(0, Math.floor(opts.overscan ?? VIRTUAL_OVERSCAN));
  const scrollTop = Math.max(0, Math.floor(opts.scrollTop || 0));
  const viewportRows = Math.max(1, Math.ceil((opts.viewportHeight || 0) / rowHeight));
  const first = Math.floor(scrollTop / rowHeight) - overscan;
  // 行集骤减(搜索/删除)后 scrollTop 状态可能滞后越界:把起点收在最后一个窗口内,避免 start>end 空窗
  const start = Math.min(Math.max(0, first), Math.max(0, total - 1));
  const end = Math.min(total, start + viewportRows + 1 + overscan * 2);
  return { start, end };
}
