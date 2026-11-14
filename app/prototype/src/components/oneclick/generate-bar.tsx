import { useEffect, useState, type JSX } from 'react';
import { Check, TriangleAlert } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { composeSelectionToSpec, stageFromProgress } from '../../utils/oneclick-compose';
import { preRunConfigPatch } from '../../utils/oneclick-estimate';
import { ENUM_LABEL, pipelineStepPlain, plainJargon, splitErrorCode } from '../settings/plain-copy';
import { useProjectConfig } from '../settings/project-config';
import { PipelineProgress } from '../ui/pipeline-progress';
import { PathText } from '../ui/path-text';

const STAGE_LABEL: Record<string, string> = {
  probe: '探测',
  ocr: 'OCR 识别',
  ai: 'AI 标记',
  plan: '组合',
  draft: '建稿',
};

const failureStageLabel = (raw: string): string =>
  raw === 'env' ? '运行环境检查' : pipelineStepPlain(raw);

/** 生成条(§5.5):合成并导出草稿 → 五阶段进度 → 结果态/失败态,取消可用 */
export function GenerateBar(): JSX.Element {
  const estimate = useOneclickStore((s) => s.estimate);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const demoId = useOneclickStore((s) => s.demoId);
  const projectName = useOneclickStore((s) => s.projectName);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const selection = useOneclickStore((s) => s.selection);
  const exportName = useOneclickStore((s) => s.exportName);
  const nameDedupe = useOneclickStore((s) => s.nameDedupe);
  const usedDraftNames = useOneclickStore((s) => s.usedDraftNames);
  const paramOverrides = useOneclickStore((s) => s.paramOverrides);
  const runPhase = useOneclickStore((s) => s.runPhase);
  const runStage = useOneclickStore((s) => s.runStage);
  const runPercent = useOneclickStore((s) => s.runPercent);
  const runCurrent = useOneclickStore((s) => s.runCurrent);
  const runTotal = useOneclickStore((s) => s.runTotal);
  const runResult = useOneclickStore((s) => s.runResult);
  const setRunPhase = useOneclickStore((s) => s.setRunPhase);
  const setRunProgress = useOneclickStore((s) => s.setRunProgress);
  const setRunResult = useOneclickStore((s) => s.setRunResult);
  const api = useProjectConfig();
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const config = api.data?.config ?? {};
  const quantityModeRaw =
    'quantityMode' in paramOverrides ? paramOverrides.quantityMode : config.quantityMode;
  const quantityMode = ENUM_LABEL.quantityMode ? String(quantityModeRaw ?? '') : '';
  const quantityModeLabel = ENUM_LABEL.quantityMode?.[quantityMode] ?? quantityMode;

  const busy = runPhase === 'running';
  const disabled =
    busy || analyzing || demoId !== '' || !desktop || !estimate || selection.length === 0;

  const cancelRun = () => {
    if (!desktop || !busy) return;
    void desktop.pipelineCancel();
  };

  const startRun = async () => {
    if (!desktop || disabled) return;
    setRunResult(null);
    setRunPhase('running');
    setRunProgress(null, 0, 0, 0);
    // 评审 round1:未保存参数先落盘再跑(custom 模式勾选数覆盖同名键);
    // 失败中止生成,不静默带旧参数跑
    const patch = preRunConfigPatch(paramOverrides, quantityMode, selection.length);
    if (patch) {
      const ok = await api.commit(patch, '生成前未保存参数');
      if (!ok) {
        setRunPhase('idle');
        setToast('参数没保存成功,请重试后再生成');
        return;
      }
      useOneclickStore.getState().setParamOverrides({});
    }
    const unsubscribe = desktop.onProgress((event) => {
      if (event.task !== 'pipeline') return;
      setRunProgress(
        stageFromProgress(event),
        event.percent,
        event.current ?? 0,
        event.total ?? 0,
      );
    });
    try {
      const result = await desktop.pipelineRun(
        composeSelectionToSpec({
          materialDir,
          projectName,
          exportName,
          nameDedupe,
          usedDraftNames,
          selection,
        }),
      );
      setRunResult(result);
      if (result.ok) setRunPhase('done');
      else if (result.canceled) setRunPhase('idle');
      else setRunPhase('error');
    } catch (error) {
      setRunResult({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
      setRunPhase('error');
    } finally {
      unsubscribe();
    }
  };

  const warnings = runResult?.warnings?.filter((line) => line.trim() !== '') ?? [];
  const failedStepRaw =
    runResult && !runResult.ok
      ? runResult.failedStep ?? runResult.stage ?? ''
      : '';
  const errorPlain = runResult?.error ? splitErrorCode(runResult.error) : null;

  return (
    <div data-testid="generate-bar" className="flex flex-col gap-tight u-glass rounded-xl p-base">
      {busy ? (
        <>
          <PipelineProgress
            task={runStage ? STAGE_LABEL[runStage] ?? runStage : '准备中'}
            percent={runPercent}
            current={runCurrent}
            total={runTotal}
            phase="running"
          />
          <button
            type="button"
            data-testid="generate-cancel"
            onClick={cancelRun}
            className="rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary u-t-hover hover:border-status-error hover:text-status-error"
          >
            取消生成
          </button>
        </>
      ) : (
        <button
          type="button"
          data-testid="generate-start"
          onClick={() => void startRun()}
          disabled={disabled}
          className="ui-btn ui-btn--primary ui-btn--md w-full u-press u-focus"
        >
          合成并导出草稿
        </button>
      )}

      {!busy && !runResult ? (
        <p className="text-micro text-text-muted">
          {demoId
            ? '演示数据不参与真实生成。'
            : !desktop
              ? '预览环境未接入桌面壳,无法生成。'
              : analyzing
                ? 'AI 识别进行中,识别完成后可生成。'
                : selection.length === 0
                  ? '先在左侧网格勾选要合成的成片。'
                  : !estimate
                    ? '等待实时预估给出组合清单。'
                    : `数量模式:${quantityModeLabel} · 将按勾选的 ${selection.length} 条组合生成剪映草稿。`}
        </p>
      ) : null}

      {runResult && !busy ? (
        runResult.ok ? (
          <div
            data-testid="generate-result"
            className="flex flex-col gap-micro rounded-md border border-status-success/30 bg-status-success/10 p-tight"
          >
            <p className="flex items-center gap-micro text-caption font-medium text-status-success">
              <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              已生成{runResult.timelines ? ` ${runResult.timelines}` : ''}条剪映草稿
            </p>
            {runResult.draftPath ? (
              <div className="flex items-center justify-between gap-micro">
                <PathText path={runResult.draftPath} />
                <button
                  type="button"
                  data-testid="generate-open-draft"
                  onClick={() => {
                    if (desktop && runResult.draftPath) void desktop.openPath(runResult.draftPath);
                  }}
                  className="shrink-0 rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-caption font-medium text-text-primary u-t-hover hover:border-border-strong hover:text-text-primary"
                >
                  打开目录
                </button>
              </div>
            ) : null}
            {(runResult.mp4Files?.length ?? 0) > 0 ? (
              <p className="flex items-center gap-micro text-caption text-text-primary">
                <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                MP4 直出:{runResult.mp4Files!.length} 个 MP4 已落盘
              </p>
            ) : null}
            {warnings.length > 0 ? (
              <div className="flex flex-col gap-micro">
                {warnings.map((warning, index) => (
                  <p key={`ok-${index}`} className="flex items-start gap-micro text-micro text-status-warning">
                    <TriangleAlert aria-hidden="true" className="mt-[1px] h-3.5 w-3.5 shrink-0" />
                    <span>{warning}</span>
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ) : runResult.canceled ? (
          <p data-testid="generate-canceled" className="text-caption text-text-muted">
            已取消生成,可重新勾选后再试。
          </p>
        ) : (
          <div
            data-testid="generate-error"
            className="flex flex-col gap-micro rounded-md border border-status-error/25 bg-status-error/10 p-tight"
          >
            <p className="text-caption font-medium text-status-error">
              生成失败{failedStepRaw ? `于「${failureStageLabel(failedStepRaw)}」阶段` : ''}
            </p>
            {errorPlain ? (
              <p className="text-micro text-text-secondary">
                {plainJargon(errorPlain.text)}
                {errorPlain.code ? (
                  <span className="ml-1 font-mono text-text-muted">{errorPlain.code}</span>
                ) : null}
              </p>
            ) : null}
            {warnings.length > 0 ? (
              <div className="flex flex-col gap-micro">
                {warnings.map((warning, index) => (
                  <p key={`err-${index}`} className="flex items-start gap-micro text-micro text-status-warning">
                    <TriangleAlert aria-hidden="true" className="mt-[1px] h-3.5 w-3.5 shrink-0" />
                    <span>{warning}</span>
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        )
      ) : null}

      {toast ? (
        <div className="fixed bottom-loose left-1/2 z-50 -translate-x-1/2 rounded-md border border-border-subtle bg-surface-elevated px-snug py-tight text-caption text-text-primary shadow-[var(--shadow-overlay)] u-toast-in">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
