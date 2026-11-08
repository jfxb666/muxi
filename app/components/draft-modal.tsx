import React, { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { X, Film, Check, ShieldCheck } from 'lucide-react';

/** 切点展示行:由调用方从 app.store(timelineCuts/specDraftRows)派生,本组件零假数据 */
export interface DraftCutRow {
  idx: number;
  epRange: string;
  duration: string;
  tail: string;
  endingExpected: number | null;
}

interface DraftModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** 真实切点行(app.store.timelineCuts 派生);空 = 尚未运行产线 */
  cuts: DraftCutRow[];
  /** 真实草稿名(spec.draftName) */
  draftName?: string;
  /** 真实画布文本(如 1080×1920);未运行为空 */
  canvasText?: string;
}

export function DraftModal({ isOpen, onClose, onConfirm, cuts, draftName, canvasText }: DraftModalProps) {
  const [name, setName] = useState('');
  const [isLegalConfirmed, setIsLegalConfirmed] = useState(false);

  // 每次打开时以真实草稿名回填输入框(产线 spec.draftName;未运行为空)
  useEffect(() => {
    if (isOpen) setName(draftName || '');
  }, [isOpen, draftName]);

  // 片尾挂载分布:按 tail 段号分组实算(连续区间合并),预计时长取 spec_draft 对应段
  const distribution = (() => {
    const byTail = new Map<string, DraftCutRow[]>();
    for (const row of cuts) {
      if (!row.tail) continue;
      const list = byTail.get(row.tail) ?? [];
      list.push(row);
      byTail.set(row.tail, list);
    }
    return [...byTail.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([tail, rows]) => {
        const nos = rows.map((r) => r.idx).sort((a, b) => a - b);
        const expected = rows.find((r) => r.endingExpected != null)?.endingExpected ?? null;
        return { tail, count: rows.length, range: `${nos[0]}–${nos[nos.length - 1]}`, expected };
      });
  })();

  const hasCuts = cuts.length > 0;

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="u-overlay-in fixed inset-0 z-50 bg-surface-base/70 backdrop-blur-md" />
        {/* Content 只做全屏定位壳(pointer-events 穿透到遮罩);面板由内层承担,焦点圈定范围是整层 */}
        <Dialog.Content
          aria-describedby={undefined}
          className="ui-dlg-panel u-overlay-in fixed inset-0 z-50 flex items-center justify-center p-base pointer-events-none"
        >
          <div className="u-modal-in pointer-events-auto w-[560px] max-w-[94vw] bg-surface-raised border border-border-strong rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-64px)]">
            {/* Modal Header */}
            <div className="px-base py-tight border-b border-border-subtle flex items-center justify-between bg-surface-base">
              <div className="flex items-center gap-tight">
                <div className="w-7 h-7 rounded-sm bg-brand-primary/20 text-brand-primary flex items-center justify-center">
                  <Film className="w-4 h-4" />
                </div>
                <div>
                  <Dialog.Title asChild>
                    <h3 className="font-semibold text-body-lg text-text-primary">生成剪映草稿</h3>
                  </Dialog.Title>
                  <p className="text-caption text-text-muted">写入本地剪映工程,保持无损画质</p>
                </div>
              </div>
              <Dialog.Close
                asChild
                className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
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
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={hasCuts ? '' : '尚未生成切点'}
                  className="w-full bg-surface-base border border-border-subtle rounded-sm px-snug py-micro text-body text-text-primary focus:border-brand-primary focus:ring-1 focus:ring-brand-primary focus:outline-none font-mono"
                />
              </div>

              {/* Readonly Specs(全部来自产线产物;未运行为空态,不造假) */}
              <div className="bg-surface-base rounded-md border border-border-subtle p-snug space-y-tight text-caption">
                <div className="flex justify-between items-center py-micro border-b border-border-subtle/50">
                  <span className="text-text-muted">输出时间线数量</span>
                  <span className="font-semibold text-text-primary font-mono">
                    {hasCuts ? `共 ${cuts.length} 条切片草稿` : '—(尚未运行产线)'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-micro border-b border-border-subtle/50">
                  <span className="text-text-muted">画布尺寸</span>
                  <span className="text-text-secondary font-mono">{canvasText || '—'}</span>
                </div>
                {hasCuts && distribution.length > 0 && (
                  <div className="py-micro">
                    <span className="text-text-muted block mb-micro">片尾挂载分布(实算)</span>
                    <div className="grid grid-cols-2 gap-micro text-micro text-text-secondary font-mono">
                      {distribution.map((d) => (
                        <div key={d.tail} className="p-micro bg-surface-raised rounded-sm border border-border-subtle">
                          第 {d.range} 条 → {d.tail}({d.count} 条{d.expected != null ? `,预计 ${d.expected}s` : ''})
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Scrollable Slice Draft Detail(真实切点行) */}
              <div className="space-y-tight">
                <div className="flex items-center justify-between">
                  <span className="text-caption font-semibold text-text-primary">切片草稿明细{hasCuts ? `(共 ${cuts.length} 条)` : ''}</span>
                  <span className="text-micro text-text-muted font-mono">可滚动查看全部</span>
                </div>
                {hasCuts ? (
                  <div className="max-h-[160px] overflow-y-auto rounded-sm border border-border-subtle divide-y divide-border-subtle">
                    {cuts.map((row) => (
                      <div
                        key={row.idx}
                        className="grid grid-cols-12 items-center h-8 px-micro text-caption gap-tight odd:bg-surface-base even:bg-surface-raised"
                      >
                        <div className="col-span-1 font-mono text-text-muted">{`#${String(row.idx).padStart(2, '0')}`}</div>
                        <div className="col-span-5 text-text-secondary font-mono truncate" title={row.epRange}>
                          {row.epRange}
                        </div>
                        <div className="col-span-4 text-text-muted text-micro font-mono truncate" title={row.tail ? `片尾 ${row.tail}` : '未分配片尾'}>
                          {row.tail ? `片尾 ${row.tail}` : '— 未分配'}
                        </div>
                        <div className="col-span-2 text-right font-mono text-text-muted">{row.duration}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-md border border-border-subtle bg-surface-base p-base text-caption text-text-muted">
                    尚未生成切点:先在导入页运行产线(生成切点 → 建稿),再回到这里生成剪映草稿工程。
                  </div>
                )}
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
                    工具仅在本地执行音频理解与关键帧定位,不上传未经许可的短剧母带至公网。
                  </p>
                </div>
              </label>
            </div>

            {/* Modal Footer */}
            <div className="px-base py-tight border-t border-border-subtle bg-surface-base flex justify-end gap-snug">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="px-base py-tight bg-surface-elevated hover:bg-border-subtle text-text-primary rounded-sm text-caption font-medium border border-border-subtle transition-colors"
                >
                  取消
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={!isLegalConfirmed || !hasCuts}
                title={!hasCuts ? '尚未生成切点,无法建稿' : undefined}
                onClick={() => {
                  if (isLegalConfirmed && hasCuts) {
                    onConfirm();
                  }
                }}
                className={`px-base py-tight rounded-sm text-caption font-semibold flex items-center gap-micro transition-all ${
                  isLegalConfirmed && hasCuts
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
