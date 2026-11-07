import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TimelineCut } from '../stores/app.store';
import type { TemplateOrientation, TemplatePreset } from '../stores/start.store';
import { fmtTime, VideoPreview, type VideoPreviewState } from './video-preview';

/** 片尾段固定占位秒数（切点表里片尾段不单独计时，这里只用于时间轴绘制） */
const ENDING_SEC = 6;

interface CutPlayerProps {
  cuts: TimelineCut[];
  orientation: TemplateOrientation;
  template: TemplatePreset | null;
  title: string;
  /** 当前聚焦的条目 id（左侧点选 / 播放头进入时由本组件回写） */
  activeRowId: string | null;
  /** 每次外部点选 +1，用来触发 seek（同一个 id 重复点击也要跳） */
  seekToken: number;
  onActiveRowChange: (id: string) => void;
}

interface Segment {
  id: string;
  index: string;
  /** 该条在片源上的起止（秒） */
  start: number;
  end: number;
  /** 片尾段在片源上的起止（秒） */
  endingStart: number;
  endingEnd: number;
  hasOverlap: boolean;
}

const parseMMSS = (text: string): number => {
  const [mm, ss] = text.split(':');
  const m = Number(mm);
  const s = Number(ss);
  if (!Number.isFinite(m) || !Number.isFinite(s)) return 0;
  return m * 60 + s;
};

/** 解析 "F1-F4" / "F01–F04" 的集号区间，用于判断相邻条是否共用集（重叠） */
const parseEpRange = (text: string): [number, number] | null => {
  const nums = text.match(/\d+/g);
  if (!nums || nums.length < 2) return null;
  return [Number(nums[0]), Number(nums[1])];
};

export function CutPlayer({
  cuts,
  orientation,
  template,
  title,
  activeRowId,
  seekToken,
  onActiveRowChange,
}: CutPlayerProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [hoverAt, setHoverAt] = useState<{ x: number; ratio: number } | null>(null);

  const handleTime = useCallback((nextCurrent: number, nextDuration: number) => {
    setCurrent(nextCurrent);
    setDuration(nextDuration);
  }, []);

  const totalWeight = useMemo(
    () => cuts.reduce((sum, cut) => sum + parseMMSS(cut.duration) + ENDING_SEC, 0),
    [cuts],
  );

  /**
   * 片源不是本项目的 47 集素材，所以切点按切点表权重映射到片源时长。
   * 映射是演示用的「比例映射」，不改变真实播放。
   */
  const segments = useMemo<Segment[]>(() => {
    if (totalWeight <= 0) return [];
    const scale = duration > 0 ? duration / totalWeight : 1;
    let cursor = 0;
    return cuts.map((cut, idx) => {
      const mainSec = parseMMSS(cut.duration) * scale;
      const endingSec = ENDING_SEC * scale;
      const start = cursor;
      const endingStart = start + mainSec;
      const end = endingStart + endingSec;
      cursor = end;
      const prev = idx > 0 ? parseEpRange(cuts[idx - 1].epRange) : null;
      const cur = parseEpRange(cut.epRange);
      const hasOverlap = Boolean(prev && cur && prev[1] === cur[0]);
      return { id: cut.id, index: cut.index, start, end, endingStart, endingEnd: end, hasOverlap };
    });
  }, [cuts, duration, totalWeight]);

  const activeSeg = useMemo(
    () => segments.find((seg) => seg.id === activeRowId) ?? null,
    [segments, activeRowId],
  );
  const playheadSeg = useMemo(
    () => segments.find((seg) => current >= seg.start && current < seg.end) ?? null,
    [segments, current],
  );
  const inEnding = Boolean(playheadSeg && current >= playheadSeg.endingStart);

  /** 外部点选条目 → 跳到该条起点 */
  const seekRequest = useMemo(
    () => (activeSeg && seekToken > 0 ? { sec: activeSeg.start, token: seekToken } : null),
    [activeSeg, seekToken],
  );

  /** 播放头进入某条区间时回写高亮（变更才回写，避免每帧触发父级渲染） */
  useEffect(() => {
    if (!playheadSeg || playheadSeg.id === activeRowId) return;
    onActiveRowChange(playheadSeg.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playheadSeg?.id]);

  /** 把片源时间换算成「第 N 条 · 条内时间」 */
  const describeAt = useCallback(
    (sec: number) => {
      const seg = segments.find((item) => sec >= item.start && sec < item.end);
      if (!seg) return { label: '空档', local: 0, ending: false };
      const ending = sec >= seg.endingStart;
      return {
        label: `第 ${Number(seg.index) || seg.index} 条`,
        local: ending ? sec - seg.endingStart : sec - seg.start,
        ending,
      };
    },
    [segments],
  );

  const hoverInfo = hoverAt && duration > 0 ? describeAt(hoverAt.ratio * duration) : null;

  const renderTrack = ({ current: cur, duration: total, seekTo }: VideoPreviewState & { seekTo: (sec: number) => void }) => {
    const ratioAt = (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    return (
      <div
        ref={trackRef}
        onPointerDown={(event) => {
          if (total <= 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          seekTo(ratioAt(event.clientX) * total);
        }}
        onPointerMove={(event) => {
          const ratio = ratioAt(event.clientX);
          const rect = trackRef.current?.getBoundingClientRect();
          setHoverAt(rect ? { x: event.clientX - rect.left, ratio } : null);
          if (dragging) seekTo(ratio * total);
        }}
        onPointerLeave={() => {
          setHoverAt(null);
          setDragging(false);
        }}
        onPointerUp={() => setDragging(false)}
        className="relative h-8 rounded-md bg-surface-base border border-border-subtle cursor-pointer select-none"
        title="拖动或点击定位：色块为各条区间，斜纹为相邻条重叠"
      >
        {total > 0 &&
          segments.map((seg) => {
            const left = (seg.start / total) * 100;
            const width = ((seg.end - seg.start) / total) * 100;
            const endingWidth = ((seg.endingEnd - seg.endingStart) / total) * 100;
            const isActive = seg.id === activeRowId;
            return (
              <div key={seg.id} className="absolute top-0 bottom-0" style={{ left: `${left}%`, width: `${width}%` }}>
                <div
                  className={`absolute inset-y-0 left-0 right-0 border-r border-black/40 ${
                    isActive ? 'bg-brand-primary/35' : 'bg-brand-primary/18'
                  }`}
                />
                <div
                  className="absolute inset-y-0 right-0 bg-brand-accent/45 border-l border-black/40"
                  style={{ width: `${(endingWidth / (width || 1)) * 100}%` }}
                  title={`第 ${seg.index} 条片尾段`}
                />
                {seg.hasOverlap && (
                  <div
                    className="absolute inset-y-0 left-0 w-[10%] border-l-2 border-status-warning/70"
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(45deg, rgba(240,180,60,0.45) 0 4px, rgba(0,0,0,0.25) 4px 8px)',
                    }}
                    title="与上一条共用集，存在重叠"
                  />
                )}
              </div>
            );
          })}

        {total > 0 && (
          <div
            className="absolute top-0 bottom-0 w-[2px] bg-text-primary shadow-[0_0_6px_rgba(255,255,255,0.35)] pointer-events-none"
            style={{ left: `${(total > 0 ? Math.min(1, cur / total) : 0) * 100}%` }}
          />
        )}

        {hoverAt && hoverInfo && (
          <div
            className="absolute -top-micro -translate-y-full px-micro py-micro rounded bg-black/85 border border-white/20 text-micro font-mono text-white whitespace-nowrap pointer-events-none z-10"
            style={{ left: `min(calc(${hoverAt.x}px), calc(100% - 110px))` }}
          >
            {hoverInfo.label} · {hoverInfo.ending ? '片尾段 ' : '源片 '}
            {fmtTime(Math.max(0, hoverInfo.local))}
          </div>
        )}
      </div>
    );
  };

  return (
    <VideoPreview
      orientation={orientation}
      template={template}
      title={title}
      seekRequest={seekRequest}
      onTimeChange={handleTime}
      renderProgress={renderTrack}
      suppressOverlay={inEnding}
      renderBadge={() =>
        inEnding ? (
          <span className="absolute top-snug right-snug px-snug py-micro rounded-md bg-brand-accent/90 text-text-inverse text-micro font-semibold shadow-sm">
            片尾段
          </span>
        ) : null
      }
      note="空格 播放/暂停 · ←/→ 逐帧（30fps 折算） · J/L ±1 秒 · K 暂停 · 点左侧条目跳到该条起点 · 片源为该条演示源，切点按切点表权重比例映射"
    />
  );
}
