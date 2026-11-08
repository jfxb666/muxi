/**
 * PipelineProgress —— 产线任务进度（纯展示，W2 页面自己喂数据，不接 store/IPC）
 * 视觉沿用现有进度条语言：3px 轨道 surface-elevated + 品牌色填充；
 * 宽度用 framer-motion spring 平滑插值，减少动效时降级为 150ms 线性小步。
 */
import { motion, useReducedMotion } from 'framer-motion';
import { progressSpring, progressTweenReduced } from './motion';

export interface PipelineProgressProps {
  /** 任务阶段中文，如「正在切分时间线」 */
  task: string;
  /** 0–100，超界按边界夹取 */
  percent: number;
  /** 可选：当前步 / 总步数（如 12/50），total ≤ 0 时不显示 */
  current?: number;
  total?: number;
  /** 运行相位：running 品牌色 / error 红 / done 绿 / idle 灰 */
  phase: 'idle' | 'running' | 'error' | 'done';
}

const BAR_TONE: Record<PipelineProgressProps['phase'], string> = {
  idle: 'bg-border-strong',
  running: 'bg-brand-primary',
  error: 'bg-status-error',
  done: 'bg-status-success',
};

export function PipelineProgress({ task, percent, current, total, phase }: PipelineProgressProps) {
  const reduced = useReducedMotion() ?? false;
  const clamped = Math.min(100, Math.max(0, percent));
  const shownPercent = Math.round(clamped);
  const showSteps = typeof current === 'number' && typeof total === 'number' && total > 0;

  return (
    <div className="flex flex-col gap-micro min-w-0">
      <div className="flex items-center justify-between gap-base text-caption min-w-0">
        <span className="text-text-secondary truncate min-w-0">{task || '—'}</span>
        <span className="text-micro font-mono text-text-muted shrink-0 u-num">
          {showSteps ? `${current}/${total} · ` : ''}
          {shownPercent}%
        </span>
      </div>
      <div
        className="h-[3px] w-full bg-surface-elevated rounded-full overflow-hidden"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={shownPercent}
        aria-label={task || undefined}
      >
        <motion.div
          className={`h-full rounded-full ${BAR_TONE[phase]}`}
          initial={false}
          animate={{ width: `${clamped}%` }}
          transition={reduced ? progressTweenReduced : progressSpring}
        />
      </div>
    </div>
  );
}
