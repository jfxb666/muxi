import { useCallback, useEffect, useRef, useState } from 'react';
import { Filter, Search } from 'lucide-react';
import { desktop, type AiPoint } from '../../desktop/bridge';
import type { AnalysisStatus } from '../../hooks/use-analysis';
import { useSelectionStore } from '../../stores/selection.store';
import { candidateCounts, filterCandidates, type CandidateFilter } from '../../utils/selection-candidates';
import type { CandidateDecision } from '../../utils/selection-state';
import { Button, EmptyState, Field, Input } from '../lumen/ui';
import { CandidateCard } from './candidate-card';
import type { PointEdit } from './review-timeline';

const filters: Array<{ value: CandidateFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '未判断' },
  { value: 'accepted', label: '已采纳' },
  { value: 'review', label: '建议抽查' },
  { value: 'visual', label: '仅画面' },
];

interface DeletedPoint {
  point: AiPoint;
  decision: CandidateDecision;
}

export function CandidatePool({
  analysisStatus,
  analysisError,
  onRetry,
  onCancel,
}: {
  analysisStatus: AnalysisStatus;
  analysisError: string;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const points = useSelectionStore((state) => state.points);
  const decisions = useSelectionStore((state) => state.decisions);
  const setPoints = useSelectionStore((state) => state.setPoints);
  const setDecision = useSelectionStore((state) => state.setDecision);
  const [filter, setFilter] = useState<CandidateFilter>('all');
  const [query, setQuery] = useState('');
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [deleted, setDeleted] = useState<DeletedPoint | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visiblePoints = filterCandidates(points, decisions, filter, query);
  const counts = candidateCounts(points, decisions);

  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  const undoDelete = useCallback(async () => {
    if (!deleted || !desktop) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    const snapshot = deleted;
    setDeleted(null);
    const result = await desktop.aiPointsUpsert(snapshot.point);
    if (result.ok) {
      setPoints(result.points);
      if (snapshot.decision !== 'pending') setDecision(snapshot.point.point_id, snapshot.decision);
      setError('');
    } else {
      setDeleted(snapshot);
      setError(result.error ?? '撤销失败，请重试');
    }
  }, [deleted, setDecision, setPoints]);

  useEffect(() => {
    if (!deleted) return;
    const handleKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        void undoDelete();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [deleted, undoDelete]);

  const savePoint = async (point: AiPoint, edit: PointEdit): Promise<boolean> => {
    if (!desktop) return false;
    const previous = points;
    const next = { ...point, description: edit.description, assigned_narration: edit.narration, start_ms: edit.startMs, end_ms: edit.endMs };
    setPoints(points.map((item) => item.point_id === point.point_id ? next : item));
    try {
      const result = await desktop.aiPointsUpsert(next);
      if (!result.ok) {
        setPoints(previous);
        setError(result.error ?? '保存失败，已恢复原候选点');
        return false;
      }
      setPoints(result.points);
      setError('');
      return true;
    } catch (cause) {
      setPoints(previous);
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  };

  const deletePoint = async (point: AiPoint): Promise<boolean> => {
    if (!desktop) return false;
    const previous = points;
    const previousDecision = decisions[point.point_id] ?? 'pending';
    setPoints(points.filter((item) => item.point_id !== point.point_id));
    setReviewId(null);
    try {
      const result = await desktop.aiPointsDelete(point.point_id);
      if (!result.ok) {
        setPoints(previous);
        setError(result.error ?? '删除失败，已恢复原候选点');
        return false;
      }
      setPoints(result.points);
      if (result.removed) {
        if (undoTimer.current) clearTimeout(undoTimer.current);
        setDeleted({ point, decision: previousDecision });
        undoTimer.current = setTimeout(() => setDeleted(null), 6000);
      }
      setError(result.removed ? '' : '候选点已不存在，列表已刷新');
      return result.removed;
    } catch (cause) {
      setPoints(previous);
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  };

  return (
    <section className="mx-auto w-full max-w-[1600px] p-4 md:p-6" aria-labelledby="candidate-pool-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-caption text-ink-muted">云端 AI 边扫边出，本地规则结果同样保留真实来源</p>
          <h1 id="candidate-pool-title" className="mt-1 font-title text-title text-ink">候选池</h1>
        </div>
        <p className="lumen-numeric text-caption text-ink-muted">{points.length} 个候选 · {counts.accepted} 条已采纳</p>
      </div>

      {analysisStatus === 'running' ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-info bg-info-soft p-3 text-caption text-info" role="status">
          <span>正在扫描，已保留 {points.length} 条候选；可以继续判断。</span>
          <Button onClick={onCancel}>停止扫描</Button>
        </div>
      ) : null}
      {analysisStatus === 'error' || analysisError ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-soft p-3 text-caption text-danger" role="alert">
          <span>{analysisError || '扫描失败'}；已完成的候选仍保留。</span>
          <Button onClick={onRetry}>重试扫描</Button>
        </div>
      ) : null}
      {error ? <p className="mt-4 rounded-md border border-danger bg-danger-soft p-3 text-caption text-danger" role="alert">{error}</p> : null}
      {deleted ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-success bg-success-soft p-3 text-caption text-success" role="status">
          <span>已删除候选点，可在 6 秒内撤销（Ctrl/⌘+Z）。</span>
          <Button onClick={() => void undoDelete()}>撤销删除</Button>
        </div>
      ) : null}

      <div className="sticky top-0 z-10 -mx-1 mt-5 bg-paper px-1 py-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap gap-2" aria-label="候选筛选">
            {filters.map((item) => {
              const count = item.value === 'all' ? points.length
                : item.value === 'review' ? counts.review
                  : item.value === 'visual' ? filterCandidates(points, decisions, 'visual', '').length
                    : counts[item.value];
              return (
                <Button key={item.value} variant="ghost" className={filter === item.value ? 'border-paper-border bg-paper-soft text-ink' : ''} aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>
                  {item.label} <span className="lumen-numeric">{count}</span>
                </Button>
              );
            })}
          </div>
          <Field className="w-full xl:max-w-sm" label="搜索候选" htmlFor="candidate-search">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3.5 text-ink-faint" size={18} aria-hidden="true" />
              <Input id="candidate-search" className="pl-10" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索旁白、说明或集号" />
            </div>
          </Field>
        </div>
      </div>

      {analysisStatus === 'running' && points.length === 0 ? (
        <EmptyState title="正在产生第一批候选" description="扫描不会阻塞；完成后会显示真实首帧与模型自评置信度。" />
      ) : points.length === 0 ? (
        <EmptyState title="还没有候选点" description="从当前工程原片运行分析；无结果时不会生成演示卡片。" action={<Button onClick={onRetry}><Filter size={18} aria-hidden="true" /> 开始扫描</Button>} />
      ) : visiblePoints.length === 0 ? (
        <EmptyState title="当前筛选没有候选" description="清空搜索或切换筛选，已有判断不会丢失。" action={<Button onClick={() => { setFilter('all'); setQuery(''); }}>清空筛选</Button>} />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4 pb-6">
          {visiblePoints.map((point) => (
            <CandidateCard
              key={point.point_id}
              point={point}
              decision={decisions[point.point_id] ?? 'pending'}
              reviewOpen={reviewId === point.point_id}
              onToggleReview={() => setReviewId((current) => current === point.point_id ? null : point.point_id)}
              onDecision={(decision) => {
                const current = decisions[point.point_id] ?? 'pending';
                if (decision === 'pending') {
                  if (current !== 'pending') setDecision(point.point_id, current);
                } else {
                  setDecision(point.point_id, decision);
                }
              }}
              onSave={(edit) => savePoint(point, edit)}
              onDelete={() => deletePoint(point)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
