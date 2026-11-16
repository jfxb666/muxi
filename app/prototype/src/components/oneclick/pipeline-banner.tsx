/**
 * 产线状态带（W1.2）：四节点横排常驻工作台顶栏，任意时刻可见全流程进度。
 * - done = ✓（200ms 勾选微动效，reduced-motion 时静默出现）
 * - active = 呼吸点
 * - blocked = 警示色（任务失败时加重）
 * - 节点可点 → setStage（素材→1 / 分析→1 / 打点→2 / 成片→3）
 */
import { Fragment } from 'react';
import { Check } from 'lucide-react';
import { motion } from 'framer-motion';
import { useOneclickStore } from '../../stores/oneclick.store';
import { useTaskStore } from '../../stores/task.store';
import { derivePipelineStages, type PipelineNode } from '../../utils/pipeline-stage';

/** done 勾选微动效：200ms 缩放淡入；reduced-motion 下由组件外层 MotionConfig 降级 */
const checkVariants = {
  hidden: { scale: 0.6, opacity: 0 },
  visible: { scale: 1, opacity: 1, transition: { duration: 0.2, ease: 'easeOut' as const } },
};

/** 节点可点 → 目标工作台阶段 */
const NODE_TARGET: Record<PipelineNode['key'], 1 | 2 | 3> = {
  import: 1,
  analyze: 1,
  mark: 2,
  compose: 3,
  export: 3,
};

const STATE_STYLE: Record<PipelineNode['state'], string> = {
  done: 'border-status-success/40 bg-status-success/10 text-status-success',
  active: 'border-brand-primary/50 bg-brand-primary/10 text-brand-primary',
  blocked: 'border-border-subtle bg-surface-base text-text-muted',
};

export function PipelineBanner() {
  const stage = useOneclickStore((s) => s.stage);
  const setStage = useOneclickStore((s) => s.setStage);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const tags = useOneclickStore((s) => s.tags);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const points = useOneclickStore((s) => s.points);
  const selection = useOneclickStore((s) => s.selection);
  const runPhase = useOneclickStore((s) => s.runPhase);
  const tasks = useTaskStore((s) => s.tasks);

  const nodes = derivePipelineStages(
    { materialDir, tags, analyzing, points, selection, runPhase, tasks },
    stage,
  );

  return (
    <nav
      aria-label="产线状态"
      data-testid="pipeline-banner"
      className="flex min-w-0 items-center gap-tight"
    >
      {nodes.map((node, index) => {
        const clickable = node.state === 'done' || node.active;
        return (
          <Fragment key={node.key}>
            {index > 0 ? (
              <span aria-hidden="true" className="mx-1 text-text-muted/40">
                →
              </span>
            ) : null}
            <motion.button
              type="button"
              disabled={!clickable}
              onClick={() => setStage(NODE_TARGET[node.key])}
              title={
                node.failed
                  ? `${node.label}失败，请到任务中心查看`
                  : clickable
                    ? `切到${node.label}阶段`
                    : `${node.label}尚未就绪`
              }
              aria-current={node.active ? 'step' : undefined}
              data-node={node.key}
              data-state={node.state}
              className={`flex items-center gap-micro rounded-full border px-snug py-[2px] text-caption font-medium u-focus u-press ${STATE_STYLE[node.state]} ${
                node.failed ? 'border-status-error text-status-error' : ''
              } ${clickable ? '' : 'cursor-not-allowed opacity-60'}`}
              {...(node.state === 'done'
                ? { initial: 'hidden', animate: 'visible', variants: checkVariants }
                : {})}
            >
              {node.state === 'done' ? (
                <Check aria-hidden="true" className="h-3 w-3" />
              ) : node.active ? (
                <span aria-hidden="true" className="u-breath relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-brand-primary opacity-60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-primary" />
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${node.failed ? 'bg-status-error' : 'bg-text-muted/50'}`}
                />
              )}
              {node.label}
            </motion.button>
          </Fragment>
        );
      })}
    </nav>
  );
}
