import { useAiStore } from '../stores/ai.store';
import { Sparkles, X } from 'lucide-react';

/**
 * AI 工作台(M2):内容级 AI(高光候选 / 剧情三段 / 高光旁白)M1/M2 未实现,
 * 整块替换为灰卡占位;原演示文案、固定候选列表、剧情三段示例与旁白生成全部删除,
 * 不再内置任何外链图片或假运行进度。
 */
export function AiWorkbench() {
  const open = useAiStore((s) => s.open);
  const setOpen = useAiStore((s) => s.setOpen);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40">
      {/* 遮罩 200ms 淡入 */}
      <div
        className="absolute inset-0 bg-surface-base/55 u-overlay-in"
        onClick={() => setOpen(false)}
      />

      <aside className="absolute right-0 top-0 bottom-0 w-[480px] max-w-[92vw] bg-surface-raised border-l border-border-strong shadow-2xl u-drawer-in flex flex-col">
        <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
          <span className="text-body font-semibold text-text-primary flex items-center gap-micro">
            <Sparkles className="w-4 h-4 text-brand-primary" />
            AI 工作台
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="u-focus w-6 h-6 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
            aria-label="关闭 AI 工作台"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-snug flex flex-col">
          {/* 内容级分析占位灰卡:三个子能力均未接 */}
          <div className="bg-surface-base/60 border border-border-subtle rounded-xl p-snug flex flex-col gap-micro">
            <span className="text-caption font-semibold text-text-secondary">
              未接：内容级分析未做（M3/M4 视需求）
            </span>
            <p className="ui-text-micro text-text-muted leading-relaxed">
              M1/M2 产线仅输出机制级排条（plan.tsv 切点与 subs_abs 台词）。以下内容级能力当前版本未接入，界面不提供演示数据。
            </p>
            <ul className="flex flex-col gap-micro text-micro text-text-muted">
              <li>— 高光候选：未接</li>
              <li>— 剧情三段：未接</li>
              <li>— 高光旁白：未接</li>
            </ul>
          </div>
        </div>

        <footer className="px-base py-snug border-t border-border-subtle text-micro text-text-muted leading-relaxed shrink-0">
          接入后：模型取自设置里绑定的模型，全部在本机运行。
        </footer>
      </aside>
    </div>
  );
}
