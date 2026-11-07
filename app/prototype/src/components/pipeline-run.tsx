import { useEffect, useState } from 'react';
import {
  desktop,
  type DesktopPipelineResult,
  type DesktopPipelineSpec,
} from '../desktop/bridge';
import {
  AlertTriangle,
  CheckCircle2,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';

/** 产线阶段中文映射(pipelineTask → 文案;映射不到就原样显示 id) */
const PIPELINE_TASK_LABEL: Record<string, string> = {
  probe: '探测',
  ocr: 'OCR 字幕',
  merge: '合并',
  plan: '排条',
  validate: '校验',
  draft: '建稿',
  verify: '自检',
  snapshot: '快照',
};

/** phase → 文案(产线用 start/run/done/error;probing 是探测类事件,兜进来以防串台) */
const PIPELINE_PHASE_LABEL: Record<string, string> = {
  start: '开始',
  run: '运行中',
  done: '完成',
  error: '出错',
  probing: '探测中',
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
export function PipelineRun({ materialDir }: { materialDir: string }) {
  /* spec 表单:全部有默认;目录留空 → 主进程用配置兜底 */
  const [draftName, setDraftName] = useState('未命名剧集');
  const [endingDir, setEndingDir] = useState('');
  const [draftOutputDir, setDraftOutputDir] = useState('');
  const [timelineCount, setTimelineCount] = useState(20);

  /* 运行态与进度(进度只来自 task=pipeline 的产线事件) */
  const [phase, setPhase] = useState<RunPhase>('idle');
  const [progress, setProgress] = useState<ProgressState>(IDLE_PROGRESS);
  const [result, setResult] = useState<DesktopPipelineResult | null>(null);
  /* openPath 打不开目录时的轻提示(不弹窗,组件内消化) */
  const [openError, setOpenError] = useState('');

  /* 订阅产线进度事件,组件卸载时退订(与导入页探测订阅同一写法) */
  useEffect(() => {
    if (!desktop?.onProgress) return undefined;
    return desktop.onProgress((event) => {
      if (event.task !== 'pipeline') return;
      const taskLabel =
        PIPELINE_TASK_LABEL[event.pipelineTask ?? ''] ?? event.pipelineTask ?? '';
      setProgress({
        percent: event.percent,
        label: `${taskLabel} ${PIPELINE_PHASE_LABEL[event.phase] ?? event.phase}`,
        current: event.current ?? 0,
        total: event.total ?? 0,
      });
    });
  }, []);

  const pickDir = async (title: string, apply: (path: string) => void) => {
    if (!desktop?.pickDirectory) return;
    const picked = await desktop.pickDirectory({ title });
    if (!picked.canceled && picked.path) apply(picked.path);
  };

  const startRun = async () => {
    if (!desktop?.pipelineRun || !materialDir || phase === 'running') return;
    const spec: DesktopPipelineSpec = {
      jobId: `m1-${Date.now()}`,
      draftName: (draftName.trim() || '未命名剧集').slice(0, 40),
      materialDir,
      endingDir: endingDir.trim() || undefined,
      draftOutputDir: draftOutputDir.trim() || undefined,
      timelineCount: Math.max(1, Math.floor(timelineCount) || 20),
    };
    setPhase('running');
    setResult(null);
    setOpenError('');
    setProgress({ percent: 0, label: '启动产线…', current: 0, total: 0 });
    try {
      const runResult = await desktop.pipelineRun(spec);
      setResult(runResult);
      setPhase(runResult.ok ? 'done' : 'error');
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

  const openTarget = async (target?: string) => {
    if (!target) return;
    if (!desktop?.openPath) {
      setOpenError('未接:需在桌面应用内打开本地目录');
      return;
    }
    try {
      const opened = await desktop.openPath(target);
      if (opened && typeof opened === 'object' && opened.error) {
        setOpenError(opened.error);
      }
    } catch {
      setOpenError('打开目录失败');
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
  const failedStep = result
    ? (strField(result.failedStep) ?? strField(result.stage))
    : undefined;
  const canceled = Boolean(result?.canceled);
  const warnings =
    result && Array.isArray(result.warnings)
      ? result.warnings.filter((w): w is string => typeof w === 'string' && w.trim() !== '')
      : [];

  return (
    <div className="ui-card p-base flex flex-col gap-tight shadow-sm">
      {/* 标题行 */}
      <div className="flex items-center gap-tight flex-wrap">
        <Play className="w-4 h-4 text-brand-primary shrink-0" />
        <h3 className="text-body font-semibold text-text-primary">生成切点 → 建稿</h3>
        <span className="text-micro text-text-muted">
          真跑产线:探测 → OCR 字幕 → 排条 → 校验 → 建稿 → 快照
        </span>
      </div>

      {/* 浏览器降级:没有主进程就没有产线 */}
      {!desktopReady && (
        <div className="bg-surface-elevated border border-border-subtle rounded-md px-snug py-micro text-caption text-text-muted">
          未接:需在桌面应用内运行
        </div>
      )}

      {/* spec 表单:素材目录来自第 1 步,只读回显 */}
      <div className="flex flex-col gap-micro">
        <label className="text-caption text-text-secondary">素材目录(第 1 步已选)</label>
        <input
          type="text"
          readOnly
          value={materialDir}
          placeholder="先在第 1 步选择素材目录"
          className="ui-field font-mono"
        />
      </div>

      <div className="grid grid-cols-[1fr_110px] gap-snug">
        <div className="flex flex-col gap-micro">
          <label className="text-caption text-text-secondary">剧名(≤40 字)</label>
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
        <label className="text-caption text-text-secondary">片尾目录(留空由主进程兜底)</label>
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
        <label className="text-caption text-text-secondary">草稿输出目录(留空由主进程兜底)</label>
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
          <span className="text-caption text-status-warning">先在第 1 步选择素材目录</span>
        )}
        {openError && (
          <span className="text-caption text-status-error break-all">{openError}</span>
        )}
      </div>

      {/* 运行中:进度条 + 当前阶段 + current/total + 取消 */}
      {busy && (
        <div className="bg-surface-base border border-border-subtle rounded-md px-snug py-tight flex flex-col gap-micro">
          <div className="flex items-center justify-between gap-base text-caption">
            <span className="flex items-center gap-micro text-text-secondary font-mono min-w-0">
              <RefreshCw className="w-3 h-3 animate-spin text-brand-primary shrink-0" />
              <span className="truncate">{progress.label || '运行中'}</span>
            </span>
            <span className="text-micro font-mono text-text-muted shrink-0">
              {progress.total > 0 ? `${progress.current}/${progress.total} · ` : ''}
              {progress.percent}%
            </span>
          </div>
          <div className="h-[3px] w-full bg-surface-elevated rounded-full overflow-hidden">
            <div
              className="h-full bg-brand-primary rounded-full transition-all duration-500"
              style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
            />
          </div>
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

      {/* 完成:绿条摘要 + 警告黄条 + 打开目录 + 路径明文 */}
      {phase === 'done' && result && (
        <div className="flex flex-col gap-tight animate-in fade-in duration-200">
          <div className="bg-status-success/10 text-status-success border border-status-success/20 rounded-md px-snug py-tight flex items-center gap-tight text-caption">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              生成完成:
              {timelines !== undefined ? `${timelines} 条时间线` : '时间线数量未知'}
              {minSeconds !== undefined && maxSeconds !== undefined
                ? `,时长 ${minSeconds}–${maxSeconds} 秒`
                : ''}
            </span>
          </div>

          {warnings.length > 0 && (
            <div className="bg-status-warning/10 border border-status-warning/25 rounded-md px-snug py-tight flex flex-col gap-micro">
              {warnings.map((warning, i) => (
                <span
                  key={`${i}-${warning.slice(0, 12)}`}
                  className="text-micro text-status-warning flex items-start gap-micro"
                >
                  <AlertTriangle className="w-3 h-3 mt-micro shrink-0" />
                  <span className="break-all">{warning}</span>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center gap-tight flex-wrap">
            <button
              type="button"
              onClick={() => void openTarget(draftPath)}
              disabled={!draftPath}
              className="ui-btn ui-btn--secondary"
            >
              打开草稿目录
            </button>
            <button
              type="button"
              onClick={() => void openTarget(workDir)}
              disabled={!workDir}
              className="ui-btn ui-btn--secondary"
            >
              打开工作目录
            </button>
          </div>

          {(planTsv || snapshotPath) && (
            <div className="bg-surface-base border border-border-subtle rounded-md px-snug py-micro flex flex-col gap-micro">
              {planTsv && (
                <span className="text-micro font-mono text-text-muted break-all">
                  plan.tsv:{planTsv}
                </span>
              )}
              {snapshotPath && (
                <span className="text-micro font-mono text-text-muted break-all">
                  快照:{snapshotPath}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* 失败:红条错误 + 失败阶段 + stderr 尾部折叠(取消走黄条) */}
      {phase === 'error' && result && (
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
              {canceled ? '已取消:' : ''}
              {result.error || '产线失败(未返回错误信息)'}
            </span>
          </span>
          {failedStep && (
            <span className="text-micro font-mono">失败阶段: {failedStep}</span>
          )}
          {stderrTail && (
            <details className="text-micro">
              <summary className="cursor-pointer select-none opacity-80 hover:opacity-100">
                查看错误输出尾部
              </summary>
              <pre className="mt-micro max-h-[160px] overflow-auto whitespace-pre-wrap break-all font-mono bg-surface-base rounded-md p-snug border border-border-subtle text-text-secondary">
                {stderrTail}
              </pre>
            </details>
          )}
          {workDir && (
            <span className="text-micro font-mono opacity-70 break-all">工作目录: {workDir}</span>
          )}
        </div>
      )}
    </div>
  );
}
