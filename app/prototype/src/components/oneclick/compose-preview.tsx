/**
 * 阶段 3 真实预览（PRD F6）：把组合的绝对起止点换回「第几集 + 集内秒」，直接播原片。
 * - 组合跨集时按集拆成 segments，顺序连续播放；
 * - 不再用模拟动画，也不假装播完第一集就等于播完整条；
 * - 原片不可读时给出明确原因，不放占位图冒充预览。
 * W3.4 成片工位升级：预览改「紧凑行」挂在组合表上方——单条 32px 行
 * （封面缩略 + 序号/分集 + 时长 + 播放/暂停 + 进度点），主画面只有点播时才撑开；
 * 播放器与表格看—选—排一屏完成，不再各占半屏。
 */
import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { episodeLabel, formatDuration } from '../../utils/combo-table';

const TOOLBTN =
  'rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary u-t-hover hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50';

interface Clip {
  url: string;
  episode: number;
  atSec: number;
  durationSec: number;
}

export function ComposePreview() {
  const estimate = useOneclickStore((s) => s.estimate);
  const selection = useOneclickStore((s) => s.selection);
  const playing = useOneclickStore((s) => s.composePlaying);
  const setPlaying = useOneclickStore((s) => s.setComposePlaying);

  const [playlist, setPlaylist] = useState<Clip[]>([]);
  const [index, setIndex] = useState(0);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const advancingRef = useRef(false);

  const combos = estimate?.combos ?? [];
  const target = combos.find((item) => item.no === selection[0]) ?? combos[0] ?? null;
  const current = playlist[index] ?? null;
  const total = playlist.reduce((sum, clip) => sum + clip.durationSec, 0);

  useEffect(() => {
    setPlaylist([]);
    setIndex(0);
    setReason('');
    setPlaying(false);
  }, [target?.no, setPlaying]);

  const resolve = async (mode: 'full' | 'head5' | 'tail5') => {
    if (!target || !desktop?.previewResolve || !desktop.mediaUrl) return;
    setLoading(true);
    setReason('');
    setExpanded(true);
    try {
      const result = await desktop.previewResolve({
        episode: target.startEpisode,
        startMs: target.startMs,
        endMs: target.endMs,
      });
      const segments = result.segments ?? [];
      if (!result.ok || segments.length === 0) {
        setReason(result.reason || '预览不可用');
        setPlaylist([]);
        return;
      }

      const clips: Clip[] = [];
      for (const segment of segments) {
        const media = await desktop.mediaUrl(segment.path);
        if (!media.ok || !media.url) continue;
        clips.push({
          url: media.url,
          episode: segment.episode,
          atSec: segment.atSec,
          durationSec: segment.durationSec,
        });
      }
      if (clips.length === 0) {
        setReason('原片不可播放（media:// 未授权或文件已移动）');
        setPlaylist([]);
        return;
      }

      let next = clips;
      if (mode === 'head5') {
        const first = clips[0];
        next = [{ ...first, durationSec: Math.min(5, first.durationSec) }];
      } else if (mode === 'tail5') {
        const last = clips[clips.length - 1];
        const keep = Math.min(5, last.durationSec);
        next = [{ ...last, atSec: last.atSec + last.durationSec - keep, durationSec: keep }];
      }
      setPlaylist(next);
      setIndex(0);
      setPlaying(true);
    } finally {
      setLoading(false);
    }
  };

  // 播放状态变化：seek 到片段起点，播到片段终点自动切下一段
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !current) return;
    if (playing) {
      if (video.readyState >= 1) {
        if (Math.abs(video.currentTime - current.atSec) > 0.3) video.currentTime = current.atSec;
        void video.play().catch(() => {
          setPlaying(false);
          setReason('浏览器拒绝自动播放，请再点一次播放');
        });
      }
    } else {
      video.pause();
    }
  }, [playing, current, setPlaying]);

  const advance = () => {
    if (advancingRef.current) return;
    if (index + 1 < playlist.length) {
      advancingRef.current = true;
      setIndex((value) => value + 1);
      window.setTimeout(() => {
        advancingRef.current = false;
      }, 200);
    } else {
      setPlaying(false);
    }
  };

  const onLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video || !current) return;
    video.currentTime = current.atSec;
    if (playing) void video.play().catch(() => setPlaying(false));
  };

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || !current) return;
    if (video.currentTime >= current.atSec + current.durationSec - 0.05) advance();
  };

  const toggleExpand = () => {
    if (expanded) {
      setPlaying(false);
      setExpanded(false);
      return;
    }
    setExpanded(true);
    if (!current) void resolve('full');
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
      className="flex flex-col gap-tight u-glass rounded-xl p-base"
    >
      {/* W3.4 紧凑预览行:不点播时只占一行,主画面点播才展开 */}
      <div className="flex items-center gap-snug rounded-md border border-border-subtle bg-surface-base px-snug py-tight">
        <button
          type="button"
          data-testid="compose-preview-toggle"
          onClick={toggleExpand}
          disabled={loading || !target}
          aria-label={expanded ? '收起预览画面' : '展开预览画面'}
          title={expanded ? '收起预览画面' : '展开并播放所选组合'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-border-subtle bg-surface-raised text-text-secondary u-t-hover hover:border-brand-primary hover:text-brand-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {expanded ? <Pause aria-hidden="true" className="h-3.5 w-3.5" /> : <Play aria-hidden="true" className="h-3.5 w-3.5" />}
        </button>
        <span className="min-w-0 flex-1 truncate text-caption font-medium text-text-primary">
          真实预览 · {target ? `#${target.no} · ${episodeLabel(target)}` : ''}
        </span>
        {current ? (
          <span className="shrink-0 text-micro text-text-muted u-num">
            {formatDuration(current.durationSec * 1000)} · {playing ? '播放中' : '已暂停'}
          </span>
        ) : (
          <span className="shrink-0 text-micro text-text-muted">
            {target ? `${formatDuration(target.endMs - target.startMs)} · 点 ▶ 播完整条` : ''}
          </span>
        )}
      </div>
      {expanded ? (
        <>
          <div className="relative flex min-h-[180px] items-center justify-center overflow-hidden rounded-md bg-black">
            {current ? (
              <video
                ref={videoRef}
                src={current.url}
                playsInline
                preload="metadata"
                onLoadedMetadata={onLoadedMetadata}
                onTimeUpdate={onTimeUpdate}
                onEnded={advance}
                className="max-h-[240px] w-full object-contain"
              />
            ) : (
              <p className="px-base text-center text-caption text-text-muted">
                {reason || (loading ? '正在解析素材…' : '选一条组合，点「播完整条」或「只看开头 5 秒」')}
              </p>
            )}
          </div>
          {current ? (
            <p className="text-micro text-text-muted u-num">
              第 {current.episode} 集 · 片段 {index + 1}/{playlist.length} · 起点 {current.atSec.toFixed(2)}s · 播{' '}
              {current.durationSec.toFixed(1)}s · 合计 {total.toFixed(1)}s
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-tight">
            <button type="button" className={TOOLBTN} onClick={() => void resolve('full')} disabled={loading || !target}>
              播完整条
            </button>
            <button type="button" className={TOOLBTN} onClick={() => void resolve('head5')} disabled={loading || !target}>
              只看开头 5 秒
            </button>
            <button type="button" className={TOOLBTN} onClick={() => void resolve('tail5')} disabled={loading || !target}>
              只看结尾 5 秒
            </button>
            <button type="button" className={TOOLBTN} onClick={() => setPlaying(false)} disabled={!playing}>
              停止
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
