import { Dialog } from 'radix-ui';
import { Layers, X } from 'lucide-react';
import type { TemplateOrientation } from '../stores/start.store';

/**
 * 合成预览（诚实占位壳）：「模板 × 成片抽样帧」的真实渲染依赖渲染管线，
 * M3 不接、不造抽样帧，也不做冲突计算。模板视频本身已真实落盘（config.template.video），
 * 抠图与 Overlay 注入在产线运行时执行。
 */

interface ComposePreviewProps {
  onClose: () => void;
  /** 当前项目画幅（占位阶段仅用于空态展示，不参与任何预览计算） */
  orientation?: TemplateOrientation;
  /** 建稿入口所在页：导入页 / 剪辑页 */
  from: 'import' | 'cut';
}

export function ComposePreview({ onClose, from }: ComposePreviewProps) {
  // 页面按 composeOpen 条件挂载本组件;Radix 承担焦点圈定 / Esc / 遮罩点击关闭
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="u-overlay-in fixed inset-0 z-[60] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="ui-dlg-panel fixed inset-0 z-[60] flex items-center justify-center p-base pointer-events-none"
        >
          <div className="u-modal-in pointer-events-auto relative w-[640px] max-w-[94vw] bg-surface-raised border border-border-subtle rounded-xl shadow-xl flex flex-col overflow-hidden">
            <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
              <div className="flex flex-col gap-micro min-w-0">
                <span className="text-caption text-text-muted">
                  {from === 'import' ? '导入页 · 建稿前' : '剪辑页 · 建稿前'}合成预览
                </span>
                <Dialog.Title asChild>
                  <span className="text-body font-semibold text-text-primary">模板 × 成片抽样帧</span>
                </Dialog.Title>
              </div>
              <Dialog.Close
                asChild
                className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated shrink-0"
              >
                <button type="button" title="关闭合成预览" aria-label="关闭合成预览">
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </header>

            <div className="flex-1 flex flex-col items-center justify-center gap-snug p-comfortable text-center">
              <div className="w-full max-w-[440px] rounded-lg border border-border-subtle bg-surface-base/60 px-base py-comfortable flex flex-col items-center gap-snug">
                <div className="w-10 h-10 rounded-lg bg-surface-elevated text-text-muted border border-border-subtle flex items-center justify-center">
                  <Layers className="w-5 h-5" />
                </div>
                <span className="text-body font-semibold text-text-secondary">
                  未接:合成抽样帧预览(依赖渲染管线,M4 后评估)
                </span>
                <span className="text-caption text-text-muted leading-relaxed">
                  模板视频的选择已真实写入本机配置(config.template.video),抠图与 Overlay 轨注入在产线运行时执行;
                  把模板元素叠到真实画面上逐帧检查字位、边缘裁切与字幕避让,需要成片渲染能力,当前版本不提供。
                </span>
                <span className="text-micro text-text-muted leading-relaxed font-mono">
                  抽样帧 / 冲突计算 / 底图均未接,不提供演示画面
                </span>
              </div>
            </div>

            <footer className="px-base py-tight border-t border-border-subtle flex items-center justify-end shrink-0">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="px-base py-tight rounded-md border border-border-strong text-caption text-text-secondary hover:bg-surface-elevated transition-all"
                >
                  关闭
                </button>
              </Dialog.Close>
            </footer>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
