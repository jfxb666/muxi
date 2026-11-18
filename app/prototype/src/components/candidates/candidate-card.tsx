import { useEffect, useRef, useState } from 'react';
import { Check, CircleDashed, ScanSearch, X } from 'lucide-react';
import { desktop, type AiPoint } from '../../desktop/bridge';
import type { CandidateDecision } from '../../utils/selection-state';
import { needsReview, scorePercent } from '../../utils/selection-candidates';
import { Badge, Button, Card, cx } from '../lumen/ui';
import { ReviewTimeline, type PointEdit } from './review-timeline';

function CandidateThumbnail({ point }: { point: AiPoint }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [source, setSource] = useState('');
  const [atSec, setAtSec] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = rootRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: '160px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    const api = desktop;
    if (!api) { setError('当前环境无法读取真实帧'); return; }
    api.previewResolve({ episode: point.episode, startMs: point.start_ms, endMs: Math.min(point.end_ms, point.start_ms + 1000) })
      .then(async (result) => {
        if (!active) return;
        if (!result.ok) { setError(result.reason ?? '真实帧定位失败'); return; }
        const media = await api.mediaUrl(result.path ?? '');
        if (!active) return;
        if (!media.ok || !media.url) { setError(media.reason ?? '真实帧路径不可用'); return; }
        setAtSec(result.atSec ?? 0);
        setSource(media.url);
      })
      .catch((reason: unknown) => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [visible, point.episode, point.start_ms, point.end_ms]);

  return (
    <div ref={rootRef} className="relative flex aspect-video items-center justify-center overflow-hidden rounded-t-lg bg-monitor text-monitor-text" role="img" aria-label={`第${point.episode}集候选真实首帧`}>
      {source ? (
        <video
          className={cx('h-full w-full object-cover transition-opacity', ready ? 'opacity-100' : 'opacity-0')}
          src={source}
          muted
          playsInline
          preload="metadata"
          onLoadedMetadata={(event) => { event.currentTarget.currentTime = atSec; }}
          onSeeked={() => setReady(true)}
          onError={() => setError('真实帧不可用，请检查原片')}
        />
      ) : null}
      {!ready ? <span className="absolute px-4 text-center text-caption">{error || (visible ? '正在读取真实首帧…' : '真实首帧')}</span> : null}
      <span className="absolute right-2 top-2 rounded-sm bg-monitor px-2 py-1 font-mono text-micro tabular-nums text-monitor-text">
        {((point.end_ms - point.start_ms) / 1000).toFixed(1)}s
      </span>
    </div>
  );
}

const decisionStyles: Record<CandidateDecision, string> = {
  accepted: 'border-success bg-success-soft text-success',
  pending: 'border-warning bg-warning-soft text-ink-secondary',
  rejected: 'border-paper-border bg-paper-soft text-ink-muted',
};

export function CandidateCard({
  point,
  decision,
  reviewOpen,
  onToggleReview,
  onDecision,
  onSave,
  onDelete,
}: {
  point: AiPoint;
  decision: CandidateDecision;
  reviewOpen: boolean;
  onToggleReview: () => void;
  onDecision: (decision: CandidateDecision) => void;
  onSave: (edit: PointEdit) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const narration = point.assigned_narration?.trim() || '无旁白 · 仅画面高光';
  const review = needsReview(point);
  return (
    <Card className="min-w-0 overflow-hidden" data-point-id={point.point_id} data-decision={decision}>
      <CandidateThumbnail point={point} />
      <div className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <Badge variant={point.type === 'hook' ? 'danger' : 'info'}>{point.type === 'hook' ? '钩子' : '高光'}</Badge>
            {review ? <Badge variant="warning">△ 建议抽查</Badge> : null}
          </div>
          <span className="lumen-numeric text-body-lg font-semibold text-seal-dark" aria-label={`评分 ${scorePercent(point)}`}>{scorePercent(point)}</span>
        </div>
        <h3 className="mt-3 line-clamp-2 font-title text-title-sm text-ink">{point.description || '未命名高光'}</h3>
        <p className="mt-1 text-micro text-ink-muted">第 <span className="lumen-numeric">{point.episode}</span> 集 · {point.tag || '未分类'}</p>
        <p className="mt-3 line-clamp-2 min-h-10 text-caption text-ink-secondary">{narration}</p>
        {typeof point.confidence === 'number' && Number.isFinite(point.confidence) ? (
          <p className="mt-2 text-micro text-ink-muted">模型自评置信度 <span className="lumen-numeric">{Math.round(point.confidence * 100)}%</span>（非校准概率）</p>
        ) : null}
        <div className="mt-4 grid grid-cols-3 gap-2" aria-label={`${point.point_id} 候选判断`}>
          {([
            ['accepted', '采纳', Check],
            ['pending', '待定', CircleDashed],
            ['rejected', '放弃', X],
          ] as const).map(([value, label, Icon]) => (
            <Button
              key={value}
              className={cx('min-w-0 px-2', decision === value && decisionStyles[value])}
              aria-label={`${label}候选 ${point.point_id}`}
              aria-pressed={decision === value}
              onClick={() => onDecision(value)}
            >
              <Icon size={17} aria-hidden="true" /> {label}
            </Button>
          ))}
        </div>
        <Button className="mt-2 w-full" variant="ghost" aria-expanded={reviewOpen} onClick={onToggleReview}>
          <ScanSearch size={18} aria-hidden="true" /> {reviewOpen ? '收起抽查' : '展开抽查时间轴'}
        </Button>
        {reviewOpen ? <ReviewTimeline point={point} onSave={onSave} onDelete={onDelete} /> : null}
      </div>
    </Card>
  );
}
