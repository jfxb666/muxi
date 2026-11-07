import { useMemo } from 'react';
import { useAppStore } from '../stores/app.store';
import { useStartStore, ORIENTATION_LABEL } from '../stores/start.store';
import { materialPreflightFor, preflightSummary, type PreflightItem } from '../data/preflight';
import { AlertTriangle, ArrowRight, CheckCircle2, Info, ShieldAlert, X, XCircle } from 'lucide-react';

const rangeOf = (epRange: string): [number, number] => {
  const nums = epRange.match(/\d+/g);
  if (!nums || nums.length === 0) return [0, 0];
  const start = Number(nums[0]);
  const end = nums.length > 1 ? Number(nums[1]) : start;
  return [start, end];
};

interface PreflightProps {
  onClose: () => void;
  onContinue?: () => void;
  /** 入口来源：导入页（开跑前）/ 剪辑页（建稿前复核） */
  from: 'import' | 'cut';
}

export function Preflight({ onClose, onContinue, from }: PreflightProps) {
  const cuts = useAppStore((s) => s.timelineCuts);
  const orientation = useStartStore((s) => s.canvasOrientation);

  const items = useMemo<PreflightItem[]>(() => {
    const material = materialPreflightFor(orientation);

    const uniqueEndings = new Set(cuts.map((c) => c.endLine)).size;
    const dupCount = cuts.length - uniqueEndings;
    const dupRows = cuts.filter((c, i) => cuts.findIndex((o) => o.endLine === c.endLine) !== i);

    let overlapCount = 0;
    for (let i = 1; i < cuts.length; i += 1) {
      const [, prevEnd] = rangeOf(cuts[i - 1].epRange);
      const [nextStart] = rangeOf(cuts[i].epRange);
      if (nextStart <= prevEnd) overlapCount += 1;
    }

    const segments = new Set<number>();
    cuts.forEach((c) => {
      const [a, b] = rangeOf(c.epRange);
      for (let n = a; n <= b; n += 1) segments.add(n);
    });
    const reuse = segments.size ? cuts.length / Math.max(1, segments.size / 3.3) : cuts.length;

    const halfEnding = cuts.filter((c) => (c.statusText ?? '').includes('切半句'));

    const editorial: PreflightItem[] = [
      {
        id: 'ending-unique',
        title: '结尾句唯一性',
        scope: '排片',
        level: dupCount > 0 ? 'warn' : 'pass',
        detail:
          dupCount > 0
            ? `${dupCount} 条结尾句重复（${dupRows.map((r) => `T${r.index}`).join('、')}）`
            : `${uniqueEndings}/${cuts.length} 条结尾句互不重复`,
        fallback:
          dupCount > 0
            ? '重复条目在切点表里改成「次选落点」，建稿前先换一句再建；不自动改写台词'
            : '无需兜底；建稿时按此顺序写切点表',
        annotation: dupCount > 0 ? `${dupCount} 条结尾句重复待改` : undefined,
      },
      {
        id: 'adjacent-overlap',
        title: '相邻条数集区间重叠',
        scope: '排片',
        level: overlapCount > 0 ? 'warn' : 'pass',
        detail:
          overlapCount > 0
            ? `${overlapCount} 处相邻条共用同一集（同一集被切进两条）`
            : `0 处相邻重叠（阈值 ≤ 1 处，当前 ${overlapCount} 处）`,
        fallback:
          overlapCount > 0
            ? '重叠集只保留在前一条的结尾，后一条从下一集起切；避免两个版本互相剧透'
            : '无需兜底',
        annotation: overlapCount > 0 ? `${overlapCount} 处相邻重叠已收口` : undefined,
      },
      {
        id: 'reuse-factor',
        title: '素材复用倍数',
        scope: '排片',
        level: reuse > 4 ? 'warn' : 'pass',
        detail: `15 条 / ${Array.from(segments).length} 集素材，平均复用 ${reuse.toFixed(1)}×（阈值 ≤ 4×）`,
        fallback: reuse > 4 ? '复用超过 4× 会在同一天被平台判重；先扩充素材或减少条数' : '无需兜底',
        annotation: reuse > 4 ? `复用 ${reuse.toFixed(1)}× 偏高` : undefined,
      },
      {
        id: 'half-ending',
        title: '结尾句被截半',
        scope: '排片',
        level: halfEnding.length > 0 ? 'warn' : 'pass',
        detail:
          halfEnding.length > 0
            ? `${halfEnding.length} 条结尾停在半句（${halfEnding.map((r) => `T${r.index}`).join('、')}）`
            : '0 条结尾被截半',
        fallback:
          halfEnding.length > 0
            ? '在切点表里延长 0.5–1.2s 到句末；延不了就换落点，不允许硬切半句'
            : '无需兜底',
        annotation: halfEnding.length > 0 ? `${halfEnding.length} 条结尾半句待延` : undefined,
      },
    ];

    return [...material, ...editorial];
  }, [cuts, orientation]);

  const summary = preflightSummary(items);

  const handleContinue = () => {
    onContinue?.();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-base">
      <div className="u-overlay-in absolute inset-0 bg-black/60" onClick={onClose} />

      <div className="u-scale-in relative w-[880px] max-w-[96vw] max-h-[90vh] bg-surface-raised border border-border-subtle rounded-xl shadow-xl flex flex-col overflow-hidden">
        <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
          <div className="flex flex-col gap-micro min-w-0">
            <span className="text-caption text-text-muted">
              {from === 'import' ? '开跑前预检' : '建稿前复核'} · {ORIENTATION_LABEL[orientation]}项目
            </span>
            <span className="text-body font-semibold text-text-primary">预检清单与自动兜底</span>
            <span className="text-micro text-text-muted leading-relaxed">
              逐项给出通过 / 警告 / 失败。命中项写明会怎么兜底，兜底结果会标注到后续排片与建稿报告里；失败项会阻断开跑。
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated shrink-0"
            title="关闭预检"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="px-base py-tight border-b border-border-subtle flex items-center gap-base shrink-0">
          <span className="flex items-center gap-micro text-caption text-status-success">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {summary.pass} 通过
          </span>
          <span className="text-border-strong">·</span>
          <span className="flex items-center gap-micro text-caption text-status-warning">
            <AlertTriangle className="w-3.5 h-3.5" />
            {summary.warn} 警告（按兜底自动处理）
          </span>
          <span className="text-border-strong">·</span>
          <span className="flex items-center gap-micro text-caption text-status-error">
            <XCircle className="w-3.5 h-3.5" />
            {summary.fail} 失败（阻断）
          </span>
          <span className="ml-auto text-micro text-text-muted font-mono">
            共 {items.length} 项
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-base flex flex-col gap-snug">
          {items.map((item, i) => {
            const icon =
              item.level === 'pass' ? (
                <CheckCircle2 className="w-4 h-4 text-status-success" />
              ) : item.level === 'warn' ? (
                <AlertTriangle className="w-4 h-4 text-status-warning" />
              ) : (
                <XCircle className="w-4 h-4 text-status-error" />
              );
            const tone =
              item.level === 'pass'
                ? 'border-border-subtle bg-surface-base'
                : item.level === 'warn'
                  ? 'border-status-warning/30 bg-status-warning/[0.06]'
                  : 'border-status-error/40 bg-status-error/10';
            return (
              <div
                key={item.id}
                className={`u-stagger-in rounded-lg border px-snug py-snug flex flex-col gap-micro ${tone}`}
                style={{ animationDelay: `${i * 22}ms` }}
              >
                <div className="flex items-center gap-snug">
                  {icon}
                  <span className="text-caption font-semibold text-text-primary flex-1 min-w-0">{item.title}</span>
                  <span className="px-micro py-micro rounded border border-border-subtle text-micro text-text-muted">
                    {item.scope}
                  </span>
                  {item.annotation && (
                    <span className="px-micro py-micro rounded bg-brand-primary/15 border border-brand-primary/35 text-micro text-brand-primary">
                      结果标注：{item.annotation}
                    </span>
                  )}
                </div>
                <span className="text-micro text-text-secondary leading-relaxed pl-[26px]">{item.detail}</span>
                <span className="text-micro text-text-muted leading-relaxed pl-[26px] flex items-start gap-micro">
                  <ArrowRight className="w-3 h-3 mt-micro shrink-0 text-brand-primary/80" />
                  {item.fallback}
                </span>
              </div>
            );
          })}

          <div className="rounded-lg border border-border-subtle bg-surface-base px-snug py-tight flex items-start gap-snug">
            <ShieldAlert className="w-3.5 h-3.5 text-brand-primary mt-micro shrink-0" />
            <span className="text-micro text-text-muted leading-relaxed">
              兜底不改变创作意图：对齐裁切只动 1–2px、片尾只加边不裁内容、BGM 集只是不能用于收口、帧率不同只重算时间基。
              归一化副本与快照都会留档，建稿报告里逐项记录实际执行了什么。
            </span>
          </div>
        </div>

        <footer className="px-base py-tight border-t border-border-subtle flex items-center justify-between gap-base shrink-0">
          <span className="text-micro text-text-muted flex items-center gap-micro">
            <Info className="w-3.5 h-3.5" />
            {summary.fail > 0 ? '存在失败项，处理后再开跑' : '警告项将按上面的兜底自动执行'}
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
              disabled={summary.fail > 0}
              onClick={handleContinue}
              className={`px-base py-tight rounded-md text-caption font-semibold flex items-center gap-micro transition-all ${
                summary.fail > 0
                  ? 'bg-surface-elevated text-text-muted border border-border-subtle cursor-not-allowed opacity-60'
                  : 'bg-brand-primary text-text-inverse hover:brightness-110 active:scale-[0.98]'
              }`}
            >
              {from === 'import' ? '继续，开始理解' : '继续，按此建稿'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
