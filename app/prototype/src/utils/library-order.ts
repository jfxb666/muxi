/**
 * 项目库排序：把「上次打开的工程」置顶，其余保持原相对顺序。
 * 纯函数、不可变——不修改入参，供 start.page 的 refresh 直接消费。
 */
export function orderProjectsWithCurrentFirst<T extends { id: string }>(
  items: T[],
  currentId: string | null,
): T[] {
  if (!currentId) return items;
  const current = items.find((item) => item.id === currentId);
  if (!current) return items;
  return [current, ...items.filter((item) => item.id !== currentId)];
}
