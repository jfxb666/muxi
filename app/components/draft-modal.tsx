import React, { useState } from 'react';
import { Dialog } from 'radix-ui';
import { X, Film, Check, ShieldCheck } from 'lucide-react';

interface DraftModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

interface SliceDraftRow {
  idx: string;
  start: string;
  ending: string;
  dur: string;
}

const sliceDraftRows: SliceDraftRow[] = [
  { idx: '01', start: '你是我见过最倔强的人，但今天你走不出这扇门。', ending: '片尾 1', dur: '04:23' },
  { idx: '02', start: '我知道了，所有真相原来从一开始就是个谎言。', ending: '片尾 2', dur: '03:58' },
  { idx: '03', start: '沈总，请自重，我们早就没有任何关系了。', ending: '片尾 3', dur: '03:45' },
  { idx: '04', start: '这份亲子鉴定，你到底还要隐瞒全家族多久？', ending: '片尾 4', dur: '04:02' },
  { idx: '05', start: '别以为签了协议就能翻案，你还太嫩了。', ending: '片尾 1', dur: '03:30' },
  { idx: '06', start: '三年牢狱之灾，今天终于到了结清的日子。', ending: '片尾 2', dur: '03:11' },
  { idx: '07', start: '把婚戒摘下来，她不配戴我母亲传下的遗物。', ending: '片尾 3', dur: '04:15' },
  { idx: '08', start: '爸，您睁开眼看看，到底谁才是您的亲生骨肉！', ending: '片尾 4', dur: '03:50' },
  { idx: '09', start: '谁敢动她一根手指，我让整座城陪葬。', ending: '片尾 1', dur: '04:30' },
  { idx: '10', start: '当年车祸的刹车线，明明是你亲手剪断的！', ending: '片尾 2', dur: '03:40' },
  { idx: '11', start: '我给你最后三秒钟，交出公章或者跳下去。', ending: '片尾 3', dur: '04:05' },
  { idx: '12', start: '真千金回国第一天，所有财产全部冻结。', ending: '片尾 4', dur: '03:52' },
  { idx: '13', start: '原来你一直在演戏，骗了我整整十年！', ending: '片尾 1', dur: '03:22' },
  { idx: '14', start: '顾总，实验室样本匹配率是百分之九十九点九！', ending: '片尾 2', dur: '04:10' },
  { idx: '15', start: '只要你肯回头，顾家少夫人的位置永远是你的。', ending: '片尾 3', dur: '03:44' },
];

export function DraftModal({ isOpen, onClose, onConfirm }: DraftModalProps) {
  const [draftName, setDraftName] = useState('短剧切片_20260115_v1');
  const [isLegalConfirmed, setIsLegalConfirmed] = useState(false);

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="u-overlay-in fixed inset-0 z-50 bg-surface-base/70 backdrop-blur-md" />
        {/* Content 只做全屏定位壳（pointer-events 穿透到遮罩）；面板由内层承担，焦点圈定范围是整层 */}
        <Dialog.Content
          aria-describedby={undefined}
          className="ui-dlg-panel u-overlay-in fixed inset-0 z-50 flex items-center justify-center p-base pointer-events-none"
        >
          <div className="u-modal-in pointer-events-auto w-[560px] max-w-[94vw] bg-surface-raised border border-border-strong rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-64px)]">
            {/* Modal Header */}
            <div className="px-base py-tight border-b border-border-subtle flex items-center justify-between bg-surface-base">
              <div className="flex items-center gap-tight">
                <div className="w-7 h-7 rounded-md bg-brand-primary/20 text-brand-primary flex items-center justify-center">
                  <Film className="w-4 h-4" />
                </div>
                <div>
                  <Dialog.Title asChild>
                    <h3 className="font-semibold text-body-lg text-text-primary">生成剪映草稿</h3>
                  </Dialog.Title>
                  <p className="text-caption text-text-muted">写入本地剪映工程，保持无损画质</p>
                </div>
              </div>
              <Dialog.Close
                asChild
                className="w-7 h-7 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
              >
                <button type="button" title="关闭弹窗" aria-label="关闭弹窗">
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>

            {/* Modal Body */}
            <div className="p-base space-y-base text-body flex-1 min-h-0 overflow-y-auto">
              {/* Draft Name Input */}
              <div>
                <label className="block text-caption text-text-secondary mb-micro font-medium" htmlFor="draft-modal-name">
                  草稿工程名称
                </label>
                <input
                  id="draft-modal-name"
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full bg-surface-base border border-border-subtle rounded-md px-snug py-micro text-body text-text-primary focus:border-brand-primary focus:ring-1 focus:ring-brand-primary focus:outline-none font-mono"
                />
              </div>

              {/* Readonly Specs Table */}
              <div className="bg-surface-base rounded-md border border-border-subtle p-snug space-y-tight text-caption">
                <div className="flex justify-between items-center py-micro border-b border-border-subtle/50">
                  <span className="text-text-muted">输出时间线数量</span>
                  <span className="font-semibold text-text-primary font-mono">共 15 条切片草稿</span>
                </div>
                <div className="flex justify-between items-center py-micro border-b border-border-subtle/50">
                  <span className="text-text-muted">画布尺寸与降档策略</span>
                  <span className="text-text-secondary font-mono">1280×720 (自动降档至同剧最低规格，避免黑边)</span>
                </div>
                <div className="py-micro">
                  <span className="text-text-muted block mb-micro">片尾挂载分布详情</span>
                  <div className="grid grid-cols-2 gap-micro text-micro text-text-secondary font-mono">
                    <div className="p-micro bg-surface-raised rounded border border-border-subtle">
                      第 1–4 条 → 片尾 1 (反转留钩子)
                    </div>
                    <div className="p-micro bg-surface-raised rounded border border-border-subtle">
                      第 5–8 条 → 片尾 2 (热血打脸高燃)
                    </div>
                    <div className="p-micro bg-surface-raised rounded border border-border-subtle">
                      第 9–12 条 → 片尾 3 (虐心情感告白)
                    </div>
                    <div className="p-micro bg-surface-raised rounded border border-border-subtle">
                      第 13–15 条 → 片尾 4 (全剧完结高光)
                    </div>
                  </div>
                </div>
              </div>

              {/* Scrollable Slice Draft Detail Preview (15 rows) */}
              <div className="space-y-tight">
                <div className="flex items-center justify-between">
                  <span className="text-caption font-semibold text-text-primary">切片草稿明细（15 条）</span>
                  <span className="text-micro text-text-muted font-mono">可滚动查看全部</span>
                </div>
                <div className="max-h-[160px] overflow-y-auto rounded-md border border-border-subtle divide-y divide-border-subtle">
                  {sliceDraftRows.map((row, i) => (
                    <div
                      key={row.idx}
                      className={`grid grid-cols-12 items-center py-tight px-micro text-caption gap-tight ${
                        i % 2 === 0 ? 'bg-surface-base' : 'bg-surface-raised'
                      }`}
                    >
                      <div className="col-span-1 font-mono text-text-muted">{`#${row.idx}`}</div>
                      <div className="col-span-6 text-text-secondary truncate" title={row.start}>
                        {row.start}
                      </div>
                      <div className="col-span-3 text-brand-primary text-micro font-mono">{row.ending}</div>
                      <div className="col-span-2 text-right font-mono text-text-muted">{row.dur}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Legal Checkbox */}
              <label className="flex items-start gap-snug cursor-pointer select-none group p-snug rounded-md bg-surface-elevated/40 border border-border-subtle">
                <input
                  type="checkbox"
                  checked={isLegalConfirmed}
                  onChange={(e) => setIsLegalConfirmed(e.target.checked)}
                  className="mt-1 rounded border-border-strong text-brand-primary focus:ring-brand-primary bg-surface-base"
                />
                <div className="text-caption text-text-secondary leading-snug group-hover:text-text-primary">
                  <span className="font-medium text-text-primary flex items-center gap-micro">
                    <ShieldCheck className="w-3.5 h-3.5 text-status-success" />
                    我确认素材来源合法且拥有剪辑再分发授权
                  </span>
                  <p className="text-micro text-text-muted mt-micro">
                    工具仅在本地执行音频理解与关键帧定位，不上传未经许可的短剧母带至公网。
                  </p>
                </div>
              </label>
            </div>

            {/* Modal Footer */}
            <div className="px-base py-tight border-t border-border-subtle bg-surface-base flex justify-end gap-snug">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="px-base py-tight bg-surface-elevated hover:bg-border-subtle text-text-primary rounded-md text-caption font-medium border border-border-subtle transition-colors"
                >
                  取消
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={!isLegalConfirmed}
                onClick={() => {
                  if (isLegalConfirmed) {
                    onConfirm();
                  }
                }}
                className={`px-base py-tight rounded-md text-caption font-semibold flex items-center gap-micro transition-all ${
                  isLegalConfirmed
                    ? 'bg-brand-primary hover:brightness-110 text-text-inverse shadow-sm active:scale-[0.98]'
                    : 'bg-surface-elevated text-text-muted border border-border-subtle cursor-not-allowed opacity-60'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                生成剪映草稿工程
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
