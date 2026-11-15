/**
 * W4.3 回流数值显示口径:金额/比例的稳定展示(纯函数,可单测)。
 * 金额 ≥1000 缩写为 k(保留 1 位小数去尾零),其余保留整数或 1 位小数。
 */
export function perfSummaryDisplay(value: number | null | undefined): string {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  if (Math.abs(n) >= 1000) {
    const k = n / 1000;
    const text = k >= 100 ? String(Math.round(k)) : String(Math.round(k * 10) / 10);
    return `${text}k`;
  }
  return String(Math.round(n * 10) / 10);
}
