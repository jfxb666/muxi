import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { TemplateOrientation, TemplatePreset } from '../stores/start.store';
import { isDesktop } from '../desktop/bridge';
import { stageStyle } from '../utils/stage-style';
import { TemplateOverlay } from './template-overlay';
import { Toggle } from './ui/toggle';
import { Tooltip } from './ui/tooltip';

export const FRAME_SEC = 1 / 30;

export const fmtTime = (sec: number): string => {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const tenth = Math.floor((sec - Math.floor(sec)) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenth}`;
};

export interface VideoPreviewState {
  current: number;
  duration: number;
  playing: boolean;
}

export interface VideoPreviewProps {
  orientation: TemplateOrientation;
  template: TemplatePreset | null;
  title: string;
  /** 受控片源(media:// / http URL 等);不传即空态——组件不自带任何演示源 */
  src?: string | null;
  /** 片源展示名(当前集文件名等);空则显示「未载入片源」 */
  sourceName?: string;
  /** 元数据未就绪时的探测宽高(实测值);舞台按比例自适应,不写死 16:9 */
  stageWidth?: number | null;
  stageHeight?: number | null;
  /** 外部定位请求:token 变化时跳到 sec;片源未就绪时在元数据加载后补跳 */
  seekRequest?: { sec: number; token: number } | null;
  autoPlayOnSeek?: boolean;
  onTimeChange?: (current: number, duration: number, playing: boolean) => void;
  onMediaInfo?: (info: { width: number; height: number; duration: number }) => void;
  /** 片源自然播完(剪辑页跨文件续播用) */
  onEnded?: () => void;
  /** 自定义进度条(剪辑页用来画切点区间);不传则渲染普通进度条 */
  renderProgress?: (state: VideoPreviewState & { seekTo: (sec: number) => void }) => ReactNode;
  emptyHint?: string;
  note?: string;
  showOverlayToggles?: boolean;
}

export function VideoPreview({
  orientation,
  template,
  title,
  src,
  sourceName,
  stageWidth,
  stageHeight,
  seekRequest,
  autoPlayOnSeek = true,
  onTimeChange,
  onMediaInfo,
  onEnded,
  renderProgress,
  emptyHint,
  note,
  showOverlayToggles = true,
}: VideoPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [hoverAt, setHoverAt] = useState<{ x: number; ratio: number } | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  /** <video> 实测宽高:舞台比例的真值来源 */
  const [videoDims, setVideoDims] = useState<{ width: number; height: number } | null>(null);
  const [showTemplate, setShowTemplate] = useState(true);
  const [showSubtitle, setShowSubtitle] = useState(true);
  const [showSafe, setShowSafe] = useState(false);

  /** 片源未就绪时的补跳(换源后元数据加载完成再落地) */
  const pendingSeekRef = useRef<number | null>(null);
  const lastSrcRef = useRef<string | null>(null);

  const seekTo = useCallback(
    (sec: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.duration)) return;
      video.currentTime = Math.max(0, Math.min(video.duration, sec));
      setCurrent(video.currentTime);
    },
    [],
  );

  /** 片源切换:复位读数并丢弃旧源遗留的补跳(先于 seekRequest effect 声明,保证同批次先清后存) */
  useEffect(() => {
    if (lastSrcRef.current === (src ?? null)) return;
    lastSrcRef.current = src ?? null;
    pendingSeekRef.current = null;
    setCurrent(0);
    setDuration(0);
    setErrorText(null);
    setPlaying(false);
    setVideoDims(null); // 换源后不沿用上一集的宽高
  }, [src]);

  /** 外部定位(剪辑页点条目 / 跨文件续播) */
  useEffect(() => {
    if (!seekRequest) return;
    const video = videoRef.current;
    if (video && Number.isFinite(video.duration) && video.duration > 0) {
      seekTo(seekRequest.sec);
      if (autoPlayOnSeek) void video.play().catch(() => undefined);
    } else {
      pendingSeekRef.current = seekRequest.sec;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekRequest?.token]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    onTimeChange?.(current, duration, playing);
  }, [current, duration, playing, onTimeChange]);

  const onLoadedMetadata = (video: HTMLVideoElement) => {
    const nextDuration = Number.isFinite(video.duration) ? video.duration : 0;
    setDuration(nextDuration);
    setVideoDims(
      video.videoWidth > 0 && video.videoHeight > 0
        ? { width: video.videoWidth, height: video.videoHeight }
        : null,
    );
    video.volume = volume;
    video.playbackRate = rate;
    onMediaInfo?.({ width: video.videoWidth, height: video.videoHeight, duration: nextDuration });
    const pending = pendingSeekRef.current;
    if (pending !== null) {
      pendingSeekRef.current = null;
      seekTo(pending);
      if (autoPlayOnSeek) void video.play().catch(() => undefined);
    }
  };

  const stepFrame = (dir: 1 | -1) => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    seekTo(video.currentTime + dir * FRAME_SEC);
  };

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }, [src]);

  const jumpSeconds = (delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    seekTo(video.currentTime + delta);
  };

  /** 键盘:空格播放/暂停,←/→ 逐帧,J/L ±1s,K 暂停 */
  useEffect(() => {
    const onKeydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (target?.isContentEditable) return;
      // 焦点在按钮/链接/滑杆/菜单项上时,空格与方向键是它自己的交互语义:
      // 全局快捷键不抢,避免按钮聚焦时空格双触发、方向键干扰 Radix 组件
      if (target?.closest?.('button, a, [role="slider"], [role="menuitem"]')) return;
      switch (event.key) {
        case ' ':
          event.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
          event.preventDefault();
          stepFrame(-1);
          break;
        case 'ArrowRight':
          event.preventDefault();
          stepFrame(1);
          break;
        case 'j':
        case 'J':
          jumpSeconds(-1);
          break;
        case 'l':
        case 'L':
          jumpSeconds(1);
          break;
        case 'k':
        case 'K':
          togglePlay();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [togglePlay]);

  const ratioAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.requestFullscreen().catch(() => undefined);
  };

  const progress = duration > 0 ? Math.min(1, current / duration) : 0;
  const hoverRatio = hoverAt && duration > 0 ? hoverAt.ratio : null;
  const state: VideoPreviewState = { current, duration, playing };
  const stage = stageStyle({
    videoW: videoDims?.width ?? null,
    videoH: videoDims?.height ?? null,
    probeW: stageWidth ?? null,
    probeH: stageHeight ?? null,
    fullscreen: isFullscreen,
  });

  return (
    <section className="flex flex-col gap-snug min-w-0">
      <div className="flex items-center justify-between gap-snug">
        <div className="flex items-center gap-tight min-w-0">
          <span className="text-caption text-text-muted shrink-0">预览片源</span>
          <span className="text-caption font-mono text-text-secondary truncate">
            {sourceName || '未载入片源'}
          </span>
          {!src && (
            <span className="text-micro px-micro py-micro rounded border border-border-subtle text-text-muted shrink-0">
              未接
            </span>
          )}
        </div>
      </div>

      {/* 播放舞台:按实测宽高比自适应;无可用尺寸时不锁比例,object-contain 保证任意比例都不裁切 */}
      <div
        ref={stageRef}
        className={`relative w-full bg-black rounded-xl overflow-hidden border border-border-subtle flex items-center justify-center ${
          isFullscreen ? 'rounded-none' : ''
        }`}
        style={{
          aspectRatio: stage.aspectRatio,
          maxHeight: stage.maxHeight,
          // 无实测尺寸时不锁比例,但要给空态留可见高度(否则 h-full 内容会塌陷)
          minHeight: stage.aspectRatio ? undefined : 'min(240px, 40vh)',
        }}
      >
        {src ? (
          <>
            <video
              ref={videoRef}
              src={src}
              className="w-full h-full object-contain bg-black"
              playsInline
              onClick={togglePlay}
              onLoadedMetadata={(event) => onLoadedMetadata(event.currentTarget)}
              onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => {
                setPlaying(false);
                onEnded?.();
              }}
              onError={() => setErrorText('片源无法解码或加载失败,请检查素材文件是否可读')}
            />

            {template && showTemplate && (
              <div className="absolute inset-0 pointer-events-none">
                <TemplateOverlay
                  elements={template.elements}
                  orientation={orientation}
                  title={title}
                  showOverlay
                  showSubtitleZone={showSubtitle}
                  showSafeMargin={showSafe}
                  hideFrame
                />
              </div>
            )}

            {!playing && (
              <button
                type="button"
                onClick={togglePlay}
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-black/55 backdrop-blur-sm border border-white/25 flex items-center justify-center text-white hover:bg-black/70 transition-colors"
                aria-label="播放"
              >
                <Play className="w-6 h-6" />
              </button>
            )}

            <span className="absolute top-snug left-snug px-micro py-micro rounded bg-black/55 text-white/90 text-micro font-mono">
              {fmtTime(current)} / {fmtTime(duration)}
            </span>
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-tight text-center px-base bg-gradient-to-br from-surface-elevated/40 to-black">
            <p className="text-body text-text-secondary">{emptyHint ?? '未接入片源'}</p>
            <p className="text-micro text-text-muted font-mono">
              {isDesktop
                ? '片源由桌面端 media:// 提供 · 当前片源未就绪或已被白名单拒绝'
                : '浏览器直开无桌面桥,需在桌面应用内预览'}
            </p>
          </div>
        )}

        {errorText && (
          <div className="ui-error absolute bottom-snug left-snug right-snug">
            {errorText}
          </div>
        )}
      </div>

      <div className="ui-card px-snug py-snug flex flex-col gap-micro">
        {renderProgress ? (
          renderProgress({ ...state, seekTo })
        ) : (
          <div
            ref={trackRef}
            onPointerDown={(event) => {
              if (duration <= 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              setDragging(true);
              seekTo(ratioAt(event.clientX) * duration);
            }}
            onPointerMove={(event) => {
              const ratio = ratioAt(event.clientX);
              const rect = trackRef.current?.getBoundingClientRect();
              setHoverAt(rect ? { x: event.clientX - rect.left, ratio } : null);
              if (dragging) seekTo(ratio * duration);
            }}
            onPointerLeave={() => {
              setHoverAt(null);
              setDragging(false);
            }}
            onPointerUp={() => setDragging(false)}
            className="relative h-8 rounded-md bg-surface-base border border-border-subtle cursor-pointer select-none"
            title="拖动或点击定位"
          >
            <div className="absolute inset-y-0 left-0 bg-brand-primary/30 rounded-l-md" style={{ width: `${progress * 100}%` }} />
            {duration > 0 && (
              <div
                className="absolute top-0 bottom-0 w-[2px] bg-text-primary shadow-[0_0_6px_rgba(255,255,255,0.35)] pointer-events-none"
                style={{ left: `${progress * 100}%` }}
              />
            )}
            {hoverRatio !== null && (
              <div
                className="absolute -top-micro -translate-y-full px-micro py-micro rounded bg-black/85 border border-white/20 text-micro font-mono text-white whitespace-nowrap pointer-events-none z-10"
                style={{ left: `min(calc(${hoverAt?.x ?? 0}px), calc(100% - 80px))` }}
              >
                {fmtTime(hoverRatio * duration)}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-snug">
          <Tooltip content="上一帧 ←(30fps)">
            <button
              type="button"
              onClick={() => stepFrame(-1)}
              className="p-micro rounded text-text-secondary hover:text-brand-primary transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </Tooltip>
          <button
            type="button"
            onClick={togglePlay}
            className="w-8 h-8 rounded-full bg-brand-primary text-text-inverse flex items-center justify-center hover:brightness-110 transition-all"
            title="播放 / 暂停(空格、K)"
            aria-label={playing ? '暂停' : '播放'}
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <Tooltip content="下一帧 →(30fps)">
            <button
              type="button"
              onClick={() => stepFrame(1)}
              className="p-micro rounded text-text-secondary hover:text-brand-primary transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </Tooltip>

          <span className="font-mono text-caption text-text-primary u-num ml-micro">{fmtTime(current)}</span>
          <span className="font-mono text-caption text-text-muted">/ {fmtTime(duration)}</span>

          <div className="flex items-center gap-micro ml-auto text-text-secondary">
            <Tooltip content={muted ? '取消静音' : '静音'}>
              <button
                type="button"
                onClick={() => {
                  const video = videoRef.current;
                  const next = !muted;
                  setMuted(next);
                  if (video) video.muted = next;
                }}
                className="p-micro rounded hover:text-brand-primary transition-colors"
                aria-label={muted ? '取消静音' : '静音'}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </Tooltip>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(event) => {
                const next = Number(event.target.value);
                setVolume(next);
                setMuted(next === 0);
                if (videoRef.current) videoRef.current.volume = next;
              }}
              className="w-16 accent-[color:var(--color-brand-primary)]"
              aria-label="音量"
            />
            <Tooltip content="倍速 0.5× / 1× / 1.5× / 2×">
              <button
                type="button"
                onClick={() => {
                  const speeds = [0.5, 1, 1.5, 2];
                  const next = speeds[(speeds.indexOf(rate) + 1) % speeds.length];
                  setRate(next);
                  if (videoRef.current) videoRef.current.playbackRate = next;
                }}
                className="ui-chip font-mono"
                aria-label={`倍速 ${rate}×`}
              >
                {rate}×
              </button>
            </Tooltip>
            <Tooltip content="全屏(Esc 退出)">
              <button
                type="button"
                onClick={toggleFullscreen}
                className="p-micro rounded hover:text-brand-primary transition-colors"
                aria-label="全屏"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </Tooltip>
          </div>
        </div>

        {showOverlayToggles && (
          <div className="flex flex-wrap items-center gap-base text-micro text-text-muted border-t border-border-subtle pt-snug">
            <span className="text-text-muted">叠加显示</span>
            {[
              {
                key: 'template',
                label: '模板叠加层',
                hint: template ? '叠加在当前片源画面上' : '当前项目未套用模板',
                checked: Boolean(template) && showTemplate,
                disabled: !template,
                onChange: (next: boolean) => setShowTemplate(next),
              },
              {
                key: 'subtitle',
                label: '字幕避让区',
                hint: '原片烧录字幕区 y78–95%',
                checked: showSubtitle,
                disabled: false,
                onChange: (next: boolean) => setShowSubtitle(next),
              },
              {
                key: 'safe',
                label: '安全边距',
                hint: '距边 4% 安全边距',
                checked: showSafe,
                disabled: false,
                onChange: (next: boolean) => setShowSafe(next),
              },
            ].map((item) => (
              <label key={item.key} className="flex items-center gap-micro cursor-pointer" title={item.hint}>
                <Toggle
                  checked={item.checked}
                  onChange={item.onChange}
                  label={item.label}
                  disabled={item.disabled}
                />
                <span className={item.checked ? 'text-text-primary' : 'text-text-secondary'}>{item.label}</span>
              </label>
            ))}
            <span className="ml-auto font-mono">
              {template ? `模板《${template.name}》· ${template.elements.length} 元素` : '未套用模板'}
            </span>
          </div>
        )}
      </div>

      {note && <p className="text-micro text-text-muted leading-relaxed">{note}</p>}
    </section>
  );
}
