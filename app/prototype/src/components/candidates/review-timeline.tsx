import { useEffect, useId, useRef, useState } from 'react';
import { Save, Trash2 } from 'lucide-react';
import { desktop, type AiPoint, type PreviewResolveResult } from '../../desktop/bridge';
import { Button, Field, Input, Textarea } from '../lumen/ui';

export interface PointEdit {
  description: string;
  narration: string;
  startMs: number;
  endMs: number;
}

export function ReviewTimeline({
  point,
  onSave,
  onDelete,
}: {
  point: AiPoint;
  onSave: (edit: PointEdit) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const id = useId();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [preview, setPreview] = useState<PreviewResolveResult | null>(null);
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [description, setDescription] = useState(point.description);
  const [narration, setNarration] = useState(point.assigned_narration ?? '');
  const [startMs, setStartMs] = useState(point.start_ms);
  const [endMs, setEndMs] = useState(point.end_ms);

  useEffect(() => {
    let active = true;
    setError('');
    setPreview(null);
    setSource('');
    const api = desktop;
    if (!api) { setError('当前环境无法读取原片'); return; }
    api.previewResolve({ episode: point.episode, startMs: point.start_ms, endMs: point.end_ms })
      .then(async (resolved) => {
        if (!active) return;
        if (!resolved.ok) { setError(resolved.reason ?? '无法定位原片区间'); return; }
        const media = await api.mediaUrl(resolved.path ?? '');
        if (!active) return;
        if (!media.ok || !media.url) { setError(media.reason ?? '原片路径不可用'); return; }
        setPreview(resolved);
        setSource(media.url);
        setPositionMs(0);
      })
      .catch((reason: unknown) => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [point.point_id, point.episode, point.start_ms, point.end_ms]);

  const durationMs = Math.max(0, Math.round((preview?.durationSec ?? 0) * 1000));
  const invalidRange = !Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || endMs <= startMs;

  return (
    <section className="mt-4 rounded-md border border-paper-border bg-paper-soft p-3" aria-label={`${point.point_id} 抽查时间轴`}>
      <div className="overflow-hidden rounded-md bg-monitor">
        {source ? (
          <video
            ref={videoRef}
            className="aspect-video w-full bg-monitor object-contain"
            src={source}
            controls
            preload="metadata"
            aria-label={`第${point.episode}集原片抽查`}
            onLoadedMetadata={(event) => {
              const video = event.currentTarget;
              video.currentTime = preview?.atSec ?? 0;
            }}
            onTimeUpdate={(event) => {
              const video = event.currentTarget;
              const offsetMs = Math.max(0, (video.currentTime - (preview?.atSec ?? 0)) * 1000);
              setPositionMs(Math.min(durationMs, offsetMs));
              if (preview && video.currentTime >= (preview.atSec ?? 0) + (preview.durationSec ?? 0)) video.pause();
            }}
            onError={() => setError('原片加载失败，请检查素材目录与文件权限')}
          />
        ) : (
          <div className="flex aspect-video items-center justify-center px-4 text-center text-caption text-monitor-text">
            {error || '正在定位真实原片…'}
          </div>
        )}
      </div>
      {source && error ? <p className="mt-2 text-micro text-danger" role="alert">{error}</p> : null}
      <div className="mt-3 flex items-center gap-3">
        <input
          className="min-h-11 flex-1 accent-seal"
          type="range"
          min={0}
          max={Math.max(1, durationMs)}
          step={100}
          value={Math.min(positionMs, Math.max(1, durationMs))}
          aria-label="抽查播放位置"
          disabled={!preview || !durationMs}
          onChange={(event) => {
            const next = Number(event.target.value);
            setPositionMs(next);
            if (videoRef.current && preview) videoRef.current.currentTime = (preview.atSec ?? 0) + next / 1000;
          }}
        />
        <span className="lumen-numeric text-micro text-ink-muted">{(positionMs / 1000).toFixed(1)} / {(durationMs / 1000).toFixed(1)} 秒</span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="开始（毫秒）" htmlFor={`${id}-start`}>
          <Input id={`${id}-start`} type="number" min={0} step={100} value={startMs} onChange={(event) => setStartMs(Number(event.target.value))} />
        </Field>
        <Field label="结束（毫秒）" htmlFor={`${id}-end`} error={invalidRange ? '结束时间必须晚于开始时间' : undefined}>
          <Input id={`${id}-end`} type="number" min={1} step={100} value={endMs} onChange={(event) => setEndMs(Number(event.target.value))} />
        </Field>
      </div>
      <Field className="mt-3" label="高光说明" htmlFor={`${id}-description`}>
        <Input id={`${id}-description`} value={description} onChange={(event) => setDescription(event.target.value)} />
      </Field>
      <Field className="mt-3" label="分配旁白" htmlFor={`${id}-narration`} hint="留空表示无旁白；不会生成虚构台词。">
        <Textarea id={`${id}-narration`} value={narration} onChange={(event) => setNarration(event.target.value)} />
      </Field>
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        <Button variant="danger" disabled={busy} onClick={async () => { setBusy(true); await onDelete(); setBusy(false); }}>
          <Trash2 size={18} aria-hidden="true" /> 删除候选点
        </Button>
        <Button disabled={busy || invalidRange} onClick={async () => {
          setBusy(true);
          await onSave({ description, narration, startMs, endMs });
          setBusy(false);
        }}>
          <Save size={18} aria-hidden="true" /> {busy ? '正在保存…' : '保存修改'}
        </Button>
      </div>
    </section>
  );
}
