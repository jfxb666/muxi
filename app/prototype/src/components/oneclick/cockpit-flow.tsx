/**
 * 项目驾驶舱流程轨（工作台改版 W7）：
 * - 顶栏之下的「主流程卡片」：素材 → 分析 → 打点 → 成片 → 导出 五节点横排；
 * - 每个节点 = 状态徽章(done✓/active呼吸/图标) + 关键数字 + 一句副标题；
 * - 当前焦点节点高亮描边；点击节点跳到对应阶段（可回头的自由切换）；
 * - 数据全部来自 store 真实切片（tags/points/estimate/selection/runPhase），不伪造。
 * 与旧 pipeline-banner 的区别：从顶栏里的一串小胶囊升级为带数字与副标题的流程卡，
 * 让「一部剧走到哪一步、每步产出多少」一屏可判读。
 * 布局：lg 及以上固定五等分单行（节点间箭头画在卡片间隙里，窄屏自动隐藏）；
 * 窄屏退化为两列网格，不再出现「箭头悬在换行处」的破碎观感。
 */
import { Check, Clapperboard, Film, Play, Scissors, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { useOneclickStore } from '../../stores/oneclick.store';
import { useTaskStore } from '../../stores/task.store';
import { derivePipelineStages, type PipelineNode } from '../../utils/pipeline-stage';

const checkVariants = {
  hidden: { scale: 0.6, opacity: 0 },
  visible: { scale: 1, opacity: 1, transition: { duration: 0.2, ease: 'easeOut' as const } },
};

const NODE_ICON: Record<PipelineNode['key'], typeof Film> = {
  import: Film,
  analyze: Sparkles,
  mark: Scissors,
  compose: Clapperboard,
  export: Play,
};

/** 节点点击 → 工作台阶段(导出与成片同属阶段 3) */
const NODE_TARGET: Record<PipelineNode['key'], 1 | 2 | 3> = {
  import: 1,
  analyze: 1,
  mark: 2,
  compose: 3,
  export: 3,
};

export function CockpitFlow() {
  const stage = useOneclickStore((s) => s.stage);
  const setStage = useOneclickStore((s) => s.setStage);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const tags = useOneclickStore((s) => s.tags);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const points = useOneclickStore((s) => s.points);
  const selection = useOneclickStore((s) => s.selection);
  const estimate = useOneclickStore((s) => s.estimate);
  const runPhase = useOneclickStore((s) => s.runPhase);
  const tasks = useTaskStore((s) => s.tasks);

  const nodes = derivePipelineStages(
    { materialDir, tags, analyzing, points, selection, runPhase, tasks },
    stage,
  );

  /** 每个节点的关键数字与副标题(真实数据切片,无数据给引导文案) */
  const detailOf = (key: PipelineNode['key']): { value: string; hint: string } => {
    switch (key) {
      case 'import': {
        const count = tags?.episodes?.length ?? 0;
        return count > 0
          ? { value: `${count} 集`, hint: materialDir || '素材已就绪' }
          : { value: '—', hint: '拖入素材文件夹开始' };
      }
      case 'analyze': {
        const episodes = tags?.episodes ?? [];
        const analyzed = episodes.filter((e) => e.pointCount > 0).length;
        if (analyzing) return { value: '分析中', hint: 'AI 正在识别高光与钩子' };
        return episodes.length > 0
          ? { value: `${analyzed}/${episodes.length} 集`, hint: analyzed === episodes.length ? '全部集已分析' : '可增量补分析' }
          : { value: '—', hint: '分析后得到分集打点' };
      }
      case 'mark': {
        const highlights = points.filter((p) => p.type === 'highlight').length;
        const hooks = points.filter((p) => p.type === 'hook').length;
        return points.length > 0
          ? { value: `${points.length} 点`, hint: `高光 ${highlights} · 钩子 ${hooks}` }
          : { value: '—', hint: '在时间轴上点击打点' };
      }
      case 'compose': {
        const total = estimate?.combos.length ?? 0;
        return total > 0
          ? { value: `${total} 条`, hint: selection.length > 0 ? `已勾选 ${selection.length} 条` : '勾选要合成的成片' }
          : { value: '—', hint: '打点后自动生成组合' };
      }
      case 'export': {
        if (runPhase === 'done') return { value: '已出片', hint: '草稿已落本地库' };
        if (runPhase === 'running') return { value: '生成中', hint: '正在合成剪映草稿' };
        return selection.length > 0
          ? { value: `${selection.length} 条待出`, hint: '点「合成并导出草稿」' }
          : { value: '—', hint: '勾选后一键出片' };
      }
      default:
        return { value: '—', hint: '' };
    }
  };

  return (
    <nav
      aria-label="制作流程"
      data-testid="cockpit-flow"
      className="grid grid-cols-2 gap-tight rounded-xl border border-border-subtle bg-surface-raised/60 p-snug lg:flex lg:items-stretch"
    >
      {nodes.map((node, index) => {
        const Icon = NODE_ICON[node.key];
        const detail = detailOf(node.key);
        const focused = node.active;
        const clickable = node.state === 'done' || node.active || index === 0;
        return (
          <div key={node.key} className="flex min-w-0 items-stretch gap-tight">
            {index > 0 ? (
              <span
                aria-hidden="true"
                className="hidden items-center pl-tight text-text-muted/40 lg:flex"
              >
                →
              </span>
            ) : null}
            <motion.button
              type="button"
              disabled={!clickable}
              onClick={() => setStage(NODE_TARGET[node.key])}
              aria-current={focused ? 'step' : undefined}
              data-node={node.key}
              data-state={node.state}
              title={
                node.failed
                  ? `${node.label}失败，请到任务中心查看`
                  : clickable
                    ? `进入${node.label}阶段`
                    : `${node.label}尚未就绪`
              }
              className={`flex min-w-0 flex-1 flex-col gap-micro rounded-lg border px-snug py-tight text-left u-focus u-press transition-colors ${
                focused
                  ? 'border-brand-primary/60 bg-brand-primary/10 shadow-[0_0_0_3px_hsl(var(--color-brand-primary)/0.12)]'
                  : node.state === 'done'
                    ? 'border-status-success/30 bg-status-success/5 hover:border-status-success/60'
                    : 'border-border-subtle bg-surface-base hover:border-border-strong'
              } ${node.failed ? 'border-status-error/60 bg-status-error/10' : ''} ${clickable ? '' : 'cursor-not-allowed opacity-60'}`}
              {...(node.state === 'done'
                ? { initial: 'hidden', animate: 'visible', variants: checkVariants }
                : {})}
            >
              <span className="flex items-center gap-micro">
                {node.state === 'done' ? (
                  <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-status-success" />
                ) : node.active ? (
                  <span aria-hidden="true" className="u-breath relative flex h-2 w-2 shrink-0">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-brand-primary opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-primary" />
                  </span>
                ) : (
                  <Icon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${node.failed ? 'text-status-error' : 'text-text-muted'}`} />
                )}
                <span className={`whitespace-nowrap text-caption font-semibold ${node.failed ? 'text-status-error' : focused ? 'text-brand-primary' : 'text-text-primary'}`}>
                  {node.label}
                </span>
                <span className={`ml-auto whitespace-nowrap u-num text-caption font-bold ${focused ? 'text-brand-primary' : 'text-text-primary'}`}>
                  {detail.value}
                </span>
              </span>
              <span className="line-clamp-1 text-micro text-text-muted">{detail.hint}</span>
            </motion.button>
          </div>
        );
      })}
    </nav>
  );
}
