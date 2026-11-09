/**
 * 导出快照里的 preflight 字段:只从真实预检报告派生。
 * 铁律:没有报告就留「未接」,绝不写死「N 警告已按兜底执行」这类无执行代码支撑的结论。
 */
export interface SnapshotPreflightReport {
  items: Array<{ id: string; label: string; status: string; detail: string; unrun?: boolean }>;
  summary?: { pass: number; warn: number; fail: number };
  runState?: 'not-run' | 'ready';
}

export const buildSnapshotPreflightField = (
  report: SnapshotPreflightReport | null | undefined,
): string => {
  if (!report || !Array.isArray(report.items) || report.items.length === 0) {
    return '未接:快照未关联预检报告产物';
  }
  const count = (status: string) => report.items.filter((item) => item.status === status).length;
  const unrun = report.items.filter((item) => item.unrun === true).length;
  const parts = [`${count('pass')} 通过`, `${count('warn')} 警告`, `${count('fail')} 失败`];
  if (unrun > 0) parts.push(`${unrun} 未运行`);
  const prefix = report.runState === 'not-run' ? '尚未运行产线' : '预检实算';
  return `${prefix}:${parts.join(' / ')};警告项未自动处理`;
};
