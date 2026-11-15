/**
 * W6.3 错误边界与自愈:渲染层崩溃兜底(桌面壳最外层)。
 * 捕获子树渲染错误 → 友好恢复页(错误归类 + 最近错误摘要);
 * 工程数据全程在主进程(userData/workDir),渲染层崩溃不丢工程——
 * 「重新加载」location.reload() 整壳自愈,「导出诊断包」走 desktop:diagnostics-export。
 * 产线崩溃(pipeline kind)提示主流程产物仍在磁盘,可从任务中心重跑。
 */
import { Component, useCallback, useState } from 'react';
import type { ErrorInfo, JSX, ReactNode } from 'react';
import { AlertTriangle, Download, LifeBuoy, RefreshCw } from 'lucide-react';

import { desktop } from './bridge';
import {
  buildErrorReport,
  ERROR_KIND_PIPELINE,
  type ErrorReport,
} from '../utils/error-report';

/** 恢复页外层容器(玻璃卡体系,双主题 token 兜底) */
const CARD =
  'flex min-h-screen w-full items-center justify-center bg-surface-base px-base py-xl text-text-primary';

interface ErrorBoundaryProps {
  /** 当前页面标识(进诊断报告,便于定位崩溃发生在哪个工位) */
  page: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  report: ErrorReport | null;
}

/** 错误对象上可能附带的产线阶段证据(主进程 settle 会带 stage) */
const stageOf = (error: unknown): string | undefined => {
  if (error && typeof error === 'object') {
    const tagged = error as { stage?: unknown; runStage?: unknown };
    if (typeof tagged.runStage === 'string' && tagged.runStage) return tagged.runStage;
    if (typeof tagged.stage === 'string' && tagged.stage) return tagged.stage;
  }
  return undefined;
};

/** 文案随错误类别切换:产线崩溃说明工程与产物仍在,渲染崩溃说明数据在主进程不丢 */
const kindCopy = (kind: ErrorReport['kind']): { title: string; detail: string } => {
  if (kind === ERROR_KIND_PIPELINE) {
    return {
      title: '产线流程出了问题,工程数据没有丢',
      detail:
        '这次崩溃发生在出片流程(分析/组合/建稿)。已完成的打点、组合与草稿产物都在本机工程目录里,重新加载后可从任务中心查看或重跑。',
    };
  }
  return {
    title: '页面出了点问题,你的工程数据没有丢',
    detail:
      '渲染界面遇到未预期的错误。工程数据保存在本机主进程,不受影响——重新加载即可回到刚才的位置。',
  };
};

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { report: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    // 渲染期无 hooks 上下文,这里只做最小报告;componentDidCatch 再补全工程上下文
    return { report: buildErrorReport({ error, page: 'unknown' }) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    // 工程上下文从桌面壳 props 无法拿到(壳自身可能就是崩溃源),从 store 快照兜底取
    let projectName = '';
    let stage: number | null = null;
    try {
      // 动态引用避免顶层循环依赖(zustand store 不引本文件,安全)
      const { useOneclickStore } = require('../stores/oneclick.store') as typeof import('../stores/oneclick.store');
      const snapshot = useOneclickStore.getState();
      projectName = snapshot.projectName;
      stage = snapshot.stage;
    } catch {
      // store 不可用(极端崩溃)时如实留空
    }
    const report = buildErrorReport({
      error,
      page: this.props.page,
      projectName,
      stage,
      extra: {
        componentStack: String(info?.componentStack ?? '').slice(0, 2000),
        runStage: stageOf(error),
      },
    });
    // 控制台留痕(开发期可见);诊断包由用户主动导出
    console.error('[error-boundary]', report.kind, report.message);
    this.setState({ report });
  }

  private reset = (): void => {
    this.setState({ report: null });
  };

  render(): JSX.Element {
    const { report } = this.state;
    if (!report) return this.props.children as JSX.Element;
    return <CrashFallback report={report} onReset={this.reset} />;
  }
}

/** 友好恢复页:错误摘要 + 一键重载 + 导出诊断包(工程数据在主进程,崩溃不丢) */
export function CrashFallback({ report, onReset }: { report: ErrorReport; onReset?: () => void }): JSX.Element {
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<string | null>(null);
  const copy = kindCopy(report.kind);

  const reload = useCallback(() => {
    // 整页重载 = 完整自愈:store/内存态重建,工程数据在主进程原样可用
    window.location.reload();
  }, []);

  const exportDiagnostics = useCallback(async () => {
    setExporting(true);
    setExportResult(null);
    try {
      const result = await desktop?.diagnosticsExport?.();
      setExportResult(result?.ok && result.path ? `已导出:${result.path}` : `导出失败:${result?.error ?? '桌面桥不可用'}`);
    } catch (error) {
      setExportResult(`导出失败:${String((error as Error)?.message ?? error)}`);
    } finally {
      setExporting(false);
    }
  }, []);

  return (
    <div className={CARD} data-testid="crash-fallback">
      <div className="u-glass w-full max-w-[560px] rounded-xl p-xl">
        <div className="flex items-start gap-snug">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-status-warning/15 text-status-warning">
            <LifeBuoy size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-h3 font-semibold text-text-primary">{copy.title}</h1>
            <p className="mt-micro text-body-sm leading-relaxed text-text-secondary">{copy.detail}</p>
          </div>
        </div>

        {/* 错误摘要:归类 + 信息(不显示完整 stack,细节在诊断包里) */}
        <div
          className="mt-base rounded-md border border-border-subtle bg-surface-base px-snug py-tight"
          role="alert"
          aria-live="assertive"
        >
          <p className="flex items-center gap-micro text-caption font-medium text-status-warning">
            <AlertTriangle size={14} aria-hidden="true" />
            {report.kind === ERROR_KIND_PIPELINE ? '产线错误' : '渲染错误'}
            {report.page !== 'unknown' ? <span className="text-text-muted">· {report.page}</span> : null}
          </p>
          <p className="mt-micro break-words text-caption text-text-secondary">
            {report.message || '未知错误(无错误信息)'}
          </p>
          {report.projectName ? (
            <p className="mt-micro text-caption text-text-muted">
              当前工程:<span className="text-text-secondary">{report.projectName}</span>
              {report.stage ? <span> · 阶段 {report.stage}</span> : null}
            </p>
          ) : null}
        </div>

        {/* 重复崩溃摘要(环形缓冲):同类错误反复出现一目了然 */}
        {report.recent.length > 1 ? (
          <div className="mt-snug text-caption text-text-muted" data-testid="crash-recent">
            近期错误 {report.recent.length} 条;本次错误已出现 {report.recent[report.recent.length - 1].count} 次
          </div>
        ) : null}

        <div className="mt-base flex flex-wrap items-center gap-snug">
          <button type="button" data-testid="crash-reload" onClick={reload} className="ui-btn ui-btn--primary">
            <RefreshCw size={16} aria-hidden="true" />
            重新加载
          </button>
          <button
            type="button"
            data-testid="crash-export-diagnostics"
            onClick={() => void exportDiagnostics()}
            disabled={exporting}
            className="ui-btn ui-btn--secondary"
          >
            <Download size={16} aria-hidden="true" />
            {exporting ? '导出中…' : '导出诊断包'}
          </button>
          {onReset ? (
            <button type="button" data-testid="crash-reset" onClick={onReset} className="ui-btn ui-btn--secondary">
              尝试恢复当前页
            </button>
          ) : null}
        </div>
        {exportResult ? (
          <p className="mt-snug break-all text-caption text-text-muted" data-testid="crash-export-result">
            {exportResult}
          </p>
        ) : null}
      </div>
    </div>
  );
}
