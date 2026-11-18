import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, TriangleAlert } from 'lucide-react';
import { desktop, type ComboItem, type PreviewSegment } from '../../desktop/bridge';
import { PLAYBACK_WINDOWS, resolvePlaybackSegments, type PlaybackWindow } from '../../utils/playback-segments';
import { Button, Card, cx } from '../lumen/ui';

interface Loaded {
  mediaUrls: string[];
  segments: PreviewSegment[];
}

/**
 * 组合真实预览:previewResolve 拿到按集片段 → mediaUrl 换成可播放地址 →
 * 一个 <video> 逐段播放集内区间。整组时间轴由真实片段时长算出,不用计时器伪造。
 */
export function ComboPlayer({ combo, onClose }: { combo: ComboItem; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const ticketRef = useRef(0);
  const [range, setRange] = useState<PlaybackWindow>('full');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [spans, setSpans] = useState<PreviewSegment[]>([]);
  const [spanIndex, setSpanIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  /** 一次加载:拿到片段与每段可播放地址;快速切组合时旧回包按领号丢弃 */
  const load = useCallback(async () => {
    const ticket = ticketRef.current + 1;
    ticketRef.current = ticket;
    setLoading(true);
    setError('');
    setLoaded(null);
    setSpanIndex(0);
    setPlaying(false);
    const api = desktop;
    if (!api) {
      setLoading(false);
      setError('当前环境无法读取原片');
      return;
    }
    try {
      const resolved = await api.previewResolve({
        episode: combo.startEpisode,
        startMs: combo.startMs,
        endMs: combo.endMs,
      });
      if (ticketRef.current !== ticket) return;
      if (!resolved.ok) {
        setLoading(false);
        setError(resolved.reason ?? '无法定位这条组合的原片区间');
        return;
      }
      const raw = Array.isArray(resolved.segments) && resolved.segments.length
        ? resolved.segments
        : resolved.path && Number.isFinite(resolved.atSec) && Number.isFinite(resolved.durationSec)
          ? [{ episode: combo.startEpisode, path: resolved.path, atSec: resolved.atSec as number, durationSec: resolved.durationSec as number }]
          : [];
      const urls: string[] = [];
      for (const segment of raw) {
        const media = await api.mediaUrl(segment.path);
        if (ticketRef.current !== ticket) return;
        if (!media.ok || !media.url) {
          setLoading(false);
          setError(media.reason ?? `第 ${segment.episode} 集原片不可用:${segment.path}`);
          return;
        }
        urls.push(media.url);
      }
      if (ticketRef.current !== ticket) return;
      setLoaded({ mediaUrls: urls, segments: raw });
      setLoading(false);
    } catch (reason) {
      if (ticketRef.current !== ticket) return;
      setLoading(false);
      setError(String(reason));
    }
  }, [combo.startEpisode, combo.startMs, combo.endMs]);

  useEffect(() => {
    void load();
    return () => {
      // 卸载时作废在途请求,避免回包写入已卸载组件
      ticketRef.current += 1;
    };
  }, [load]);

  /** 片段来自真实 previewResolve;没有回包时不编造计划 */
  const plan = useMemo(() => {
    if (!loaded) return null;
    return resolvePlaybackSegments({ segments: loaded.segments, window: range });
  }, [loaded, range]);

  const spansOfPlan = plan?.ok ? plan.spans : [];

  /** 切到指定段:media 换成该段地址,并把播放位置定位到该段起点 */
  const goto = useCallback((index: number, autoplay = true) => {
    if (!loaded) return;
    const span = spansOfPlan[index];
    const video = videoRef.current;
    if (!span || !video) return;
    setSpanIndex(index);
    const src = loaded.mediaUrls[index] ?? loaded.mediaUrls[0] ?? '';
    if (video.src !== src) video.src = src;
    const seek = () => {
      video.currentTime = span.fromSec;
      if (autoplay) void video.play().catch(() => setPlaying(false));
    };
    if (video.readyState >= 1) seek();
    else video.addEventListener('loadedmetadata', seek, { once: true });
  }, [loaded, spansOfPlan]);

  useEffect(() => {
    // 窗口切换后定位到新计划的第一段
    if (!loaded || !plan?.ok) return;
    goto(0, false);
  }, [loaded, plan, goto]);

  const totalSec = plan?.ok ? plan.totalSec : 0;
  const currentSpan = spansOfPlan[spanIndex];

  return (
    <Card className="flex flex-col gap-3 p-4">
      <section aria-label="组合预览" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-title text-title-sm text-ink">组合 #{combo.no} 预览</h2>
          <div className="flex items-center gap-1" role="radiogroup" aria-label="预览窗口" aria-controls="combo-preview-stage">
            {PLAYBACK_WINDOWS.map((item) => (
              <Button
                key={item.id}
                variant={range === item.id ? 'secondary' : 'ghost'}
                role="radio"
                aria-checked={range === item.id}
                aria-label={item.label}
                onClick={() => setRange(item.id)}
              >
                {item.label}
              </Button>
            ))}
            <Button variant="ghost" aria-label="关闭组合预览" onClick={onClose}>关闭</Button>
          </div>
        </div>

        <div id="combo-preview-stage" className="flex flex-col gap-3">

        {loading ? <p className="text-caption text-ink-secondary">正在定位真实原片…</p> : null}
        {error ? (
          <p role="alert" className="flex items-center gap-2 text-caption text-danger">
            <TriangleAlert size={18} aria-hidden="true" /> {error}
          </p>
        ) : null}

        {loaded && plan?.ok ? (
          <>
            <div className="overflow-hidden rounded-md bg-monitor">
              <video
                ref={videoRef}
                className="aspect-video w-full bg-monitor object-contain"
                controls
                preload="metadata"
                aria-label={`组合 ${combo.no} 整片预览`}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onError={() => setError('原片加载失败,请检查素材目录与文件权限')}
                onTimeUpdate={(event) => {
                  const video = event.currentTarget;
                  const span = currentSpan;
                  if (!span) return;
                  // 段末切下一段;最后一段到点结束就停下,不越过窗口
                  if (video.currentTime >= span.toSec - 0.05) {
                    if (spanIndex + 1 < spansOfPlan.length) goto(spanIndex + 1, true);
                    else video.pause();
                  }
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-caption text-ink-secondary">
              <span className="lumen-numeric">整组 {totalSec.toFixed(1)} 秒</span>
              {range !== 'full' ? <span>{Math.min(5, totalSec).toFixed(1)} 秒窗口</span> : null}
              {range === 'tail5' ? <span>从整组末尾向前</span> : null}
              <span>
                第 {currentSpan?.episode ?? combo.startEpisode} 集 · {currentSpan ? `${currentSpan.fromSec.toFixed(1)}s → ${currentSpan.toSec.toFixed(1)}s` : '—'}
              </span>
              <Button
                variant="ghost"
                aria-label={playing ? '暂停预览' : '播放预览'}
                onClick={() => {
                  const video = videoRef.current;
                  if (!video) return;
                  if (video.paused) void video.play().catch(() => setPlaying(false));
                  else video.pause();
                }}
              >
                {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
                {playing ? '暂停' : '播放'}
              </Button>
              <Button
                variant="ghost"
                aria-label="从头重播"
                onClick={() => goto(0, true)}
              >
                <RotateCcw size={18} aria-hidden="true" /> 从头重播
              </Button>
            </div>
            <ol className="flex flex-wrap gap-2" aria-label="播放片段">
              {spansOfPlan.map((span, index) => (
                <li
                  key={`${span.episode}-${index}`}
                  aria-current={index === spanIndex ? 'true' : undefined}
                  className={cx(
                    'flex items-center gap-2 rounded-md border px-2 py-1 text-micro',
                    index === spanIndex ? 'border-seal bg-seal-soft text-ink' : 'border-paper-border text-ink-secondary',
                  )}
                >
                  <span className="lumen-numeric">
                    第 {span.episode} 集 · {(span.toSec - span.fromSec).toFixed(1)} 秒
                  </span>
                  <Button variant="ghost" aria-label={`跳到第 ${index + 1} 段(第 ${span.episode} 集)`} onClick={() => goto(index, true)}>
                    跳段
                  </Button>
                </li>
              ))}
            </ol>
            {spansOfPlan.length > 1 ? (
              <p className="text-micro text-ink-muted">
                这条组合跨 {spansOfPlan.length} 段原片,每段只播放集内指定区间,段末自动接下一段。
              </p>
            ) : null}
          </>
        ) : null}
        </div>
        {loaded && plan && !plan.ok ? (
          <p role="alert" className="flex items-center gap-2 text-caption text-danger">
            <TriangleAlert size={18} aria-hidden="true" /> {plan.reason}
          </p>
        ) : null}
      </section>
    </Card>
  );
}