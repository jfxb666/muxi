/**
 * 预检四态视图决策(纯函数):只有真实失败才阻断。
 * 「产线未跑 / 产物缺失」是未判定,不是失败——显示空态并给出「去跑产线」出口。
 */
export interface PreflightViewInput {
  report: {
    runState?: 'not-run' | 'ready';
    summary?: { pass: number; warn: number; fail: number; worst: string };
    /** 依赖产线产物但未判定的项数 */
    unrunCount?: number;
  } | null;
  loading: boolean;
  offlineReason: string | null;
}

export interface PreflightView {
  blocked: boolean;
  showEmpty: boolean;
  showGoRun: boolean;
  footer: string;
  headline: string;
}

export const derivePreflightView = ({
  report,
  loading,
  offlineReason,
}: PreflightViewInput): PreflightView => {
  if (loading) {
    return {
      blocked: true,
      showEmpty: false,
      showGoRun: false,
      footer: '预检计算中…',
      headline: '预检计算中',
    };
  }
  // 真实失败优先于「未运行」,避免 E-1510 被削弱
  if ((report?.summary?.fail ?? 0) > 0) {
    return {
      blocked: true,
      showEmpty: false,
      showGoRun: false,
      footer: '存在失败项,处理后再继续',
      headline: '存在失败项',
    };
  }
  // 已经拿到真实报告后,旧的「未接」原因不得再覆盖判定结果(重新检查的恢复路径)
  if (offlineReason && !report) {
    return {
      blocked: false,
      showEmpty: false,
      showGoRun: false,
      footer: '未接桌面桥,无法判定阻断项',
      headline: '未接',
    };
  }
  if (report?.runState === 'not-run') {
    return {
      blocked: false,
      showEmpty: true,
      showGoRun: true,
      footer: '尚未运行分析,以下检查项无产物可判(不是失败)',
      headline: '尚未运行分析',
    };
  }
  // 产线跑过但部分产物仍缺失:同样给出出口,别让用户卡在没有结论的列表里
  if ((report?.unrunCount ?? 0) > 0) {
    return {
      blocked: false,
      showEmpty: true,
      showGoRun: true,
      footer: '部分分析产物缺失,请运行分析后重新检查(不是失败)',
      headline: '部分产物缺失',
    };
  }
  return {
    blocked: false,
    showEmpty: false,
    showGoRun: false,
    footer: '警告项不阻断继续,但不会自动处理',
    headline: '预检完成',
  };
};
