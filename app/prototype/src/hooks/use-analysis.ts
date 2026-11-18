import { useCallback, useEffect, useRef, useState } from 'react';
import {
  desktop,
  type LlmProvidersResult,
  type LlmUsageSummaryResult,
  type TaskProgressEvent,
} from '../desktop/bridge';
import { useSelectionStore } from '../stores/selection.store';
import { runProjectAnalysis } from '../utils/selection-analysis';

export type AnalysisStatus = 'idle' | 'running' | 'success' | 'error';

export function useAnalysis() {
  const projectId = useSelectionStore((state) => state.projectId);
  const analyzing = useSelectionStore((state) => state.analyzing);
  const [status, setStatus] = useState<AnalysisStatus>('idle');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<Pick<TaskProgressEvent, 'percent' | 'current' | 'total'> | null>(null);
  const [providers, setProviders] = useState<LlmProvidersResult | null>(null);
  const [usage, setUsage] = useState<LlmUsageSummaryResult | null>(null);
  const runningRef = useRef(false);
  const phaseRef = useRef<'analysis' | 'ai-analyze'>('ai-analyze');

  const refreshMetadata = useCallback(async () => {
    if (!desktop || !projectId) return;
    const [providerResult, usageResult] = await Promise.allSettled([
      desktop.llmProvidersGet(),
      desktop.llmUsageSummary?.(),
    ]);
    if (providerResult.status === 'fulfilled') setProviders(providerResult.value);
    if (usageResult.status === 'fulfilled' && usageResult.value) setUsage(usageResult.value);
  }, [projectId]);

  const start = useCallback(async () => {
    if (!desktop || !projectId || runningRef.current) return;
    runningRef.current = true;
    phaseRef.current = 'ai-analyze';
    setStatus('running');
    setError('');
    setProgress({ percent: 0, current: 0, total: 0 });
    useSelectionStore.getState().updateProject({ analyzing: true });
    try {
      const result = await runProjectAnalysis(desktop);
      const latestPoints = await desktop.getAiPoints().catch(() => result.points);
      if (useSelectionStore.getState().projectId !== projectId) return;
      useSelectionStore.getState().setPoints(latestPoints);
      const latestTags = await desktop.materialTags().catch(() => null);
      if (latestTags) useSelectionStore.getState().updateProject({ tags: latestTags });
      setStatus(result.ok ? 'success' : 'error');
      setError(result.ok ? '' : result.reason || '扫描失败');
    } catch (cause) {
      if (useSelectionStore.getState().projectId === projectId) {
        setStatus('error');
        setError(cause instanceof Error ? cause.message : String(cause));
        const partial = await desktop.getAiPoints().catch(() => null);
        if (partial) useSelectionStore.getState().setPoints(partial);
      }
    } finally {
      runningRef.current = false;
      if (useSelectionStore.getState().projectId === projectId) {
        useSelectionStore.getState().updateProject({ analyzing: false });
      }
      setProgress(null);
      await refreshMetadata();
    }
  }, [projectId, refreshMetadata]);

  useEffect(() => {
    runningRef.current = false;
    setStatus('idle');
    setError('');
    setProgress(null);
    void refreshMetadata();
    if (!desktop || !projectId) return;
    void desktop.getProjectConfig().then((response) => {
      if (useSelectionStore.getState().projectId !== projectId) return;
      if (useSelectionStore.getState().analysisMode !== null) return;
      if (typeof response.config.llmEnabled === 'boolean') {
        useSelectionStore.getState().updateProject({ analysisMode: response.config.llmEnabled ? 'deep' : 'quick' });
      }
    }).catch(() => undefined);
    void desktop.getAiPoints().then((points) => {
      if (useSelectionStore.getState().projectId === projectId) useSelectionStore.getState().setPoints(points);
    }).catch(() => undefined);
  }, [projectId, refreshMetadata]);

  useEffect(() => desktop?.onProgress((event) => {
    if (!runningRef.current || (event.task !== 'analysis' && event.task !== 'ai-analyze')) return;
    phaseRef.current = event.task;
    setProgress({ percent: event.percent, current: event.current, total: event.total });
    void desktop?.getAiPoints().then((points) => {
      if (runningRef.current) useSelectionStore.getState().setPoints(points);
    }).catch(() => undefined);
  }), []);

  useEffect(() => {
    if (analyzing && !runningRef.current) void start();
  }, [analyzing, start]);

  const cancel = useCallback(async () => {
    if (!desktop) return;
    if (phaseRef.current === 'analysis') await desktop.analysisCancel();
    else await desktop.aiAnalyzeCancel?.();
  }, []);

  return { status, error, progress, providers, usage, start, cancel };
}
