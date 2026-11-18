/**
 * 复盘数据装配(v3.1 Task 10):只读真实来源,不自己编指标。
 * 投放数据 = perfList(),AI 成本 = llmUsageSummary(),
 * 交付记录 = selection.v3.1.delivery 里本工程最近一次成功的 manifest。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { desktop, type AiPoint } from '../desktop/bridge';
import { DELIVERY_MANIFEST_KEY } from './use-delivery';
import { buildReview, hookRanking, type HookRankingItem, type ReviewResult } from '../utils/selection-review';
import { parseManifests, type DeliveryManifest } from '../utils/selection-delivery';

export interface ReviewState {
  loading: boolean;
  error: string | null;
  review: ReviewResult | null;
  ranking: HookRankingItem[];
  manifest: DeliveryManifest | null;
  reload: () => void;
}

/** 交付记录按导出时间倒序:复盘只认最近一次成功交付 */
export function latestManifestFor(store: Record<string, DeliveryManifest>, projectId: string | null): DeliveryManifest | null {
  if (!projectId) return null;
  const own = Object.values(store).filter((manifest) => manifest.projectId === projectId);
  if (own.length === 0) return null;
  return own.reduce((latest, item) =>
    Date.parse(item.exportedAt) >= Date.parse(latest.exportedAt) ? item : latest,
  );
}

export function useReview(projectId: string | null, points: AiPoint[]): ReviewState {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<ReviewResult | null>(null);
  const [manifest, setManifest] = useState<DeliveryManifest | null>(null);
  const [tick, setTick] = useState(0);

  const reload = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    void (async () => {
      // 工程还没确定(独立页正在回填):先不动,等 projectId 到了再读真实报表
      if (!projectId) {
        if (alive) {
          setReview(null);
          setManifest(null);
          setLoading(true);
        }
        return;
      }
      if (!desktop) {
        if (alive) {
          setReview(null);
          setLoading(false);
          setError('浏览器预览环境读不到本机投放与成本数据;请在应用内打开复盘页。');
        }
        return;
      }
      try {
        const [perf, usage, rawManifests] = await Promise.all([
          desktop.perfList ? desktop.perfList() : Promise.resolve(null),
          desktop.llmUsageSummary ? desktop.llmUsageSummary() : Promise.resolve(null),
          desktop.loadState ? desktop.loadState(DELIVERY_MANIFEST_KEY) : Promise.resolve(null),
        ]);
        if (!alive) return;
        const parsedAll = parseManifests(rawManifests);
        const latest = latestManifestFor(parsedAll, projectId);
        const built = buildReview({
          manifest: latest,
          perf: perf
            ? {
                ok: perf.ok,
                reason: perf.reason,
                rows: Array.isArray(perf.rows) ? perf.rows : [],
                platform: perf.platform,
                importedAt: perf.importedAt,
              }
            : { ok: false, reason: '这台机器没有投放数据接口' },
          usage: usage
            ? {
                ok: usage.ok,
                hasData: usage.hasData,
                project: usage.project ? { cost: usage.project.cost ?? null } : undefined,
                total: usage.total ? { cost: usage.total.cost ?? null } : undefined,
              }
            : { ok: false, hasData: false },
        });
        // 交付记录与报表一起落状态:少了它,复盘页看不到"本次交付"也无法给出排行
        setManifest(latest);
        setReview(built);
      } catch (err) {
        if (alive) {
          setReview(null);
          setError(`读取复盘数据失败:${String((err as Error)?.message || err)}`);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [projectId, tick]);

  /** 排行只覆盖本次交付实际用到的候选点:manifest.pointIds 是真实交付产物;
   *  与 KPI 一样,投放数据不可精确关联时也不给排行(没有投放依据的排行就是假的)。 */
  const ranking = useMemo(() => {
    if (!review || !manifest || !review.determinate) return [];
    const covered = new Set(manifest.pointIds);
    const hookPoints = points
      .filter((point) => point.point_id && covered.has(point.point_id))
      .map((point) => ({
        pointId: point.point_id,
        hookType: point.type,
        score: typeof point.hook_score === 'number' && Number.isFinite(point.hook_score) ? point.hook_score : null,
      }));
    return hookRanking(review, hookPoints);
  }, [review, manifest, points]);

  return { loading, error, review, ranking, manifest, reload };
}