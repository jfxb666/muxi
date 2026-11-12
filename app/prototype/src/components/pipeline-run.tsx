import { useEffect, useRef, useState } from 'react';
import {
  desktop,
  type DesktopEnvCheckReport,
  type DesktopPipelineResult,
  type DesktopPipelineSpec,
} from '../desktop/bridge';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  Settings2,
  Square,
  Wrench,
} from 'lucide-react';
import { PipelineProgress } from './ui/pipeline-progress';
import { StatusDot } from './ui/status-dot';
import { envCheckLabel, pipelineStepPlain, plainJargon, splitErrorCode } from './settings/plain-copy';
import { useSettingsStore } from '../stores/settings.store';
import { navigateTo } from '../core/navigation';

/** phase → 白话(产线用 start/run/done/error;probing 是探测类事件,兜进来以防串台) */
const PIPELINE_PHASE_LABEL: Record<string, string> = {
  start: '刚刚开始',
  run: '正在做',
  done: '这一步好了',
  error: '这一步出了问题',
  probing: '正在看素材',
};

/**
 * Python result.json 的扩展字段(snapshotPath / failedStep / minSeconds / maxSeconds /
 * maxOverlapPct)未进 DesktopPipelineResult 显式类型,靠索引签名落为 unknown;
 * 这里做运行时收窄而不是 as 断言,拿到什么类型显示什么,不造假值。
 */
const strField = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

const numField = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** 主进程给的 envReport 落在索引签名里,收窄成体检报告再用 */
const readEnvReport = (value: unknown): DesktopEnvCheckReport | null => {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as { checks?: unknown; summary?: unknown };
  if (!Array.isArray(candidate.checks) || !candidate.summary) return null;
  return value as DesktopEnvCheckReport;
};

/** 秒 → 「3 分 20 秒」;不足 5 秒就说「快好了」,不硬凑精度 */
const formatRemain = (seconds: number): string => {
  if (seconds < 5) return '快好了';
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return minutes > 0 ? `${minutes} 分 ${rest} 秒` : `${rest} 秒`;
};

type RunPhase = 'idle' | 'running' | 'done' | 'error';

interface ProgressState {
  percent: number;
  label: string;
  current: number;
  total: number;
}

const IDLE_PROGRESS: ProgressState = { percent: 0, label: '', current: 0, total: 0 };

/**
 * 导入页「生成切点 → 建稿」真跑区块:
 * 组 spec → desktop.pipelineRun 真跑产线,进度走 onProgress(task=pipeline)事件。
 * 浏览器预览(window.desktop 不存在)整卡降级为「未接」,不提供任何演示数据。
 */
export function PipelineRun({
  materialDir,
  onDone,
}: {
  materialDir: string;
  /** 产线成功落盘后通知父页刷新 spec_draft.json 画布(不造数据,由父页自行重取产物) */
  onDone?: (result: DesktopPipelineResult) => void;
}) {
  /* spec 表单:全部有默认;目录留空 → 主进程用配置兜底 */
  const [draftName, setDraftName] = useState('未命名剧集');
  const [endingDir, setEndingDir] = useState('');
  const [draftOutputDir, setDraftOutputDir] = useState('');
  const [timelineCount, setTimelineCount] = useState(20);

  /* 运行态与进度(进度只来自 task=pipeline 的产线事件) */
  const [phase, setPhase] = useState<RunPhase>('idle');
  const [progress, setProgress] = useState<ProgressState>(IDLE_PROGRESS);
  const [remainText, setRemainText] = useState('');
  const [result, setResult] = useState<DesktopPipelineResult | null>(null);
  /* 环境闸门:主进程说没就绪时把体检报告留下来做修复卡 */
  const [envGate, setEnvGate] = useState<DesktopEnvCheckReport | null>(null);
  const [envFixBusy, setEnvFixBusy] = useState('');
  const [envFixMessage, setEnvFixMessage] = useState('');
  /* openPath 打不开目录时的轻提示(不弹窗,组件内消化) */
  const [openError, setOpenError] = useState('');
  const startedAtRef = useRef(0);
  const lastProgressRef = useRef<ProgressState | null>(null);

  /* 订阅产线进度事件,组件卸载时退订(与导入页探测订阅同一写法) */
  useEffect(() => {
    if (!desktop?.onProgress) return undefined;
    return desktop.onProgress((event) => {
      if (event.task !== 'pipeline') return;
      const next: ProgressState = {
        percent: event.percent,
        label: pipelineStepPlain(event.pipelineTask),
        current: event.current ?? 0,
        total: event.total ?? 0,
      };
      // 产线进度事件很密：值没变就不 setState，避免整页反复重渲染
      const prev = lastProgressRef.current;
      if (!prev || prev.percent !== next.percent || prev.label !== next.label
          || prev.current !== next.current || prev.total !== next.total) {
        lastProgressRef.current = next;
        setProgress(next);
      }
      /* 剩余时间:有过 8% 才估,估出来的量级按 30 秒取整,不给假精度 */
      const elapsed = (Date.now() - startedAtRef.current) / 1000;
      let nextRemain = '';
      if (event.percent >= 8 && event.percent < 100 && elapsed > 2) {
        const remain = (elapsed / event.percent) * (100 - event.percent);
        nextRemain = formatRemain(Math.round(remain / 30) * 30 || Math.round(remain));
      } else if (event.percent >= 8) {
        return; // 刚起步或已收尾，沿用上次的估算
      }
      setRemainText((current) => (current === nextRemain ? current : nextRemain));
    });
  }, []);

  const pickDir = async (title: string, apply: (path: string) => void) => {
    if (!desktop?.pickDirectory) return;
    const picked = await desktop.pickDirectory({ title });
    if (!picked.canceled && picked.path) apply(picked.path);
  };

  const startRun = async (allowUnready = false) => {
    if (!desktop?.pipelineRun || !materialDir || phase === 'running') return;
    const spec: DesktopPipelineSpec = {
      jobId: `m1-${Date.now()}`,
      draftName: (draftName.trim() || '未命名剧集').slice(0, 40),
      materialDir,
      endingDir: endingDir.trim() || undefined,
      draftOutputDir: draftOutputDir.trim() || undefined,
      timelineCount: Math.max(1, Math.floor(timelineCount) || 20),
      ...(allowUnready ? { allowUnready: true } : {}),
    };
    setPhase('running');
    setResult(null);
    setEnvGate(null);
    setEnvFixMessage('');
    setOpenError('');
    setRemainText('');
    startedAtRef.current = Date.now();
    lastProgressRef.current = null;
    setProgress({ percent: 0, label: '准备开始', current: 0, total: 0 });
    try {
      const runResult = await desktop.pipelineRun(spec);
      setResult(runResult);
      if (runResult.ok) {
        setPhase('done');
        onDone?.(runResult);
      } else {
        const gateReport = readEnvReport((runResult as Record<string, unknown>).envReport);
        const isEnvGate = runResult.stage === 'env' && (runResult as Record<string, unknown>).gate === 'env';
        if (isEnvGate && gateReport) {
          setEnvGate(gateReport);
          setEnvFixMessage('');
        }
        setPhase('error');
      }
    } catch (err) {
      // pipeline-service 承诺不 reject,这里是保险丝(旧版主进程等异常路径)
      setResult({ ok: false, error: err instanceof Error ? err.message : String(err) });
      setPhase('error');
    }
  };

  const cancelRun = async () => {
    if (!desktop?.pipelineCancel) return;
    try {
      await desktop.pipelineCancel();
    } catch {
      /* 取消失败不弹错,等产线结果自己回来 */
    }
  };

  const fixEnv = async (checkId: string) => {
    if (!desktop?.envFix) return;
    setEnvFixBusy(checkId);
    try {
      const fixed = await desktop.envFix({ checkId });
      const next = readEnvReport(fixed.envReport);
      if (next) setEnvGate(next);
      setEnvFixMessage(plainJargon(fixed.message || (fixed.ok ? '已经处理好了。' : '这一步没成功，可以照着提示手动补一下。')));
    } catch (err) {
      setEnvFixMessage('修复没成功：' + plainJargon(String((err as Error)?.message ?? err)));
    } finally {
      setEnvFixBusy('');
    }
  };

  const goFixEnv = () => {
    useSettingsStore.getState().setLayer('daily');
    navigateTo('settings');
  };

  const openTarget = async (target?: string) => {
    if (!target) return;
    if (!desktop?.openPath) {
      setOpenError('浏览器预览打不开本地文件夹，请在桌面应用内操作。');
      return;
    }
    try {
      const opened = await desktop.openPath(target);
      if (opened && typeof opened === 'object' && opened.error) {
        setOpenError(plainJargon(opened.error));
      }
    } catch {
      setOpenError('没打开这个文件夹，可以手动到资源管理器里找。');
    }
  };

  /* ---- 渲染期从结果对象收窄字段 ---- */
  const desktopReady = Boolean(desktop);
  const busy = phase === 'running';
  const canStart = desktopReady && Boolean(materialDir) && !busy;
  const fieldDisabled = !desktopReady || busy;

  const timelines = result ? numField(result.timelines) : undefined;
  const minSeconds = result ? numField(result.minSeconds) : undefined;
  const maxSeconds = result ? numField(result.maxSeconds) : undefined;
  const draftPath = result ? strField(result.draftPath) : undefined;
  const workDir = result ? strField(result.workDir) : undefined;
  const planTsv = result ? strField(result.planTsv) : undefined;
  const snapshotPath = result ? strField(result.snapshotPath) : undefined;
  const stderrTail = result ? strField(result.stderrTail) : undefined;
  const failedStepRaw = result ? (strField(result.failedStep) ?? strField(result.stage)) : undefined;
  const failedStepPlain = failedStepRaw
    ? failedStepRaw === 'env'
      ? '运行环境检查'
      : pipelineStepPlain(failedStepRaw)
    : undefined;
  const canceled = Boolean(result?.canceled);
  const errorText = result?.error ? splitErrorCode(plainJargon(result.error)) : null;
  const warnings =
    result && Array.isArray(result.warnings)
      ? result.warnings.filter((w): w is string => typeof w === 'string' && w.trim() !== '')
      : [];
  const blockedChecks = envGate ? envGate.checks.filter((check) => check.status !== 'pass') : [];

  return (
    <div className="ui-card p-base flex flex-col gap-tight shadow-sm">
      {/* 标题行 */}
      <div className="flex items-center gap-tight flex-wrap">
        <Play className="w-4 h-4 text-brand-primary shrink-0" />
        <h3 className="text-body font-semibold text-text-primary">生成切点 → 建稿</h3>
        <span className="text-micro text-text-muted">
          读素材 → 认出字幕 → 挑开头配后文 → 校验 → 在剪映里建草稿 → 存一份记录
        </span>
      </div>

      {/* 浏览器降级:没有主进程就没有产线 */}
      {!desktopReady && (
        <div className="bg-surface-elevated border border-border-subtle rounded-md px-snug py-micro text-caption text-text-muted">
          这个功能要在桌面应用里用；浏览器预览只能看界面。
        </div>
      )}

      {/* spec 表单:素材目录来自第 1 步,只读回显 */}
      <div className="flex flex-col gap-micro">
        <label className="text-caption text-text-secondary">素材目录（上一步已选）</label>
        <input
          type="text"
          readOnly
          value={materialDir}
          placeholder="先在上一步选择素材目录"
          className="ui-field font-mono"
        />
      </div>

      <div className="grid grid-cols-[1fr_110px] gap-snug">
        <div className="flex flex-col gap-micro">
          <label className="text-caption text-text-secondary">剧名（最多 40 个字）</label>
          <input
            type="text"
            value={draftName}
            maxLength={40}
            disabled={fieldDisabled}
            onChange={(e) => setDraftName(e.target.value)}
            className="ui-field"
          />
        </div>
        <div className="flex flex-col gap-micro">
          <label className="text-caption text-text-secondary">条数</label>
          <input
            type="number"
            min={1}
            value={timelineCount}
            disabled={fieldDisabled}
            onChange={(e) => setTimelineCount(Number(e.target.value) || 0)}
            className="ui-field"
          />
        </div>
      </div>

      <div className="flex flex-col gap-micro">
        <label className="text-caption text-text-secondary">片尾目录（留空就用设置里的）</label>
        <div className="flex gap-tight">
          <input
            type="text"
            value={endingDir}
            disabled={fieldDisabled}
            onChange={(e) => setEndingDir(e.target.value)}
            className="ui-field font-mono flex-1 min-w-0"
          />
          <button
            type="button"
            disabled={fieldDisabled}
            onClick={() => void pickDir('选择片尾目录', setEndingDir)}
            className="ui-btn ui-btn--secondary shrink-0"
          >
            选择…
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-micro">
        <label className="text-caption text-text-secondary">草稿输出目录（留空就用设置里的）</label>
        <div className="flex gap-tight">
          <input
            type="text"
            value={draftOutputDir}
            disabled={fieldDisabled}
            onChange={(e) => setDraftOutputDir(e.target.value)}
            className="ui-field font-mono flex-1 min-w-0"
          />
          <button
            type="button"
            disabled={fieldDisabled}
            onClick={() => void pickDir('选择草稿输出目录', setDraftOutputDir)}
            className="ui-btn ui-btn--secondary shrink-0"
          >
            选择…
          </button>
        </div>
      </div>

      {/* 开始行:没选素材目录就禁用,并给出指路提示 */}
      <div className="flex items-center gap-snug flex-wrap">
        <button
          type="button"
          onClick={() => void startRun()}
          disabled={!canStart}
          className="ui-btn ui-btn--primary flex items-center gap-micro"
        >
          <Play className="w-3.5 h-3.5" />
          开始生成
        </button>
        {desktopReady && !materialDir && (
          <span className="text-caption text-status-warning">先在上一步选择素材目录</span>
        )}
        {openError && <span className="text-caption text-status-error break-all">{openError}</span>}
      </div>

      {/* 运行中:一句人话说明这一步在做什么 + 剩余时间 + 取消 */}
      {busy && (
        <div className="bg-surface-base border border-border-subtle rounded-md px-snug py-tight flex flex-col gap-micro">
          <PipelineProgress
            task={progress.label || '正在准备'}
            percent={progress.percent}
            current={progress.total > 0 ? progress.current : undefined}
            total={progress.total > 0 ? progress.total : undefined}
            phase="running"
          />
          <span className="text-micro text-text-muted">
            {remainText ? `${remainText}做完；` : '这一步开始后会给个大概时间；'}整个过程不用守着，可以先做别的事。
          </span>
          <button
            type="button"
            onClick={() => void cancelRun()}
            className="ui-btn ui-btn--secondary self-start flex items-center gap-micro"
          >
            <Square className="w-3 h-3" />
            取消
          </button>
        </div>
      )}

      {/* 环境闸门:主进程拦下来了,就地给修复与「仍然尝试」 */}
      {envGate && !busy && (
        <div className="rounded-md border border-status-warning/25 bg-status-warning/10 px-snug py-tight flex flex-col gap-tight u-fade-in">
          <div className="flex items-center gap-tight">
            <AlertTriangle className="w-4 h-4 text-status-warning shrink-0" />
            <span className="text-caption font-medium text-status-warning">运行环境还没就绪</span>
            <span className="text-micro text-text-muted">先把下面这些补上，再点一次开始就好。</span>
          </div>
          <div className="flex flex-col gap-micro">
            {blockedChecks.map((check) => (
              <div key={check.id} className="flex flex-wrap items-center gap-tight text-micro">
                <StatusDot status={check.status === 'fail' ? 'fail' : 'warn'} />
                <span className="text-text-primary">{envCheckLabel(check.id, check.label)}</span>
                <span className="text-text-muted flex-1 min-w-[160px]">{plainJargon(check.detail)}</span>
                {check.fix?.kind === 'auto' && (
                  <button
                    type="button"
                    onClick={() => void fixEnv(check.id)}
                    disabled={Boolean(envFixBusy)}
                    className="ui-btn ui-btn--secondary"
                    aria-busy={envFixBusy === check.id}
                  >
                    {envFixBusy === check.id ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Wrench size={13} />
                    )}
                    一键修复
                  </button>
                )}
              </div>
            ))}
            {blockedChecks.length === 0 && (
              <span className="text-micro text-text-muted">这次没查出具体是哪一项，去设置页重新检测一次看看。</span>
            )}
          </div>
          {envFixMessage && <span className="text-micro text-status-warning">{envFixMessage}</span>}
          <div className="flex items-center gap-tight flex-wrap">
            <button type="button" onClick={goFixEnv} className="ui-btn ui-btn--primary flex items-center gap-micro">
              <Settings2 size={14} />
              去补环境
            </button>
            <button
              type="button"
              onClick={() => void startRun(true)}
              className="ui-btn ui-btn--secondary"
            >
              仍然尝试
            </button>
            <span className="text-micro text-text-muted">仍然尝试会照现在的环境硬跑，多半会中途停下。</span>
          </div>
        </div>
      )}

      {/* 完成:绿条摘要 + 警告黄条 + 打开目录 + 路径明文 */}
      {phase === 'done' && result && (
        <div className="flex flex-col gap-tight animate-in fade-in duration-200">
          <div className="bg-status-success/10 text-status-success border border-status-success/20 rounded-md px-snug py-tight flex items-center gap-tight text-caption">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              生成完成：
              {timelines !== undefined ? `${timelines} 条` : '条数未知'}
              {minSeconds !== undefined && maxSeconds !== undefined
                ? `，每条 ${minSeconds}–${maxSeconds} 秒`
                : ''}
              ，草稿已经在剪映里了。
            </span>
          </div>

          {warnings.length > 0 && (
            <div className="bg-status-warning/10 border border-status-warning/25 rounded-md px-snug py-tight flex flex-col gap-micro">
              {warnings.map((warning, i) => (
                <span
                  key={`${i}-${warning.slice(0, 12)}`}
                  className="text-micro text-status-warning flex items-start gap-micro"
                >
                  <span className="mt-[4px] shrink-0">
                    <StatusDot status="warn" />
                  </span>
                  <span className="break-all">{plainJargon(warning)}</span>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center gap-tight flex-wrap">
            <button type="button" onClick={() => void openTarget(draftPath)} disabled={!draftPath} className="ui-btn ui-btn--secondary">
              打开草稿目录
            </button>
            <button type="button" onClick={() => void openTarget(workDir)} disabled={!workDir} className="ui-btn ui-btn--secondary">
              打开中间文件
            </button>
          </div>

          {(planTsv || snapshotPath) && (
            <div className="bg-surface-base border border-border-subtle rounded-md px-snug py-micro flex flex-col gap-micro">
              {planTsv && (
                <span className="text-micro font-mono text-text-muted break-all">这次用到的切点清单：{planTsv}</span>
              )}
              {snapshotPath && (
                <span className="text-micro font-mono text-text-muted break-all">这次的记录：{snapshotPath}</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* 失败:环境闸门已单独成卡,这里只在其他失败时出现 */}
      {phase === 'error' && result && !envGate && (
        <div
          className={`rounded-md px-snug py-tight flex flex-col gap-micro animate-in fade-in duration-200 border ${
            canceled
              ? 'bg-status-warning/10 text-status-warning border-status-warning/25'
              : 'bg-status-error/10 text-status-error border-status-error/25'
          }`}
        >
          <span className="text-caption flex items-start gap-micro">
            <AlertTriangle className="w-3.5 h-3.5 mt-micro shrink-0" />
            <span className="break-all">
              {canceled ? '已取消：' : ''}
              {errorText ? errorText.text : '这次没跑成功，也没留下原因。'}
            </span>
          </span>
          {errorText?.meaning && (
            <details className="text-micro">
              <summary className="cursor-pointer select-none rounded-sm px-micro py-micro -mx-micro hover:bg-surface-base/60 transition-colors">
                这是什么？
              </summary>
              <p className="mt-micro leading-relaxed">{errorText.meaning}</p>
            </details>
          )}
          {failedStepPlain && <span className="text-micro">卡在这一步：{failedStepPlain}</span>}
          {workDir && (
            <details className="text-micro">
              <summary className="cursor-pointer select-none rounded-sm px-micro py-micro -mx-micro hover:bg-surface-base/60 transition-colors">
                看更细的过程记录
              </summary>
              <div className="mt-micro flex flex-col gap-micro">
                {stderrTail && (
                  <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-all font-mono bg-surface-base rounded-sm p-snug border border-border-subtle text-text-secondary">
                    {stderrTail}
                  </pre>
                )}
                <span className="font-mono opacity-70 break-all">过程记录放在：{workDir}</span>
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
