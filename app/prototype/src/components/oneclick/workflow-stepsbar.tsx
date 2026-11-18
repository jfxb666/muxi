/**
 * 五步步骤轨（v5，DESIGN.md「唯一进度表达」）：
 * - 吸顶紧凑条：工程名 + 五步编号圆（22px）+ 1px 连接线 + 右侧「可点击跳步」提示；
 * - 编号圆三态（DESIGN.md Shapes）：当前步=青实心+深色数字；已完成=✓+描边；后续步=灰描边+序号；
 * - 全部可点击（§4.1：跳步永远允许，门禁只作用于各步页内），当前步 aria-current="step"；
 * - 节点状态复用 derivePipelineStages 纯函数（与 pipeline-stage.test.ts 同一口径）。
 */
import { Check } from 'lucide-react';
import { useOneclickStore } from '../../stores/oneclick.store';
import { useTaskStore } from '../../stores/task.store';
import { derivePipelineStages, type PipelineNode } from '../../utils/pipeline-stage';

/** 五步全称（DESIGN.md Components；与 pipeline-stage 短标签并存，步骤轨用全称） */
const STEP_LABELS: Record<PipelineNode['key'], string> = {
  import: '素材',
  analyze: 'AI 识别',
  mark: '高光预览',
  compose: '组合预览',
  export: '导出设置',
};

export function WorkflowStepsbar() {
  const stage = useOneclickStore((s) => s.stage);
  const setStage = useOneclickStore((s) => s.setStage);
  const projectName = useOneclickStore((s) => s.projectName);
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
      aria-label="制作流程"
      data-testid="workflow-stepsbar"
      className="sticky top-12 z-20 -mx-base mb-base border-b border-border-subtle bg-surface-base/95 px-base py-tight backdrop-blur select-none"
    >
      <div className="layout-safe flex items-center gap-snug">
        <span
          className="max-w-[24ch] shrink-0 truncate text-caption font-semibold text-text-secondary"
          title={projectName || '未选择工程'}
        >
          {projectName || '未选择工程'}
        </span>
        <ol className="flex min-w-0 flex-1 items-center gap-micro">
          {nodes.map((node, index) => {
            const step = index + 1;
            const isCurrent = stage === step;
            const isDone = node.state === 'done' && !isCurrent;
            const label = STEP_LABELS[node.key];
            // §4.1 跳步永远允许,但可达性由 derivePipelineStages 决定(素材未导入时
            // 只有素材步可达);不可达时禁点并给出可见原因,不再静默跳过去空页
            const gated = !node.reachable && !isCurrent;
            return (
              <li key={node.key} className="flex min-w-0 items-center gap-micro">
                {index > 0 ? <span aria-hidden="true" className="h-px w-4 shrink-0 bg-border-subtle sm:w-6" /> : null}
                <button
                  type="button"
                  onClick={() => setStage(step as 1 | 2 | 3 | 4 | 5)}
                  disabled={gated}
                  aria-current={isCurrent ? 'step' : undefined}
                  data-node={node.key}
                  data-state={node.state}
                  title={
                    node.failed
                      ? `${label}失败，请到任务中心查看`
                      : gated
                        ? '先导入素材,再进入这步'
                        : `第 ${step} 步 · ${label}`
                  }
                  className={`group flex min-w-0 items-center gap-micro rounded-full u-t-hover u-focus ${gated ? 'cursor-not-allowed opacity-40' : ''}`}
                >
                  <span
                    aria-hidden="true"
                    className={
                      'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border text-micro font-bold transition-colors ' +
                      (isCurrent
                        ? 'border-brand-primary bg-brand-primary text-text-inverse'
                        : isDone
                          ? 'border-status-success/50 bg-transparent text-status-success'
                          : 'border-border-subtle bg-transparent text-text-muted group-hover:border-border-strong')
                    }
                  >
                    {isDone ? <Check className="h-3 w-3" aria-hidden="true" /> : step}
                  </span>
                  <span
                    className={
                      'sr-only whitespace-nowrap text-caption md:inline ' +
                      (isCurrent
                        ? 'font-semibold text-brand-primary'
                        : node.failed
                          ? 'text-status-error'
                          : 'text-text-secondary')
                    }
                  >
                    {label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <span className="hidden shrink-0 text-micro text-text-muted lg:inline">可点击跳步</span>
      </div>
    </nav>
  );
}
