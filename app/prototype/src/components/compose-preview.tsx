import { useMemo, useState } from 'react';
import {
  ORIENTATION_LABEL,
  SAFE_MARGIN,
  SUBTITLE_ZONE,
  TITLE_SAMPLE,
  useStartStore,
  type TemplateOrientation,
  type TemplatePreset,
} from '../stores/start.store';
import { elementBox, TemplateOverlay } from './template-overlay';
import { AlertTriangle, CheckCircle2, Info, Layers, X } from 'lucide-react';

/** 抽样帧：第 1 / 10 / 20 条各一帧（帧内容与烧录字幕宽度不同，冲突结论才看得出差别） */
const SAMPLES = [
  {
    no: 1,
    src: 'https://images.unsplash.com/photo-1485846234645-a62644f84728?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=1200&q=75',
    line: '你是我见过最倔强的人，但今天你走不出这扇门。',
  },
  {
    no: 10,
    src: 'https://images.unsplash.com/photo-1714201623945-0079e2150240?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=1200&q=75',
    line: '证据早就烧光了，你拿什么告我？明天九点法庭见。',
  },
  {
    no: 20,
    src: 'https://images.unsplash.com/photo-1730890754876-1657029c9eb9?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=1200&q=75',
    line: '我手里的账本，足够让整个董事会连夜换人，你们一个都跑不掉。',
  },
];

interface Conflict {
  level: 'warn' | 'info';
  text: string;
}

const subtitleBox = (widthPct: number) => ({ left: 50 - widthPct / 2, right: 50 + widthPct / 2 });

const computeConflicts = (
  tpl: TemplatePreset,
  frameHeight: number,
  subtitleWidthPct: number,
): Conflict[] => {
  const list: Conflict[] = [];
  const sub = subtitleBox(subtitleWidthPct);
  const toPx = (pct: number) => Math.round((pct / 100) * frameHeight * 10) / 10;

  tpl.elements.forEach((el) => {
    const box = elementBox(el, tpl.orientation);
    const vTop = Math.max(box.top, SUBTITLE_ZONE.top);
    const vBottom = Math.min(box.bottom, SUBTITLE_ZONE.bottom);
    const vOverlap = Math.max(0, vBottom - vTop);

    if (vOverlap > 0) {
      const hOverlap = Math.max(0, Math.min(box.right, sub.right) - Math.max(box.left, sub.left));
      if (hOverlap > 0) {
        list.push({
          level: 'warn',
          text: `「${el.label}」与烧录字幕竖向重叠 ${toPx(vOverlap)}px、横向重叠 ${toPx(hOverlap)}px，会压住字幕`,
        });
      } else {
        list.push({
          level: 'info',
          text: `「${el.label}」与字幕带竖向重叠 ${toPx(vOverlap)}px，横向已分离`,
        });
      }
    }

    if (box.left < 0) list.push({ level: 'warn', text: `「${el.label}」被左边缘裁切 ${toPx(Math.abs(box.left))}px` });
    if (box.top < 0) list.push({ level: 'warn', text: `「${el.label}」被上边缘裁切 ${toPx(Math.abs(box.top))}px` });
    if (box.right > 100) list.push({ level: 'warn', text: `「${el.label}」被右边缘裁切 ${toPx(box.right - 100)}px` });
    if (box.bottom > 100) list.push({ level: 'warn', text: `「${el.label}」被下边缘裁切 ${toPx(box.bottom - 100)}px` });

    const margins = [
      { edge: '左', d: box.left },
      { edge: '右', d: 100 - box.right },
      { edge: '上', d: box.top },
      { edge: '下', d: 100 - box.bottom },
    ].filter((m) => m.d > 0 && m.d < SAFE_MARGIN);
    margins.forEach((m) => {
      list.push({
        level: 'info',
        text: `「${el.label}」距${m.edge}边缘 ${toPx(m.d)}px，低于安全边距 ${toPx(SAFE_MARGIN)}px`,
      });
    });
  });

  // 元素之间的互相压盖
  for (let i = 0; i < tpl.elements.length; i += 1) {
    for (let j = i + 1; j < tpl.elements.length; j += 1) {
      const a = elementBox(tpl.elements[i], tpl.orientation);
      const b = elementBox(tpl.elements[j], tpl.orientation);
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 0 && oy > 0) {
        list.push({
          level: 'warn',
          text: `「${tpl.elements[i].label}」与「${tpl.elements[j].label}」互相压盖 ${toPx(Math.min(ox, oy))}px`,
        });
      }
    }
  }

  return list;
};

interface ComposePreviewProps {
  onClose: () => void;
  /** 当前项目画幅；只取该画幅的模板，绝不跨画幅预览 */
  orientation?: TemplateOrientation;
  /** 建稿入口所在页：导入页 / 剪辑页 */
  from: 'import' | 'cut';
}

export function ComposePreview({ onClose, orientation, from }: ComposePreviewProps) {
  const templates = useStartStore((s) => s.templates);
  const canvasOrientation = useStartStore((s) => s.canvasOrientation);
  const appliedTemplateId = useStartStore((s) => s.appliedTemplateId);
  const setTemplateOpen = useStartStore((s) => s.setTemplateOpen);

  const targetOrientation = orientation ?? canvasOrientation;
  const applied = templates.find((t) => t.id === appliedTemplateId) ?? null;
  const tpl =
    applied && applied.orientation === targetOrientation
      ? applied
      : templates.find((t) => t.orientation === targetOrientation) ?? null;

  const [showOverlay, setShowOverlay] = useState(true);
  const [showSubtitleZone, setShowSubtitleZone] = useState(true);
  const [showSafeMargin, setShowSafeMargin] = useState(true);

  // 冲突数值按真实画布高度换算（横屏 1080 / 竖屏 1920），与成片像素一致
  const frameHeight = tpl?.orientation === 'portrait' ? 1920 : 1080;

  const conflictsBySample = useMemo(() => {
    if (!tpl) return [];
    return SAMPLES.map((s) => {
      const widthPct = Math.min(92, Math.max(28, s.line.length * 3.4));
      return { sample: s, widthPct, conflicts: computeConflicts(tpl, frameHeight, widthPct) };
    });
  }, [tpl, frameHeight]);

  const totalWarnings = conflictsBySample.reduce(
    (n, item) => n + item.conflicts.filter((c) => c.level === 'warn').length,
    0,
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-base">
      <div className="u-overlay-in absolute inset-0 bg-black/60" onClick={onClose} />

      <div className="u-scale-in relative w-[1040px] max-w-[96vw] max-h-[92vh] bg-surface-raised border border-border-subtle rounded-xl shadow-xl flex flex-col overflow-hidden">
        <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
          <div className="flex flex-col gap-micro min-w-0">
            <span className="text-caption text-text-muted">
              {from === 'import' ? '导入页 · 建稿前' : '剪辑页 · 建稿前'}合成预览
            </span>
            <span className="text-body font-semibold text-text-primary">
              模板 × 成片抽样帧（第 1 / 10 / 20 条）
            </span>
            <span className="text-micro text-text-muted leading-relaxed">
              看三件事：字位对不对、元素有没有被画面边缘切掉、底部/免责元素会不会压到居中烧录字幕。只提示，不阻塞建稿。
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated shrink-0"
            title="关闭合成预览"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {!tpl ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-snug p-comfortable text-center">
            <Layers className="w-8 h-8 text-text-muted" />
            <span className="text-body font-semibold text-text-primary">
              当前画幅暂无模板（{ORIENTATION_LABEL[targetOrientation]}）
            </span>
            <span className="text-caption text-text-muted max-w-[420px] leading-relaxed">
              横竖是两套独立模板，不会拿另一方向的模板凑数。请先导入或在模板库里选择本画幅的模板。
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                setTemplateOpen(true);
              }}
              className="mt-micro px-base py-tight rounded-md bg-brand-primary text-text-inverse text-caption font-semibold hover:brightness-110 transition-all"
            >
              去模板库
            </button>
          </div>
        ) : (
          <>
            <div className="px-base py-tight border-b border-border-subtle flex items-center justify-between gap-base shrink-0 flex-wrap">
              <div className="flex items-center gap-tight min-w-0">
                <span className="text-caption font-semibold text-text-primary truncate">{tpl.name}</span>
                <span className="text-micro px-micro py-micro rounded border border-brand-primary/40 text-brand-primary">
                  {ORIENTATION_LABEL[tpl.orientation]}
                </span>
                <span className="text-micro text-text-muted u-num">{tpl.elements.length} 个元素</span>
                {applied?.id !== tpl.id && (
                  <span className="text-micro text-status-warning">未套用 · 仅预览</span>
                )}
              </div>
              <div className="flex items-center gap-snug flex-wrap">
                {[
                  { key: 'overlay', label: '叠加层', value: showOverlay, set: setShowOverlay },
                  { key: 'subtitle', label: '字幕避让区', value: showSubtitleZone, set: setShowSubtitleZone },
                  { key: 'safe', label: '安全边距', value: showSafeMargin, set: setShowSafeMargin },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => item.set(!item.value)}
                    className={`u-press flex items-center gap-micro px-snug py-micro rounded-md border text-caption transition-colors ${
                      item.value
                        ? 'border-brand-primary text-brand-primary bg-brand-primary/10'
                        : 'border-border-subtle text-text-muted hover:text-text-primary'
                    }`}
                  >
                    <span
                      className={`w-3 h-3 rounded-sm border flex items-center justify-center ${
                        item.value ? 'border-brand-primary bg-brand-primary/20' : 'border-border-strong'
                      }`}
                    >
                      {item.value && <CheckCircle2 className="w-2.5 h-2.5" />}
                    </span>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-base">
              <div className="grid grid-cols-3 gap-base">
                {conflictsBySample.map(({ sample, widthPct, conflicts }) => (
                  <div key={sample.no} className="flex flex-col gap-snug min-w-0">
                    <div
                      className={`relative rounded-lg overflow-hidden border border-border-subtle ${
                        tpl.orientation === 'portrait' ? 'max-w-[210px] mx-auto w-full' : 'w-full'
                      }`}
                    >
                      <TemplateOverlay
                        elements={tpl.elements}
                        orientation={tpl.orientation}
                        title={TITLE_SAMPLE}
                        frameSrc={sample.src}
                        showOverlay={showOverlay}
                        showSubtitleZone={showSubtitleZone}
                        showSafeMargin={showSafeMargin}
                      />
                      {/* 模拟原片烧录字幕（居中） */}
                      {showSubtitleZone && (
                        <div
                          className="absolute left-0 right-0 flex justify-center pointer-events-none"
                          style={{ top: `${SUBTITLE_ZONE.top}%`, height: `${SUBTITLE_ZONE.bottom - SUBTITLE_ZONE.top}%` }}
                        >
                          <div
                            className="absolute flex items-center justify-center px-snug"
                            style={{ left: `${50 - widthPct / 2}%`, width: `${widthPct}%`, top: '0', bottom: '0' }}
                          >
                            <span
                              className="text-center text-white leading-tight"
                              style={{
                                fontSize: tpl.orientation === 'landscape' ? '10px' : '9px',
                                textShadow: '0 1px 2px rgba(0,0,0,.85)',
                              }}
                            >
                              {sample.line}
                            </span>
                          </div>
                        </div>
                      )}
                      <span className="absolute top-1 left-1 px-micro py-micro rounded bg-black/65 border border-white/15 text-micro text-text-primary">
                        第 {sample.no} 条 · 抽样帧
                      </span>
                    </div>

                    <div className="flex flex-col gap-micro min-h-[104px]">
                      {conflicts.length === 0 ? (
                        <span className="text-micro text-status-success flex items-center gap-micro">
                          <CheckCircle2 className="w-3 h-3" />
                          字位 / 边缘 / 字幕避让均无冲突
                        </span>
                      ) : (
                        conflicts.map((c, i) => (
                          <span
                            key={`${c.text}-${i}`}
                            className={`u-stagger-in text-micro leading-snug rounded border px-snug py-micro flex items-start gap-micro ${
                              c.level === 'warn'
                                ? 'border-status-warning/35 bg-status-warning/10 text-status-warning'
                                : 'border-border-subtle bg-surface-base text-text-muted'
                            }`}
                            style={{ animationDelay: `${i * 20}ms` }}
                          >
                            {c.level === 'warn' ? (
                              <AlertTriangle className="w-3 h-3 mt-micro shrink-0" />
                            ) : (
                              <Info className="w-3 h-3 mt-micro shrink-0" />
                            )}
                            {c.text}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-base rounded-lg border border-border-subtle bg-surface-base px-snug py-tight flex items-start gap-snug">
                <Info className="w-3.5 h-3.5 text-brand-primary mt-micro shrink-0" />
                <span className="text-micro text-text-muted leading-relaxed">
                  冲突只做提示，不阻塞建稿：元素落在字幕带可以被接受（比如片方要求底部居中角标），但你要知道它会压字。
                  模板是只读资产，发现冲突出问题应回到模板库里换一套本画幅模板，而不是在预览里拖坐标。
                </span>
              </div>
            </div>

            <footer className="px-base py-tight border-t border-border-subtle flex items-center justify-between gap-base shrink-0">
              <span className="text-micro text-text-muted flex items-center gap-micro">
                {totalWarnings > 0 ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-status-warning" />
                    抽样帧共 {totalWarnings} 项需要留意，不影响继续
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-status-success" />
                    抽样帧无冲突
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-base py-tight rounded-md bg-brand-primary text-text-inverse text-caption font-semibold hover:brightness-110 transition-all"
              >
                关闭预览
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
