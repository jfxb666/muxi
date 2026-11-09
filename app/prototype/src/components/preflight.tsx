import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { desktop, type PreflightItem, type PreflightReport } from '../desktop/bridge';
import { AlertTriangle, ArrowRight, CheckCircle2, Info, Loader2, Play, RefreshCw, ShieldAlert, X, XCircle } from 'lucide-react';
import { StatusDot } from './ui/status-dot';
import { derivePreflightView } from '../utils/preflight-view';

/** 预检项分组:items 前 7 项素材/环境类,后 3 项编排类(lib/preflight.cjs 固定顺序) */
const GROUPS: { title: string; count: number }[] = [
  { title: '素材与环境', count: 7 },
  { title: '编排', count: 3 },
];

const SCOPE_BY_ID: Record<string, string> = {
  'res-mix': '素材',
  'ending-size': '片尾',
  'bgm-sets': '素材',
  'fps-mix': '素材',
  'ending-portrait': '片尾',
  'draft-writable': '环境',
  disk: '环境',
  'dup-endings': '排片',
  overlap: '排片',
  'tail-reuse': '排片',
};

interface PreflightProps {
  onClose: () => void;
  onContinue?: () => void;
  /** 产线未跑时的自愈出口:跳回导入页 Step 2 的产线运行卡 */
  onGoRunPipeline?: () => void;
  /** 入口来源:导入页(开跑前)/ 剪辑页(建稿前复核) */
  from: 'import' | 'cut';
}

const statusTone = (status: PreflightItem['status']) =>
  status === 'pass'
    ? 'border-border-subtle bg-surface-base'
    : status === 'warn'
      ? 'border-status-warning/30 bg-status-warning/[0.06]'
      : 'border-status-error/40 bg-status-error/10';

export function Preflight({ onClose, onContinue, onGoRunPipeline, from }: PreflightProps) {
  const [report, setReport] = useState<PreflightReport | null>(null);
  const [loading, setLoading] = useState(true);
  /** 桌面桥缺失 / IPC 失败:显示「未接」而不是补假数据 */
  const [offlineReason, setOfflineReason] = useState<string | null>(null);
  /** 「重新检查」靠它重跑 useEffect,跑完产线后可立即拿到真实判定 */
  const [recheckToken, setRecheckToken] = useState(0);

  useEffect(() => {
    let alive = true;
    // 每次(含「重新检查」)先清掉上一轮状态:否则旧的 offlineReason / 旧报告会盖住新结果,
    // 恢复路径上「去跑产线」出口会被吞掉。
    setReport(null);
    setOfflineReason(null);
    setLoading(true);
    if (!desktop || typeof desktop.pipelinePreflight !== 'function') {
      setLoading(false);
      setOfflineReason('未接:浏览器预览没有桌面桥,预检需在桌面端读取产线产物后实算');
      return;
    }
    desktop
      .pipelinePreflight()
      .then((result) => {
        if (!alive) return;
        setReport(result);
        setLoading(false);
      })
      .catch((error) => {
        if (!alive) return;
        setReport(null);
        setLoading(false);
        setOfflineReason(`未接:预检计算失败(${String(error && error.message ? error.message : error)})`);
      });
    return () => {
      alive = false;
    };
  }, [recheckToken]);

  const items = report?.items ?? [];
  const summary = report?.summary ?? { pass: 0, warn: 0, fail: 0, worst: 'warn' as const };
  /** 只有真实失败才阻断(PRD E-1510);「数据缺失/未运行」不是失败 */
  const { blocked, showEmpty, showGoRun, footer } = derivePreflightView({
    report,
    loading,
    offlineReason,
  });

  const handleContinue = () => {
    onContinue?.();
    onClose();
  };

  let cursor = 0;
  const sections = GROUPS.map((group) => {
    const rows = items.slice(cursor, cursor + group.count);
    cursor += group.count;
    return { ...group, rows };
  }).filter((section) => section.rows.length > 0);

  // 父页条件挂载本组件,open 恒 true;Radix 承担焦点圈定 / Esc / 遮罩点击关闭(与现状一致:遮罩点击 = onClose)
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="u-overlay-in fixed inset-0 z-[60] bg-black/60" />
        {/* Content 只做全屏定位壳(pointer-events 穿透到遮罩);面板由内层承担,焦点圈定范围是整层 */}
        <Dialog.Content
          aria-describedby={undefined}
          className="ui-dlg-panel fixed inset-0 z-[60] flex items-center justify-center p-base pointer-events-none"
        >
          <div className="u-scale-in pointer-events-auto relative w-[880px] max-w-[96vw] max-h-[90vh] bg-surface-raised border border-border-subtle rounded-xl shadow-xl flex flex-col overflow-hidden">
            <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
              <div className="flex flex-col gap-micro min-w-0">
                <span className="text-caption text-text-muted">
                  {from === 'import' ? '开跑前预检' : '建稿前复核'} · 产线产物实算
                </span>
                <Dialog.Title asChild>
                  <span className="text-body font-semibold text-text-primary">预检清单</span>
                </Dialog.Title>
                <span className="text-micro text-text-muted leading-relaxed">
                  素材 7 项 + 编排 3 项全部真实计算(产物服务 / coverage.json / 片尾探测 / 环境位)。
                  未运行产线时显示「未运行(数据缺失)」,不伪装成通过也不误判为失败;只有真实失败才阻断。
                </span>
              </div>
              <Dialog.Close
                asChild
                className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated shrink-0"
              >
                <button type="button" title="关闭预检" aria-label="关闭预检">
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </header>

            <div className="px-base py-tight border-b border-border-subtle flex items-center gap-base shrink-0">
              <span className="flex items-center gap-micro text-caption text-status-success">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {summary.pass} 通过
              </span>
              <span className="text-border-strong">·</span>
              <span className="flex items-center gap-micro text-caption text-status-warning">
                <AlertTriangle className="w-3.5 h-3.5" />
                {summary.warn} 警告
              </span>
              <span className="text-border-strong">·</span>
              <span className="flex items-center gap-micro text-caption text-status-error">
                <XCircle className="w-3.5 h-3.5" />
                {summary.fail} 失败(阻断)
              </span>
              <span className="ml-auto text-micro text-text-muted font-mono">
                共 {items.length} 项
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-base flex flex-col gap-snug">
              {loading && (
                <div className="rounded-md border border-border-subtle bg-surface-base px-snug py-base flex flex-col items-center gap-micro">
                  <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
                  <span className="text-caption text-text-secondary">正在实算预检(读取产物、探测片尾、检查环境)…</span>
                </div>
              )}

              {!loading && offlineReason && (
                <div className="rounded-md border border-status-warning/30 bg-status-warning/[0.06] px-snug py-snug flex items-start gap-snug">
                  <Info className="w-4 h-4 text-status-warning mt-micro shrink-0" />
                  <span className="text-caption text-text-secondary leading-relaxed">{offlineReason}</span>
                </div>
              )}

              {/* 产线未跑:这是「未判定」而不是「失败」,给出可自愈的出口 */}
              {showEmpty && (
                <div className="rounded-md border border-brand-primary/30 bg-brand-primary/[0.05] px-snug py-base flex flex-col gap-snug">
                  <div className="flex items-start gap-snug">
                    <Info className="w-4 h-4 text-brand-primary mt-micro shrink-0" />
                    <div className="flex flex-col gap-micro min-w-0">
                      <span className="text-caption font-semibold text-text-primary">
                        尚未运行产线 · 以下检查项无产物可判
                      </span>
                      <span className="text-micro text-text-secondary leading-relaxed">
                        {report?.unrunCount ?? 0} 项依赖 offsets.json / plan.tsv 等产线产物,当前标为「未运行(数据缺失)」,不是失败。
                        请回到导入页第 2 步运行产线,再点「重新检查」查看真实判定。
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-snug">
                    {showGoRun && onGoRunPipeline && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={onGoRunPipeline}
                        className="px-snug py-tight rounded-md bg-brand-primary text-text-inverse text-caption font-semibold flex items-center gap-micro hover:brightness-110"
                      >
                        <Play className="w-3.5 h-3.5" />
                        去跑产线
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => setRecheckToken((token) => token + 1)}
                      className="px-snug py-tight rounded-md border border-border-subtle text-caption text-text-secondary flex items-center gap-micro hover:text-text-primary"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      重新检查
                    </button>
                  </div>
                </div>
              )}

              {sections.map((section) => (
                <section key={section.title} className="flex flex-col gap-snug">
                  <span className="text-caption text-text-secondary font-semibold tracking-wide">
                    {section.title}
                  </span>
                  {section.rows.map((item, i) => (
                    <div
                      key={item.id}
                      className={`u-stagger-in rounded-md border px-snug py-snug flex flex-col gap-micro ${statusTone(item.status)}`}
                      style={{ animationDelay: `${i * 22}ms` }}
                    >
                      <div className="flex items-center gap-snug">
                        <span className="shrink-0 flex items-center">
                          <StatusDot status={item.status} />
                        </span>
                        <span className="text-caption font-semibold text-text-primary flex-1 min-w-0">
                          {item.label}
                        </span>
                        <span className="px-micro py-micro rounded-sm border border-border-subtle text-micro text-text-muted shrink-0">
                          {SCOPE_BY_ID[item.id] ?? '检查'}
                        </span>
                      </div>
                      <span className="text-micro text-text-secondary leading-relaxed pl-[18px]">
                        {item.detail}
                      </span>
                    </div>
                  ))}
                </section>
              ))}

              {!loading && items.length > 0 && (
                <div className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex items-start gap-snug">
                  <ShieldAlert className="w-3.5 h-3.5 text-brand-primary mt-micro shrink-0" />
                  <span className="text-micro text-text-muted leading-relaxed">
                    阈值口径:相邻切点重叠 ≤60% 警告 / &gt;65% 阻断;片尾复用 ≤6 次/段 警告 / &gt;8 次/段 阻断;
                    磁盘 ≥10GB;混档差 1–2px 走对齐裁切。当前版本不自动执行兜底动作,警告项需在产线/建稿阶段按报告人工处理。
                  </span>
                </div>
              )}
            </div>

            <footer className="px-base py-tight border-t border-border-subtle flex items-center justify-between gap-base shrink-0">
              <span className="text-micro text-text-muted flex items-center gap-micro">
                <Info className="w-3.5 h-3.5" />
                {footer}
              </span>
              <div className="flex items-center gap-snug">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-snug py-tight rounded-md border border-border-subtle text-caption text-text-secondary hover:text-text-primary transition-colors"
                >
                  返回检查
                </button>
                <button
                  type="button"
                  disabled={blocked}
                  onClick={handleContinue}
                  className={`px-base py-tight rounded-md text-caption font-semibold flex items-center gap-micro transition-all ${
                    blocked
                      ? 'bg-surface-elevated text-text-muted border border-border-subtle cursor-not-allowed opacity-60'
                      : 'bg-brand-primary text-text-inverse hover:brightness-110 active:scale-[0.98]'
                  }`}
                >
                  {from === 'import' ? '继续,开始理解' : '继续,按此建稿'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </footer>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
