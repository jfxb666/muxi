import React, { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';
import {
  anchorTransform,
  designCanvasHeight,
  DESIGN_WIDTH,
  isInSubtitleZone,
  SAFE_MARGIN,
  SUBTITLE_ZONE,
  TITLE_SAMPLE,
  type TemplateElement,
  type TemplateOrientation,
} from '../stores/start.store';

/**
 * 本组件的 aspect-video / aspect-[9/16] 是模板设计基准的横竖二分,
 * 只作用于模板叠加层;素材画布与视频预览比例按实测宽高,不受此处限制(本轮按决策保留)。
 */

/** 元素在画布上的归一化包围盒（百分比），用于预览里的冲突计算与安全边距检查 */
export interface ElementBox {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

const estimateTextSize = (el: TemplateElement, orientation: TemplateOrientation) => {
  const text = el.bindTitle ? `《${TITLE_SAMPLE}》` : el.content;
  const chars = Math.max(text.length, 2);
  if (el.vertical) {
    return {
      widthPct: ((el.fontSize * (el.lineHeight ?? 1.25) + 4) / DESIGN_WIDTH) * 100,
      heightPct: ((chars * el.fontSize * 1.05) / designCanvasHeight(orientation)) * 100,
    };
  }
  return {
    widthPct: ((chars * el.fontSize * 0.64) / DESIGN_WIDTH) * 100,
    heightPct: (((el.fontSize * (el.lineHeight ?? 1.25) + 4)) / designCanvasHeight(orientation)) * 100,
  };
};

/** 按锚点把「左上角 + 宽高」换算成真实包围盒（百分比） */
export const elementBox = (el: TemplateElement, orientation: TemplateOrientation): ElementBox => {
  const isImage = el.kind === 'image';
  const size = isImage
    ? {
        widthPct: el.imageWidth ?? 12,
        heightPct: el.imageHeight ?? el.imageWidth ?? 12,
      }
    : estimateTextSize(el, orientation);
  const w = Math.min(size.widthPct, 100);
  const h = Math.min(size.heightPct, 100);
  const left = el.anchor.includes('center') || el.anchor === 'center'
    ? el.x - w / 2
    : el.anchor.endsWith('right')
      ? el.x - w
      : el.x;
  const top = el.anchor.startsWith('top')
    ? el.y
    : el.anchor.startsWith('middle') || el.anchor === 'center'
      ? el.y - h / 2
      : el.y - h;
  return { left, top, width: w, height: h, right: left + w, bottom: top + h };
};

interface TemplateOverlayProps {
  elements: TemplateElement[];
  orientation?: TemplateOrientation;
  title?: string;
  /** 可编辑版里被改过的文字内容 */
  overrides?: Record<string, string>;
  className?: string;
  /** 是否显示「片尾不叠加」脚注 */
  showEndingHint?: boolean;
  /** 是否画出原片烧录字幕避让区（y78–95%）并标红越界元素 */
  showSubtitleZone?: boolean;
  /** 是否画出四边安全边距 */
  showSafeMargin?: boolean;
  /** 是否渲染模板元素（预览里用于「显示/隐藏叠加层」开关） */
  showOverlay?: boolean;
  /** 底图（合成预览里传入抽样帧） */
  frameSrc?: string;
  /** 不画底图也不画渐变，直接铺满容器（剪辑页叠在视频上时用） */
  hideFrame?: boolean;
}

/**
 * 按真实百分比坐标渲染模板元素。
 * fontSize 以 1280 宽为设计基准，按容器宽度等比缩放。
 */
export function TemplateOverlay({
  elements,
  orientation = 'landscape',
  title = TITLE_SAMPLE,
  overrides = {},
  className = '',
  showEndingHint = false,
  showSubtitleZone = false,
  showSafeMargin = false,
  showOverlay = true,
  frameSrc,
  hideFrame = false,
}: TemplateOverlayProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(480);

  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const update = () => setWidth(node.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const scale = width / DESIGN_WIDTH;

  return (
    <div
      ref={frameRef}
      className={
        hideFrame
          ? `absolute inset-0 w-full h-full overflow-hidden ${className}`
          : `relative w-full overflow-hidden bg-[hsl(20_10%_12%)] ${
              orientation === 'landscape' ? 'aspect-video' : 'aspect-[9/16]'
            } ${className}`
      }
    >
      {/* 底图：只作为画面，不参与模板逻辑；由调用方传入真实 frameSrc（合成预览抽帧结果） */}
      {!hideFrame &&
        (frameSrc ? (
          <>
            <img src={frameSrc} alt="画面帧" className="absolute inset-0 w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/5 to-black/30" />
          </>
        ) : (
          <div className="absolute inset-0 bg-[hsl(20_10%_14%)] flex flex-col items-center justify-center gap-micro text-center px-base">
            <ImageOff className="w-5 h-5 text-text-muted" />
            <span className="text-caption text-text-secondary">暂无画面底图</span>
            <span className="text-micro text-text-muted leading-relaxed">
              传入合成预览抽出的真实帧即可叠看；模板元素坐标始终按真实百分比渲染
            </span>
          </div>
        ))}

      {showOverlay &&
        elements.map((el) => {
          const content = el.bindTitle
            ? el.bookBrackets === false
              ? title
              : `《${title}》`
            : (overrides[el.id] ?? el.content);
          const inZone = isInSubtitleZone(el);
          const zoneOutline = showSubtitleZone && inZone ? '2px dashed rgba(248, 113, 113, 0.95)' : undefined;
          const baseStyle: React.CSSProperties = {
            position: 'absolute',
            left: `${el.x}%`,
            top: `${el.y}%`,
            transform: anchorTransform(el.anchor),
            opacity: el.opacity,
            outline: zoneOutline,
            outlineOffset: zoneOutline ? `${4 * scale}px` : undefined,
          };

          if (el.kind === 'image') {
            return (
              <img
                key={el.id}
                src={el.imageUrl}
                alt={el.label}
                style={{
                  ...baseStyle,
                  width: `${el.imageWidth ?? 12}%`,
                  height: el.imageHeight ? `${el.imageHeight}%` : undefined,
                }}
                className="object-contain drop-shadow"
              />
            );
          }

          return (
            <span
              key={el.id}
              style={{
                ...baseStyle,
                fontFamily: el.fontFamily === 'Manrope' ? 'var(--font-mono-en, Manrope)' : 'chironHeiHK, var(--font-body)',
                fontSize: `${Math.max(el.fontSize * scale, 8)}px`,
                fontWeight: el.weight,
                lineHeight: el.lineHeight ?? 1.25,
                color: el.color,
                textShadow: el.shadow.enabled ? `0 ${2 * scale}px ${el.shadow.blur * scale}px ${el.shadow.color}` : undefined,
                WebkitTextStroke: el.stroke.enabled ? `${el.stroke.width * scale}px ${el.stroke.color}` : undefined,
                whiteSpace: el.vertical ? 'normal' : 'nowrap',
                writingMode: el.vertical ? 'vertical-rl' : undefined,
                letterSpacing: el.vertical ? `${1 * scale}px` : undefined,
              }}
            >
              {el.background.enabled && (
                <span
                  aria-hidden
                  style={{
                    position: 'absolute',
                    inset: `${-el.background.paddingY * scale}px ${-el.background.paddingX * scale}px`,
                    background: el.background.color,
                    opacity: el.background.opacity,
                    borderRadius: `${6 * scale}px`,
                    zIndex: -1,
                  }}
                />
              )}
              {content || '（空文本）'}
            </span>
          );
        })}

      {showSafeMargin && (
        <div
          className="absolute pointer-events-none border border-dashed border-sky-400/60 rounded-sm"
          style={{ inset: `${SAFE_MARGIN}%` }}
        >
          <span className="absolute -top-5 left-0 text-micro font-mono text-sky-300">
            安全边距 {SAFE_MARGIN}%
          </span>
        </div>
      )}

      {showSubtitleZone && (
        <div
          className="absolute left-0 right-0 pointer-events-none border-y border-dashed border-red-400/60 bg-red-500/[0.07]"
          style={{ top: `${SUBTITLE_ZONE.top}%`, height: `${SUBTITLE_ZONE.bottom - SUBTITLE_ZONE.top}%` }}
        >
          <span className="absolute left-1.5 top-1 px-micro py-micro rounded bg-red-950/75 text-micro text-red-200 border border-red-400/40">
            原片烧录字幕区 · y{SUBTITLE_ZONE.top}–{SUBTITLE_ZONE.bottom}% · 不可占用
          </span>
        </div>
      )}

      {showEndingHint && (
        <span className="absolute bottom-0 left-0 right-0 px-snug py-micro bg-black/60 text-micro text-text-muted text-center">
          模板元素仅覆盖正片 0 秒至片尾前；片尾视频自带「下集更精彩」，不叠加
        </span>
      )}
    </div>
  );
}
