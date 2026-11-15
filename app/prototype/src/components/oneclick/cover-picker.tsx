/**
 * W4.2 封面帧选择器:从组合抽帧(sampleFrames 复用)选封面 + 大字模板叠加预览。
 * 纯展示与选择;选中结果通过 onConfirm 回传给导出区(随出包请求落 covers/)。
 * 模板布局常量与主进程 cover-overlay.cjs 同域(归一化盒),这里只做渲染。
 */
import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { Image, Loader2, RefreshCw, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { desktop, type ComboItem, type SampleFrame } from '../../desktop/bridge';
import { EmptyState } from '../ui/empty-state';

/** 与 electron/lib/cover-overlay.cjs COVER_TEMPLATES 同域(渲染层只读) */
const COVER_TEMPLATES = [
  { id: 'title-top', label: '标题置顶' },
  { id: 'title-center', label: '大字居中' },
  { id: 'title-bottom', label: '底部横幅' },
] as const;

export type CoverTemplateId = (typeof COVER_TEMPLATES)[number]['id'];

export interface CoverPickResult {
  comboNo: number;
  frame: SampleFrame;
  templateId: CoverTemplateId;
}

interface CoverPickerProps {
  combo: ComboItem;
  onClose: () => void;
  onConfirm: (result: CoverPickResult) => void;
}

/** 大字模板布局(归一化 0~1,与 cover-overlay.cjs 一致) */
const LAYOUT: Record<CoverTemplateId, { title: string; topics: string; titleClass: string }> = {
  'title-top': { title: 'top-[6%] left-[6%] right-[6%]', topics: 'top-[30%] left-[6%] right-[6%]', titleClass: 'text-xl' },
  'title-center': { title: 'top-[40%] left-[8%] right-[8%]', topics: 'top-[68%] left-[8%] right-[8%]', titleClass: 'text-2xl' },
  'title-bottom': { title: 'bottom-[8%] left-[6%] right-[6%]', topics: 'bottom-[2%] left-[6%] right-[6%]', titleClass: 'text-xl' },
};

export function CoverPicker({ combo, onClose, onConfirm }: CoverPickerProps): JSX.Element {
  const [frames, setFrames] = useState<SampleFrame[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<SampleFrame | null>(null);
  const [templateId, setTemplateId] = useState<CoverTemplateId>('title-center');
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    if (!desktop?.sampleFrames) {
      setError('封面抽帧需要桌面应用内的本地 ffmpeg,浏览器预览不可用。');
      setFrames([]);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await desktop.sampleFrames({ count: 12 });
      setFrames(result.frames || []);
      if (!result.ok) setError(result.reason || '没有可用抽样帧。');
    } catch (cause) {
      setError(`抽帧失败:${String((cause as Error)?.message || cause)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, reloadKey]);

  const okFrames = frames.filter((frame) => frame.ok && frame.url);
  const layout = LAYOUT[templateId];

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="u-overlay-in fixed inset-0 z-[60] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="ui-dlg-panel fixed inset-0 z-[60] flex items-center justify-center p-base pointer-events-none"
        >
          <div data-testid="cover-picker" className="u-modal-in pointer-events-auto relative w-[760px] max-w-[94vw] max-h-[88vh] bg-surface-raised border border-border-subtle rounded-xl shadow-xl flex flex-col overflow-hidden">
            <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
              <div className="flex flex-col gap-micro min-w-0">
                <span className="text-caption text-text-muted">组合 #{combo.no} · 封面帧选择</span>
                <Dialog.Title asChild>
                  <span className="text-body font-semibold text-text-primary">选一帧做封面,叠大字模板</span>
                </Dialog.Title>
              </div>
              <div className="flex items-center gap-tight shrink-0">
                <button
                  type="button"
                  data-testid="cover-reload"
                  onClick={() => setReloadKey((k) => k + 1)}
                  disabled={loading}
                  className="u-press u-focus px-snug py-micro rounded-md border border-border-subtle text-caption text-text-secondary hover:text-brand-primary disabled:opacity-50 flex items-center gap-micro"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  重新抽帧
                </button>
                <Dialog.Close
                  asChild
                  className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated shrink-0"
                >
                  <button type="button" title="关闭封面选择" aria-label="关闭封面选择">
                    <X className="w-4 h-4" />
                  </button>
                </Dialog.Close>
              </div>
            </header>

            <div className="flex-1 overflow-auto p-base flex flex-col gap-snug">
              {error ? (
                <p className="rounded-md border border-status-warning/40 bg-status-warning/10 px-snug py-tight text-caption text-status-warning">
                  {error}
                </p>
              ) : null}
              {loading ? (
                <div className="flex items-center justify-center gap-micro py-base text-caption text-text-secondary">
                  <Loader2 className="w-4 h-4 animate-spin" /> 抽帧中…
                </div>
              ) : okFrames.length === 0 ? (
                <EmptyState
                  icon={<Image className="h-6 w-6" />}
                  title="还没有可用的抽帧"
                  description="先在生成条完成一次合成(产出切点表),再回来选封面;或点「重新抽帧」再试。"
                />
              ) : (
                <div data-testid="cover-frames" className="grid grid-cols-4 gap-snug">
                  {okFrames.map((frame) => (
                    <button
                      key={`${frame.no}-${frame.episode}-${frame.at}`}
                      type="button"
                      data-testid={`cover-frame-${frame.no}`}
                      onClick={() => setSelected(frame)}
                      aria-pressed={selected?.no === frame.no && selected?.at === frame.at}
                      className={`relative overflow-hidden rounded-md border-2 u-t-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${
                        selected?.no === frame.no && selected?.at === frame.at
                          ? 'border-brand-primary'
                          : 'border-transparent hover:border-border-strong'
                      }`}
                    >
                      <img src={frame.url} alt={`组合 #${frame.no} 抽帧`} className="block w-full aspect-[9/16] object-cover" />
                      <span className="absolute bottom-0 inset-x-0 bg-black/55 px-micro py-[2px] text-micro text-white u-num">
                        #{frame.no}{frame.episode ? ` · E${frame.episode}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {selected ? (
                <div className="flex flex-col gap-snug">
                  <div className="flex items-center gap-micro">
                    <span className="text-caption text-text-secondary">大字模板</span>
                    <div className="ui-segment" role="group" aria-label="封面模板">
                      {COVER_TEMPLATES.map((template) => (
                        <button
                          key={template.id}
                          type="button"
                          data-testid={`cover-template-${template.id}`}
                          aria-pressed={templateId === template.id}
                          onClick={() => setTemplateId(template.id)}
                        >
                          {template.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {/* 叠加预览:9:16 画布 + 归一化布局盒(与落盘模板同域) */}
                  <div data-testid="cover-preview" className="relative mx-auto w-[220px] aspect-[9/16] overflow-hidden rounded-md border border-border-subtle bg-surface-base">
                    <img src={selected.url} alt="封面预览" className="absolute inset-0 h-full w-full object-cover" />
                    <div className={`absolute ${layout.title} ${layout.titleClass} font-bold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)] leading-snug`}>
                      {projectTitlePreview(combo)}
                    </div>
                    <div className={`absolute ${layout.topics} text-micro font-medium text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]`}>
                      {'#短剧 #精彩片段'}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <footer className="px-base py-snug border-t border-border-subtle flex items-center justify-between gap-base shrink-0">
              <span className="text-micro text-text-muted">
                {selected ? `已选 #${selected.no}${selected.episode ? ` · E${selected.episode}` : ''}` : '点选一帧后可预览模板叠加'}
              </span>
              <button
                type="button"
                data-testid="cover-confirm"
                onClick={() => { if (selected) onConfirm({ comboNo: combo.no, frame: selected, templateId }); }}
                disabled={!selected}
                className="ui-btn ui-btn--primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                用这帧做封面
              </button>
            </footer>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** 封面主标题预览:剧名·钩子短语 + 序号(与 platform-pack 标题正文同构,不含话题) */
const projectTitlePreview = (combo: ComboItem): string => {
  const no = Number(combo.no) || 1;
  return `#${no} ${combo.narration ? combo.narration : ''}`.trim() || `#${no}`;
};
