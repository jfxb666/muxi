/**
 * AI 识别闭环(②识别页/素材页/任务中心共用,单一实现):
 * 缺台词表时先跑素材分析(探测→OCR→合并 subs_abs.tsv),再跑 AI 识别;
 * 批次进度写 analyzeProgress(desktop:progress 由②识别页订阅回传),
 * 任务中心记 analysis 行;完成刷新分集网格。取消走 analysisCancel + aiAnalyzeCancel 双发。
 * 自动承接(§4):识别从②发起时置 advanceOnDone,结算时按当刻 stage 决定
 * 跳③(本页发起且停留)或只 Toast(后台完成);取消/失败不承接,不用过期 analyzeResult 判定。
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

/** 本轮识别是否从②发起(模块级:组件重挂载不丢);runAnalyzeFlow 结算后消费复位 */
let advanceOnDone = false;

/** 识别结算:成功才承接——停留②则跳③,已离开只 Toast 不跳页(§4 自动承接规则) */
function settleAnalyzeAdvance(settledOk: boolean): void {
  const started = advanceOnDone;
  advanceOnDone = false;
  if (!started || !settledOk) return;
  const s = useOneclickStore.getState();
  if (s.stage === 2) {
    s.setStage(3);
    pushToast('识别完成,已进入高光预览', 'success');
  } else {
    pushToast('识别完成,高光预览已就绪', 'success');
  }
}

export async function runAnalyzeFlow(): Promise<void> {
  const s = useOneclickStore.getState();
  if (!desktop?.aiAnalyze) {
    pushToast('桌面端不可用,无法开始识别', 'error');
    return;
  }
  if (!canStartAnalyze(s)) return;
  advanceOnDone = s.stage === 2;
  let settledOk = false;
  s.setAnalyzing(true);
  s.setAnalyzeProgress({ current: 0, total: 0, percent: 0 });
  try {
    // 与原 material-grid 同一闭环:缺台词表时先跑素材分析,再跑 AI 识别
    const reasonText = s.tags?.reason || s.analyzeResult?.reason || '';
    if (desktop.analysisRun && reasonText.includes('台词表')) {
      useTaskStore.getState().start('analysis', s.projectName || '素材分析');
      const analysis = await desktop.analysisRun();
      if (!analysis.ok) {
        const cancelled = /取消|cancel/i.test(analysis.reason || '');
        useTaskStore.getState().finish('analysis', cancelled ? 'cancelled' : 'failed', analysis.reason);
        if (!cancelled) pushToast(analysis.reason || '素材分析失败', 'error');
        return;
      }
      useTaskStore.getState().finish('analysis', 'done');
    }
    const result = (await desktop.aiAnalyze()) as AiAnalyzeBatches;
    useOneclickStore.getState().setAnalyzeResult(result);
    settledOk = result.ok;
    if (!result.ok) return;
    // 完成后刷新网格,新增点数与「已识别」状态即时可见
    const refreshed = await desktop.materialTags();
    useOneclickStore.getState().setTags(refreshed);
  } catch (error) {
    pushToast(`识别失败:${String((error as Error)?.message || error)}`, 'error');
  } finally {
    useOneclickStore.getState().setAnalyzing(false);
    useOneclickStore.getState().setAnalyzeProgress(null);
    settleAnalyzeAdvance(settledOk);
  }
}

export const cancelAnalyzeFlow = () => {
  void desktop?.analysisCancel?.();
  void desktop?.aiAnalyzeCancel?.();
};
