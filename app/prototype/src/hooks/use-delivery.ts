import { useCallback, useEffect, useMemo, useState } from 'react';
import { desktop } from '../desktop/bridge';
import { useSelectionStore } from '../stores/selection.store';
import {
  buildManifest,
  deliveryRows,
  parseManifests,
  planDeliveryRun,
  summarizeDelivery,
  withManifest,
  type DeliveryMode,
  type DeliveryOutcome,
  type DeliveryReport,
} from '../utils/selection-delivery';
import { flushPersistedState } from '../core/desktop-state';
import { composeSelectionToSpec } from '../utils/oneclick-compose';
import { filterOverrides } from '../utils/oneclick-estimate';

/** 交付 manifest 的持久化键:按 projectId 存最近一次成功交付 */
export const DELIVERY_MANIFEST_KEY = 'selection.v3.1.delivery';

type DesktopLike = NonNullable<typeof desktop>;

/**
 * 交付体检:只读主进程实算结果。失败/未运行原样交给 UI,不补造通过。
 */
export function useDeliveryPreflight() {
  const [report, setReport] = useState<DeliveryReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const api = desktop as DesktopLike | undefined;
      if (!api?.pipelinePreflight) {
        setError('当前环境没有交付体检接口');
        setReport(null);
        return;
      }
      const result = await api.pipelinePreflight();
      setReport({ runState: result.runState, items: result.items });
    } catch (cause) {
      setError(`体检失败:${cause instanceof Error ? cause.message : String(cause)}`);
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, []);

  return { report, loading, error, run };
}

/**
 * 交付:运行产线 → 汇总真实结果 → 成功才写 manifest。
 * 失败/部分成功绝不写 manifest(复盘不能看到没出包的东西)。
 */
export function useDeliveryExport(onManifest: (projectId: string) => void) {
  const projectId = useSelectionStore((state) => state.projectId);
  const title = useSelectionStore((state) => state.title);
  const materialDir = useSelectionStore((state) => state.materialDir);
  const estimate = useSelectionStore((state) => state.estimate);
  const selection = useSelectionStore((state) => state.selection);
  const order = useSelectionStore((state) => state.order);
  const paramOverrides = useSelectionStore((state) => state.paramOverrides);

  const [exporting, setExporting] = useState(false);
  const [outcome, setOutcome] = useState<DeliveryOutcome | null>(null);

  const rows = useMemo(
    () => deliveryRows({ combos: estimate?.combos ?? [], selection, order }),
    [estimate, selection, order],
  );

  const run = useCallback(
    async (mode: DeliveryMode, report: DeliveryReport | null) => {
      const plan = planDeliveryRun({ combos: estimate?.combos ?? [], selection, order }, report, mode);
      if (!plan.ok) {
        setOutcome({
          ok: false,
          error: plan.reasons.join(';'),
          artifacts: [],
          counts: { drafts: 0, mp4: 0 },
          warnings: [],
          complete: false,
          draftName: title,
        });
        return;
      }
      const api = desktop as DesktopLike | undefined;
      if (!api?.pipelineRun) {
        setOutcome({
          ok: false,
          error: '当前环境没有产线接口',
          artifacts: [],
          counts: { drafts: 0, mp4: 0 },
          warnings: [],
          complete: false,
          draftName: title,
        });
        return;
      }
      setExporting(true);
      setOutcome(null);
      try {
        // 出口与勾选条数先进工程配置:产线按已保存配置出片,勾选条数不能只停在前端
        const config = await api.getProjectConfig().catch(() => null);
        const configValues = config?.config ?? {};
        const patch: Record<string, unknown> = {
          renderMp4: plan.specPatch.renderMp4,
          quantityMode: 'custom',
          customQuantity: plan.rows.length,
          timelineCount: plan.rows.length,
          ...filterOverrides(paramOverrides),
        };
        if (plan.specPatch.syncMp4Dir && typeof configValues.mp4OutDir === 'string') {
          patch.mp4OutDir = configValues.mp4OutDir;
        }
        await api.setProjectConfig(patch);

        const spec = composeSelectionToSpec({
          materialDir: materialDir ?? '',
          projectName: title,
          exportName: '',
          nameDedupe: true,
          usedDraftNames: [],
          selection: plan.rows.map((row) => row.no),
          combos: plan.rows,
          order: plan.rows.map((row) => row.no),
        });
        // 出口与条数随 spec 再明确一次(产线优先读 spec)
        const result = await api.pipelineRun({
          ...spec,
          timelineCount: plan.rows.length,
          customQuantity: plan.rows.length,
          renderMp4: plan.specPatch.renderMp4,
        });
        const summary = summarizeDelivery(result, { mode, draftName: spec.draftName });
        setOutcome(summary);
        if (summary.ok && summary.complete && projectId) {
          const exportedAt = new Date().toISOString();
          const manifest = buildManifest({
            projectId,
            outcome: summary,
            rows: plan.rows,
            exportedAt,
            mode,
          });
          if (manifest) {
            const stored = parseManifests(await api.loadState(DELIVERY_MANIFEST_KEY).catch(() => null));
            await api.saveState(DELIVERY_MANIFEST_KEY, withManifest(stored, manifest));
            await flushPersistedState().catch(() => false);
            onManifest(projectId);
          }
        }
      } catch (cause) {
        setOutcome({
          ok: false,
          error: cause instanceof Error ? cause.message : String(cause),
          artifacts: [],
          counts: { drafts: 0, mp4: 0 },
          warnings: [],
          complete: false,
          draftName: title,
        });
      } finally {
        setExporting(false);
      }
    },
    [estimate, selection, order, paramOverrides, materialDir, title, projectId, onManifest],
  );

  return { exporting, outcome, rows, run };
}

/** 读本工程上次成功交付的草稿名(没有就 null,不猜) */
export function usePreviousDelivery(projectId: string | null, reloadKey: number) {
  const [draftName, setDraftName] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!projectId) {
      setDraftName(null);
      return () => {
        alive = false;
      };
    }
    void (async () => {
      const stored = parseManifests(await desktop?.loadState?.(DELIVERY_MANIFEST_KEY).catch(() => null));
      if (!alive) return;
      setDraftName(stored[projectId]?.draftName ?? null);
    })().catch(() => {
      if (alive) setDraftName(null);
    });
    return () => {
      alive = false;
    };
  }, [projectId, reloadKey]);
  return draftName;
}