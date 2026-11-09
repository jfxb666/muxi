import { useCallback, useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { Layers, X, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { desktop, type SampleFrame } from '../desktop/bridge';
import type { TemplateOrientation } from '../stores/start.store';

/**
 * 建稿前合成预览：按 spec_draft.json 的真实切点，用本机 ffmpeg 抽取每条成片
 * 起点帧，并在布局盒模型上实算模板角标 / 开头旁白 / 原片字幕带是否重叠。
 * 没有桌面桥或没有切点表时给出可执行的下一步，不提供演示画面。
 */

interface ComposePreviewProps {
  onClose: () => void;
  orientation?: TemplateOrientation;
  from: 'import' | 'cut';
}

interface Box {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 归一化坐标：模板角标右上、开头旁白中部偏下、原片字幕带底部 */
const LAYOUT_BOXES: Box[] = [
  { id: 'badge', label: '模板角标', x: 0.70, y: 0.03, w: 0.27, h: 0.11 },
  { id: 'narration', label: '开头旁白', x: 0.15, y: 0.63, w: 0.70, h: 0.09 },
  { id: 'subtitle', label: '原片字幕带', x: 0.05, y: 0.78, w: 0.90, h: 0.17 },
];

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function layoutConflicts(): string[] {
  const found: string[] = [];
  for (let i = 0; i < LAYOUT_BOXES.length; i += 1) {
    for (let j = i + 1; j < LAYOUT_BOXES.length; j += 1) {
      if (overlaps(LAYOUT_BOXES[i], LAYOUT_BOXES[j])) {
        found.push(`${LAYOUT_BOXES[i].label} 与 ${LAYOUT_BOXES[j].label} 区域重叠`);
      }
    }
  }
  return found;
}

export function ComposePreview({ onClose, from, orientation }: ComposePreviewProps) {
  const [frames, setFrames] = useState<SampleFrame[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const conflicts = layoutConflicts();

  const load = useCallback(async () => {
    if (!desktop?.sampleFrames) {
      setError('合成预览需要桌面应用内的本地 ffmpeg 抽帧，浏览器预览不可用。');
      setFrames([]);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await desktop.sampleFrames({ count: 6 });
      setFrames(result.frames || []);
      if (!result.ok) setError(result.reason || '没有可用抽样帧。');
    } catch (cause) {
      setError(`抽帧失败：${String((cause as Error)?.message || cause)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, reloadKey]);

  const okFrames = frames.filter((f) => f.ok && f.url);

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
          <div className="u-modal-in pointer-events-auto relative w-[720px] max-w-[94vw] max-h-[88vh] bg-surface-raised border border-border-subtle rounded-xl shadow-xl flex flex-col overflow-hidden">
            <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
              <div className="flex flex-col gap-micro min-w-0">
                <span className="text-caption text-text-muted">
                  {from === 'import' ? '导入页 · 建稿前' : '剪辑页 · 建稿前'}合成预览
                </span>
                <Dialog.Title asChild>
                  <span className="text-body font-semibold text-text-primary">模板 × 成片抽样帧</span>
                </Dialog.Title>
              </div>
              <div className="flex items-center gap-tight shrink-0">
                <button
                  type="button"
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
                  <button type="button" title="关闭合成预览" aria-label="关闭合成预览">
                    <X className="w-4 h-4" />
                  </button>
                </Dialog.Close>
              </div>
            </header>

            <div className="flex-1 overflow-y-auto p-base flex flex-col gap-base">
              {loading && (
                <div className="text-caption text-text-muted flex items-center gap-tight">
                  <RefreshCw className="w-4 h-4 animate-spin text-brand-primary" />
                  正在按切点表抽取真实帧…
                </div>
              )}

              {!loading && error && (
                <div className="rounded-md border border-status-error/40 bg-status-error/10 px-base py-snug flex items-start gap-tight text-caption text-text-primary">
                  <AlertCircle className="w-4 h-4 text-status-error shrink-0 mt-micro" />
                  <span className="leading-relaxed">{error}</span>
                </div>
              )}

              {!loading && okFrames.length > 0 && (
                <div className="grid grid-cols-3 gap-snug">
                  {frames.map((frame) => (
                    <div
                      key={frame.no}
                      className="rounded-md border border-border-subtle bg-surface-base overflow-hidden flex flex-col"
                    >
                      {frame.ok && frame.url ? (
                        <img
                          src={frame.url}
                          alt={`第 ${frame.no} 条起点抽样帧`}
                          className="w-full aspect-video object-cover bg-surface-elevated"
                        />
                      ) : (
                        <div className="w-full aspect-video bg-surface-elevated flex items-center justify-center text-micro text-text-muted px-snug text-center">
                          {frame.reason || '该条无法抽帧'}
                        </div>
                      )}
                      <div className="px-snug py-micro text-micro text-text-secondary font-mono truncate">
                        第 {frame.no} 条 · E{frame.episode ?? '—'} · {Number(frame.at ?? 0).toFixed(2)}s
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-snug">
                <span className="text-caption font-semibold text-text-primary">字位冲突检查</span>
                <div className="flex flex-wrap items-start gap-base">
                  <div className="relative w-[220px] aspect-video rounded-sm border border-border-strong bg-surface-elevated overflow-hidden shrink-0">
                    {LAYOUT_BOXES.map((box) => (
                      <div
                        key={box.id}
                        className={`absolute border text-micro flex items-center justify-center text-center px-micro ${
                          box.id === 'badge'
                            ? 'border-brand-primary text-brand-primary bg-brand-primary/10'
                            : 'border-border-strong text-text-secondary bg-surface-raised/70'
                        }`}
                        style={{
                          left: `${box.x * 100}%`, top: `${box.y * 100}%`,
                          width: `${box.w * 100}%`, height: `${box.h * 100}%`,
                        }}
                      >
                        {box.label}
                      </div>
                    ))}
                  </div>
                  <div className="flex-1 min-w-[200px] flex flex-col gap-micro text-caption">
                    <span className="text-text-muted">
                      画布：{orientation === 'portrait' ? '竖屏 9:16' : orientation === 'landscape' ? '横屏 16:9' : '跟随素材实测'} · 检查基于归一化布局实算
                    </span>
                    {conflicts.length === 0 ? (
                      <span className="text-text-primary flex items-center gap-micro">
                        <CheckCircle2 className="w-4 h-4 text-status-success shrink-0" />
                        无区域重叠：模板角标在右上，开头旁白在 y63–72%，原片字幕带在 y78–95%。
                      </span>
                    ) : (
                      conflicts.map((text) => (
                        <span key={text} className="text-status-error flex items-center gap-micro">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          {text}
                        </span>
                      ))
                    )}
                    <span className="text-micro text-text-muted leading-relaxed">
                      抽样帧来自产线切点表的真实素材；模板抠图与 Overlay 轨注入仍在建稿步骤执行，此处只做字位与裁切复核。
                    </span>
                  </div>
                </div>
              </div>

              {!loading && !okFrames.length && !error && (
                <div className="rounded-md border border-border-subtle bg-surface-base/60 px-base py-comfortable flex flex-col items-center gap-snug text-center">
                  <div className="w-10 h-10 rounded-lg bg-surface-elevated text-text-muted border border-border-subtle flex items-center justify-center">
                    <Layers className="w-5 h-5" />
                  </div>
                  <span className="text-body font-semibold text-text-secondary">暂无可预览的抽样帧</span>
                  <span className="text-caption text-text-muted leading-relaxed">
                    请先在「理解」步骤运行产线生成切点表，再回到这里重新抽帧。
                  </span>
                </div>
              )}
            </div>

            <footer className="px-base py-tight border-t border-border-subtle flex items-center justify-between shrink-0">
              <span className="text-micro text-text-muted font-mono">
                {okFrames.length} 帧可用{frames.length > okFrames.length ? ` · ${frames.length - okFrames.length} 帧失败` : ''}
              </span>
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
