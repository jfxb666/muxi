/**
 * AI 识别闭环(②识别页/素材页/配置弹窗共用,单一实现):
 * 缺台词表时先跑素材分析(探测→OCR→合并 subs_abs.tsv),再跑 AI 识别;
 * 批次进度写 analyzeProgress(经 oneclick.page 的 onProgress 订阅回传),
 * 任务中心记 analysis 行;完成刷新分集网格。取消走 analysisCancel + aiAnalyzeCancel 双发。
 */
import { desktop } from '../desktop/bridge';
import type { AiAnalyzeBatches } from './oneclick-material';
import { useOneclickStore } from '../stores/oneclick.store';
import { useTaskStore } from '../stores/task.store';
import { pushToast } from '../components/ui/toast';

export const canStartAnalyze = (state: {
  analyzing: boolean;
  materialDir: string;
  demoId: string;
}): boolean => !state.analyzing && state.materialDir !== '' && state.demoId === '';

export async function runAnalyzeFlow(): Promise<void> {
  const s = useOneclickStore.getState();
  if (!desktop?.aiAnalyze) {
    pushToast('桌面端不可用,无法开始识别', 'error');
    return;
  }
  if (!canStartAnalyze(s)) return;
  s.setAnalyzing(true);
  s.setAnalyzeProgress({ current: 0, total: 0, percent: 0 });
  try {
    // 与原 material-grid 同一闭环:缺台词表时先跑素材分析,再跑 AI 识别
    const reasonText = s.tags?.reason || s.analyzeResult?.reason || '';
    if (desktop.analysisRun && reasonText.includes('台词表')) {
      const taskId = useTaskStore.getState().start('analysis', s.projectName || '素材分析');
      const analysis = await desktop.analysisRun();
      if (!analysis.ok) {
        const cancelled = /取消|cancel/i.test(analysis.reason || '');
        useTaskStore.getState().finish('analysis', cancelled ? 'cancelled' : 'failed', analysis.reason);
        if (!cancelled) pushToast(analysis.reason || '素材分析失败', 'error');
        return;
      }
      useTaskStore.getState().finish('analysis', 'done');
      void taskId;
    }
    const result = (await desktop.aiAnalyze()) as AiAnalyzeBatches;
    useOneclickStore.getState().setAnalyzeResult(result);
    if (!result.ok) return;
    // 完成后刷新网格,新增点数与「已识别」状态即时可见
    const refreshed = await desktop.materialTags();
    useOneclickStore.getState().setTags(refreshed);
  } catch (error) {
    pushToast(`识别失败:${String((error as Error)?.message || error)}`, 'error');
  } finally {
    useOneclickStore.getState().setAnalyzing(false);
    useOneclickStore.getState().setAnalyzeProgress(null);
  }
}

export const cancelAnalyzeFlow = () => {
  void desktop?.analysisCancel?.();
  void desktop?.aiAnalyzeCancel?.();
};
