import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComboEstimateResult, ProjectConfigResponse } from '../desktop/bridge';
import { useSelectionStore } from '../stores/selection.store';
import { resolveAcceptedIds } from '../utils/selection-compose';
import { createEstimateGate, debouncedEstimate, filterOverrides, runEstimate } from '../utils/selection-estimate';

const desktopBridge = () =>
  (globalThis as { desktop?: { comboEstimate(overrides: Record<string, unknown>, pointIds?: string[]): Promise<ComboEstimateResult> } })
    .desktop;

/** 组合预估:已采纳点为 pointIds(显式空集不回退全部点),150ms 防抖,慢回包丢弃 */
export function useComposeEstimate() {
  const projectId = useSelectionStore((state) => state.projectId);
  const points = useSelectionStore((state) => state.points);
  const decisions = useSelectionStore((state) => state.decisions);
  const paramOverrides = useSelectionStore((state) => state.paramOverrides);
  const applyEstimate = useSelectionStore((state) => state.applyEstimate);
  const [estimating, setEstimating] = useState(false);

  const gateRef = useRef(createEstimateGate());
  const acceptedIds = useMemo(() => resolveAcceptedIds(points, decisions), [points, decisions]);
  const overrides = useMemo(() => Object.keys(paramOverrides).length > 0 ? paramOverrides : {}, [paramOverrides]);
  const signature = useMemo(() => JSON.stringify([projectId, acceptedIds, overrides]), [projectId, acceptedIds, overrides]);

  const run = useCallback(async () => {
    const seq = gateRef.current.begin();
    setEstimating(true);
    const result = await runEstimate(desktopBridge(), filterOverrides(overrides), acceptedIds);
    if (!gateRef.current.isLatest(seq)) return;
    applyEstimate(result);
    setEstimating(false);
  }, [acceptedIds, overrides, applyEstimate]);

  const debounced = useMemo(() => debouncedEstimate(run, 150), [run]);

  useEffect(() => {
    if (!projectId) return;
    debounced.run();
    return () => debounced.cancel();
  }, [projectId, signature]);

  return { estimating, reestimate: run };
}

/** 工程真实参数:读失败/未取到都如实上报,不回退假默认 */
export function useProjectConfig() {
  const projectId = useSelectionStore((state) => state.projectId);
  const [config, setConfig] = useState<ProjectConfigResponse | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const api = (globalThis as { desktop?: { getProjectConfig(): Promise<ProjectConfigResponse | null> } }).desktop;
    if (!api) {
      setConfigError('桌面桥未就绪,无法读取工程参数。');
      return;
    }
    setConfigError(null);
    try {
      const next = await api.getProjectConfig();
      if (!next) {
        setConfigError('当前工程没有返回参数配置。');
        return;
      }
      setConfig(next);
    } catch (error) {
      setConfigError(error instanceof Error ? error.message : '读取工程参数失败。');
    }
  }, []);

  useEffect(() => {
    setConfig(null);
    if (!projectId) return;
    void load();
  }, [projectId, load]);

  /** 保存参数:成功才清 overrides 并重算;失败保留改动和真实错误 */
  const save = useCallback(
    async (patch: Record<string, unknown>): Promise<boolean> => {
      const api = (globalThis as { desktop?: { setProjectConfig(patch: Record<string, unknown>): Promise<unknown> } }).desktop;
      if (!api) return false;
      try {
        await api.setProjectConfig(patch);
        return true;
      } catch {
        return false;
      }
    },
    [],
  );

  return { config, configError, reload: load, save };
}