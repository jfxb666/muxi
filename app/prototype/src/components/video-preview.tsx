import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { TemplateOrientation, TemplatePreset } from '../stores/start.store';
import { TemplateOverlay } from './template-overlay';
import { Toggle } from './ui/toggle';
import { Tooltip } from './ui/tooltip';

export const FRAME_SEC = 1 / 30;
/** 内置示例源：主源挂了就退到备源，两个都是公开 CC 素材 */
export const DEMO_SOURCES = [
  'https://media.w3.org/2010/05/sintel/trailer.mp4',
  'https://mdn.github.io/shared-assets/videos/flower.mp4',
];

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
  /** 外部定位请求：token 变化时跳到 sec */
  seekRequest?: { sec: number; token: number } | null;
  autoPlayOnSeek?: boolean;
  onTimeChange?: (current: number, duration: number) => void;
  onMediaInfo?: (info: { width: number; height: number; duration: number }) => void;
  onSourceChange?: (label: string) => void;
  /** 自定义进度条（剪辑页用来画切点）；不传则渲染普通进度条 */
  renderProgress?: (state: VideoPreviewState & { seekTo: (sec: number) => void }) => ReactNode;
  /** 右上角角标（剪辑页「片尾段」） */
  renderBadge?: (state: VideoPreviewState) => ReactNode;
  /** 片尾段压制模板叠加层（剪辑页用） */
  suppressOverlay?: boolean;
  emptyHint?: string;
  note?: string;
  showOverlayToggles?: boolean;
  showSourceBar?: boolean;
  demoLabel?: string;
  autoLoadDemo?: boolean;
}

export function VideoPreview({
  orientation,
  template,
  title,
  seekRequest,
  autoPlayOnSeek = true,
  onTimeChange,
  onMediaInfo,
  onSourceChange,
  renderProgress,
  renderBadge,
  suppressOverlay = false,
  emptyHint,
  note,
  showOverlayToggles = true,
  showSourceBar = true,
  demoLabel = '示例视频',
  autoLoadDemo = false,
}: VideoPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const [src, setSrc] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [isDemo, setIsDemo] = useState(false);
  const [demoIdx, setDemoIdx] = useState(0);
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
  const [showTemplate, setShowTemplate] = useState(true);
  const [showSubtitle, setShowSubtitle] = useState(true);
  const [showSafe, setShowSafe] = useState(false);

  const seekTo = useCallback(
    (sec: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.duration)) return;
      video.currentTime = Math.max(0, Math.min(video.duration, sec));
      setCurrent(video.currentTime);
    },
    [],
  );

  /** 外部定位（剪辑页点条目 / 验收定位） */
  useEffect(() => {
    if (!seekRequest) return;
    seekTo(seekRequest.sec);
    if (autoPlayOnSeek) void videoRef.current?.play().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekRequest?.token]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(
    () => () => {
      if (src && !isDemo) URL.revokeObjectURL(src);
    },
    [src, isDemo],
  );

  useEffect(() => {
    onTimeChange?.(current, duration);
  }, [current, duration, onTimeChange]);

  const loadDemo = useCallback(() => {
    if (src && !isDemo) URL.revokeObjectURL(src);
    setSrc(DEMO_SOURCES[0]);
    setDemoIdx(0);
    setIsDemo(true);
    setSourceName('内置示例视频（公开 CC 素材）');
    setErrorText(null);
    setCurrent(0);
    onSourceChange?.('内置示例视频（公开 CC 素材）');
  }, [src, isDemo, onSourceChange]);

  useEffect(() => {
    if (autoLoadDemo && !src) loadDemo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLoadDemo, src]);

  const loadFile = (file: File) => {
    if (!file.type.startsWith('video/')) {
      setErrorText('只支持视频文件（MP4 / MOV / WebM）');
      return;
    }
    if (src && !isDemo) URL.revokeObjectURL(src);
    const url = URL.createObjectURL(file);
    setSrc(url);
    setIsDemo(false);
    setSourceName(file.name);
    setErrorText(null);
    setCurrent(0);
    onSourceChange?.(file.name);
  };

  const onLoadedMetadata = (video: HTMLVideoElement) => {
    const nextDuration = Number.isFinite(video.duration) ? video.duration : 0;
    setDuration(nextDuration);
    video.volume = volume;
    video.playbackRate = rate;
    onMediaInfo?.({ width: video.videoWidth, height: video.videoHeight, duration: nextDuration });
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

  /** 键盘：空格播放/暂停，←/→ 逐帧，J/L ±1s，K 暂停 */
  useEffect(() => {
    const onKeydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (target?.isContentEditable) return;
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

  return (
    <section className="flex flex-col gap-snug min-w-0">
      {showSourceBar && (
        <div className="flex items-center justify-between gap-snug">
          <div className="flex items-center gap-tight min-w-0">
            <span className="text-caption text-text-muted shrink-0">预览片源</span>
            <span className="text-caption font-mono text-text-secondary truncate">
              {sourceName || '未载入片源'}
            </span>
            {isDemo && (
              <span className="text-micro px-micro py-micro rounded border border-border-subtle text-text-muted shrink-0">
                示例
              </span>
            )}
          </div>
          <div className="flex items-center gap-micro shrink-0">
            <label className="ui-btn ui-btn--secondary cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              载入本地视频
              <input
                type="file"
                accept="video/mp4,video/quicktime,image/webm,video/webm"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) loadFile(file);
                  event.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={loadDemo}
              className="ui-btn ui-btn--ghost"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {demoLabel}
            </button>
          </div>
        </div>
      )}

      {/* 播放舞台：横 16:9 / 竖 9:16，竖屏两侧留黑 */}
      <div
        ref={stageRef}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files?.[0];
          if (file) loadFile(file);
        }}
        className={`relative w-full bg-black rounded-xl overflow-hidden border border-border-subtle flex items-center justify-center ${
          isFullscreen ? 'rounded-none' : ''
        }`}
        style={{
          aspectRatio: isFullscreen ? undefined : orientation === 'landscape' ? '16 / 9' : '9 / 16',
          maxHeight: isFullscreen || orientation === 'landscape' ? undefined : 'min(58vh, 560px)',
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
              onEnded={() => setPlaying(false)}
              onError={() => {
                if (isDemo && demoIdx === 0) {
                  setDemoIdx(1);
                  setSrc(DEMO_SOURCES[1]);
                  return;
                }
                setErrorText('片源无法解码或网络不可达，请改载本地视频');
              }}
            />

            {template && showTemplate && !suppressOverlay && (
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

            {renderBadge?.(state)}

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
          <div
            className="w-full h-full flex flex-col items-center justify-center gap-tight text-center px-base bg-gradient-to-br from-surface-elevated/40 to-black"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const file = event.dataTransfer.files?.[0];
              if (file) loadFile(file);
            }}
          >
            <p className="text-body text-text-secondary">{emptyHint ?? '把本地视频拖到这里，或'}</p>
            <div className="flex items-center gap-snug">
              <label className="ui-btn ui-btn--primary ui-btn--md cursor-pointer">
                载入本地视频
                <input
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) loadFile(file);
                    event.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={loadDemo}
                className="ui-btn ui-btn--secondary ui-btn--md"
              >
                用内置示例视频
              </button>
            </div>
            <p className="text-micro text-text-muted font-mono">浏览器原生 video · 不做解码分析 · 不接 ffmpeg</p>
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
          <Tooltip content="上一帧 ←（30fps）">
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
            title="播放 / 暂停（空格、K）"
            aria-label={playing ? '暂停' : '播放'}
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <Tooltip content="下一帧 →（30fps）">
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
            <Tooltip content="全屏（Esc 退出）">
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
                hint: template ? '只叠在正片段，片尾段自动不叠' : '当前项目未套用模板',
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
