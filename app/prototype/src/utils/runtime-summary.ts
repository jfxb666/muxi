/**
 * 运行状态摘要（A-1 审核调整）：把真实字段聚合成一句人话。
 * 只用确实存在的字段——env.summary 与 analyzeProgress.{current,total}。
 * 不编造剩余时间（TaskProgressEvent 没有 etaSeconds）。
 */
export interface RuntimeSummaryEnv {
  worst: 'pass' | 'warn' | 'fail';
  warn: number;
  fail: number;
}

export interface RuntimeSummaryInput {
  env: RuntimeSummaryEnv | null;
  analyze: { current: number; total: number } | null;
}

export function runtimeSummaryText({ env, analyze }: RuntimeSummaryInput): string {
  if (!env) return '正在准备运行环境…';

  const issues = env.warn + env.fail;
  const prefix = env.worst === 'fail' ? '环境待修复' : '环境就绪';
  if (issues > 0) return `${prefix} · ${issues} 项建议修复`;
  if (analyze && analyze.total > 0) {
    return `${prefix} · 分析 ${analyze.current}/${analyze.total} 集`;
  }
  return `${prefix} · 可以出片`;
}
