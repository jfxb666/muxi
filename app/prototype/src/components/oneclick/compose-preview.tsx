/**
 * 阶段 3 真实预览（PRD F6）：把组合的绝对起止点换回「第几集 + 集内秒」，直接播原片。
 * - 不再用 120ms×20 帧的模拟动画；
 * - 跨集组合只播起点所在集，剩余时长如实提示；
 * - 原片不可读时给出明确原因，不放占位图冒充预览。
 */
import { useEffect, useRef, useState } from 'react';
import { Loader2, Play, Square } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';

const TOOLBTN =
  'rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary transition-colors hover:border-brand-primary hover:text-brand-primary disabled:cursor-not-allowed disabled:opacity-50';

export function ComposePreview() {
  const estimate = useOneclickStore((s) => s.estimate);
  const selection = useOneclickStore((s) => s.selection);
  const playing = useOneclickStore((s) => s.composePlaying);
  const setPlaying = useOneclickStore((s) => s.setComposePlaying);

  const [url, setUrl] = useState('');
  const [range, setRange] = useState<{ at: number; duration: number; tail: number; episode: number } | null>(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stopAtRef = useRef<number>(0);

  const combos = estimate?.combos ?? [];
  const target = combos.find((item) => item.no === selection[0]) ?? combos[0] ?? null;

  // 换组合 / 换工程：清掉旧视频与旧 URL
  useEffect(() => {
    setUrl('');
    setRange(null);
    setReason('');
    setPlaying(false);
  }, [target?.no, setPlaying]);

  const resolve = async (mode: 'full' | 'head5' | 'tail5') => {
    if (!target || !desktop?.previewResolve) return;
    setLoading(true);
    setReason('');
    try {
      const result = await desktop.previewResolve({
        episode: target.startEpisode,
        startMs: target.startMs,
        endMs: target.endMs,
      });
      if (!result.ok || !result.path) {
        setReason(result.reason || '预览不可用');
        setRange(null);
        setUrl('');
        return;
      }
      const at = Number(result.atSec) || 0;
      const duration = Number(result.durationSec) || 0;
      const head = mode === 'head5' ? Math.min(5, duration) : 0;
      const tail = mode === 'tail5' ? Math.max(0, duration - 5) : 0;
      setRange({ at: at + head, duration: Math.min(5, duration), tail: Number(result.tailSec) || 0, episode: target.startEpisode });
      if (tail > 0 && mode === 'tail5') {
        setRange({ at: at + tail, duration: Math.min(5, duration), tail: Number(result.tailSec) || 0, episode: target.startEpisode });
      }
      const media = await desktop.mediaUrl(result.path);
      if (!media.ok || !media.url) {
        setReason(media.reason ? `素材不可播放（${media.reason}）` : '素材不可播放');
        return;
      }
      setUrl(media.url);
      stopAtRef.current = (mode === 'tail5' ? at + tail : at + head) + Math.min(5, duration);
      setPlaying(true);
    } finally {
      setLoading(false);
    }
  };

  // 播放：seek 到起点，到终点自动停
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url || !range) return;
    if (playing) {
      if (Math.abs(video.currentTime - range.at) > 0.4) video.currentTime = range.at;
      void video.play().catch(() => {
        setPlaying(false);
        setReason('浏览器拒绝自动播放，请再点一次播放');
      });
    } else {
      video.pause();
    }
  }, [playing, url, range, setPlaying]);

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || !range) return;
    if (video.currentTime >= stopAtRef.current) {
      video.pause();
      setPlaying(false);
    }
  };

  if (!combos.length) {
    return (
      <section className="rounded-md border border-border-subtle bg-surface-raised p-base">
        <h2 className="text-h3 font-semibold text-text-primary">真实预览</h2>
        <p className="mt-tight text-caption text-text-muted">还没有组合。先在阶段 2 完成打点，实时预估会给出组合清单。</p>
      </section>
    );
  }

  return (
    <section
      data-testid="compose-preview"
      className="flex flex-col gap-snug rounded-md border border-border-subtle bg-surface-raised p-base"
    >
      <div className="flex items-center justify-between gap-snug">
        <h2 className="text-h3 font-semibold text-text-primary">真实预览</h2>
        <span className="text-caption text-text-muted u-num">
          {target ? `#${target.no} · E${target.startEpisode}` : ''}
        </span>
      </div>
      <div className="relative flex min-h-[220px] items-center justify-center overflow-hidden rounded-md bg-black">
        {url ? (
          <video
            ref={videoRef}
            src={url}
            playsInline
            preload="metadata"
            onTimeUpdate={onTimeUpdate}
            onEnded={() => setPlaying(false)}
            className="max-h-[300px] w-full object-contain"
          />
        ) : (
          <p className="px-base text-center text-caption text-text-muted">
            {reason || (loading ? '正在解析素材…' : '选一条组合，点「播完整条」或「只看开头 5 秒」')}
          </p>
        )}
      </div>
      {range ? (
        <p className="text-micro text-text-muted u-num">
          第 {range.episode} 集 · 起点 {range.at.toFixed(2)}s · 播 {range.duration.toFixed(1)}s
          {range.tail > 0.1 ? `（组合还跨到下一集，另剩 ${range.tail.toFixed(1)}s 本组件未播）` : ''}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-tight">
        <button type="button" className={TOOLBTN} onClick={() => void resolve('full')} disabled={loading || !target}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          播完整条
        </button>
        <button type="button" className={TOOLBTN} onClick={() => void resolve('head5')} disabled={loading || !target}>
          只看开头 5 秒
        </button>
        <button type="button" className={TOOLBTN} onClick={() => void resolve('tail5')} disabled={loading || !target}>
          只看结尾 5 秒
        </button>
        <button
          type="button"
          className={TOOLBTN}
          onClick={() => setPlaying(false)}
          disabled={!playing}
        >
          <Square className="h-4 w-4" />
          停止
        </button>
      </div>
    </section>
  );
}
