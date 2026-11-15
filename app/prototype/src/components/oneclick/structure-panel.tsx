/**
 * W5.1 爆款结构库面板（阶段 1 右栏「体检」位）：按题材给结构建议。
 * 数据源：desktop.comboEstimate() 回传的 estimate.structure（combo_planner 接
 * structure_lib 后落盘的摘要）；无题材（auto）→ 引导去选题材；浏览器无桥 → 如实空态。
 * 本组件只读预估结果里的 structure，不另发请求（预估随参数面板 150ms 防抖刷新）。
 */
import type { JSX } from 'react';
import { Clapperboard, Scissors, Sparkles } from 'lucide-react';
import { desktop, type StructureSummary } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { HintLine } from '../settings/help';

const HOOK_FLOW_LABEL: Record<string, string> = {
  conflict: '冲突', reversal: '反转', suspense: '悬念',
  emotion: '情绪', spectacle: '名场面',
};

/** combo_planner 落盘的 hook_flow 形如「冲突（conflict）」;仅含枚举键时用短标签 */
const shortFlowLabel = (line: string): string => {
  const match = line.match(/^(.+?)（([a-z]+)）$/);
  if (match && HOOK_FLOW_LABEL[match[2]]) return HOOK_FLOW_LABEL[match[2]];
  return line;
};

export function StructurePanel({ structure }: { structure: StructureSummary | null | undefined }): JSX.Element {
  const demoId = useOneclickStore((s) => s.demoId);

  if (demoId) {
    return <HintLine tone="muted">演示数据，不参与结构建议。</HintLine>;
  }
  if (!desktop?.comboEstimate) {
    return <HintLine tone="muted">浏览器预览读不到结构建议；请在应用内打开。</HintLine>;
  }
  if (!structure || !structure.genre) {
    return (
      <div className="flex flex-col gap-micro" data-testid="structure-panel-empty">
        <HintLine tone="muted">
          在下方「题材结构」选择题材（逆袭 / 赘婿 / 甜宠 / 复仇），这里会给出该题材的开场钩子、
          钩子类型序列与卡点位置建议，并让组合排序优先贴合题材的结尾钩子。
        </HintLine>
        <HintLine tone="muted">不确定题材就先保持「不指定」，按通用结构出片。</HintLine>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-snug" data-testid="structure-panel">
      <div className="flex items-center justify-between gap-snug">
        <span className="flex items-center gap-micro text-caption font-semibold text-text-primary">
          <Clapperboard className="h-4 w-4 text-brand-primary" aria-hidden="true" />
          题材结构 · {structure.genre}
        </span>
        <span className="rounded-sm border border-brand-primary/30 bg-brand-primary/10 px-micro py-[1px] text-micro font-medium text-brand-primary">
          结构库 v1
        </span>
      </div>

      {structure.openingAdvice ? (
        <p className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-micro leading-relaxed text-text-secondary">
          <Sparkles className="mr-micro inline h-3.5 w-3.5 text-brand-primary" aria-hidden="true" />
          {structure.openingAdvice}
        </p>
      ) : null}

      {Array.isArray(structure.hook_flow) && structure.hook_flow.length > 0 ? (
        <div className="flex flex-col gap-micro">
          <span className="text-micro font-semibold text-text-secondary">钩子类型序列</span>
          <div className="flex flex-wrap items-center gap-micro" data-testid="structure-hook-flow">
            {structure.hook_flow.map((line, index) => (
              <span key={`${index}-${line}`} className="flex items-center gap-micro">
                {index > 0 ? <span className="text-micro text-text-muted">→</span> : null}
                <span className="rounded-sm border border-border-subtle bg-surface-base px-micro py-[1px] text-micro text-text-primary">
                  {shortFlowLabel(line)}
                </span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {Array.isArray(structure.beat_lines) && structure.beat_lines.length > 0 ? (
        <div className="flex flex-col gap-micro">
          <span className="flex items-center gap-micro text-micro font-semibold text-text-secondary">
            <Scissors className="h-3.5 w-3.5 text-brand-primary" aria-hidden="true" />
            卡点位置建议
          </span>
          <ul className="flex flex-col gap-micro" data-testid="structure-beat-lines">
            {structure.beat_lines.map((line, index) => (
              <li key={`${index}-${line}`} className="text-micro leading-relaxed text-text-secondary">
                {line}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
