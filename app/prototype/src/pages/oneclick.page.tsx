/**
 * 工作台:单页三段阶段(1 导入与规则 → 2 识别与打点 → 3 成片预览与导出),0 跨页跳转。
 * 品牌条(含 legacy 折叠入口)由本页自带;本任务立骨架与空态——左栏素材区 /
 * 分集列表 / 播放器时间轴 / 参数面板等实体组件由后续任务接入
 * (material-grid / marker-timeline / param-panel / compose-grid)。
 */
import { FolderOpen } from 'lucide-react';
import { OneclickTopbar } from '../components/oneclick/oneclick-topbar';
import { EmptyState } from '../components/ui/empty-state';
import { useOneclickStore } from '../stores/oneclick.store';

export default function OneclickPage() {
  const stage = useOneclickStore((s) => s.stage);

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary">
      <OneclickTopbar />
      <main className="layout-safe px-base py-base">
        {stage === 1 ? <StageImport /> : null}
        {stage === 2 ? <StageMark /> : null}
        {stage === 3 ? <StageCompose /> : null}
      </main>
    </div>
  );
}

/** 阶段 1 · 导入与规则:左栏素材空态(接线属 Task 3)+ 右栏规则面板(Task 5 接入) */
function StageImport() {
  return (
    <div className="grid items-start gap-base lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
      {/* 左栏 · 素材区 */}
      <section className="flex flex-col gap-base rounded-md border border-border-subtle bg-surface-raised p-base">
        <div className="flex items-center justify-between gap-snug">
          <h2 className="text-h3 font-semibold text-text-primary">第一步 · 导入素材</h2>
          <span className="text-micro text-text-muted">未导入</span>
        </div>
        {/* 空态 dropzone:拖拽 / 选夹 / 粘贴路径三通道在 material-grid(Task 3)接线 */}
        <div className="flex flex-col items-center gap-tight rounded-md border-2 border-dashed border-border-strong/60 bg-surface-base px-base py-loose text-center">
          <FolderOpen aria-hidden="true" className="h-9 w-9 text-text-muted" />
          <p className="text-body-lg font-semibold text-text-primary">把素材文件夹拖到这里</p>
          <p className="max-w-[52ch] text-caption leading-relaxed text-text-muted">
            多文件夹自动分组 · 文件名自动填充为剧名 · 需带集数序号(如 01.mp4)
            <br />
            素材不出本机;拖拽 / 选择 / 粘贴路径任选其一
          </p>
        </div>
      </section>
      {/* 右栏 · 工程规则 */}
      <aside className="flex flex-col gap-snug rounded-md border border-border-subtle bg-surface-raised p-base">
        <h2 className="text-h3 font-semibold text-text-primary">设置顺剪工程规则</h2>
        <EmptyState
          title="规则面板即将就位"
          description="片头 / 片尾 / 输出比例 / 每条时长 / 成片数量 / 偏好,以及实时预估条都在这里配置。"
        />
      </aside>
    </div>
  );
}

/** 阶段 2 · 识别与打点:播放器+时间轴(Task 4)+ 分集列表(Task 3 数据) */
function StageMark() {
  return (
    <div className="grid items-start gap-base lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
      <section className="flex flex-col gap-base rounded-md border border-border-subtle bg-surface-raised p-base">
        <h2 className="text-h3 font-semibold text-text-primary">第二步 · 识别与打点</h2>
        <EmptyState
          title="播放器与时间轴在此精编"
          description="整季概览、单集时间轴加 / 拖 / 删点、点详情与旁白改写都在这里完成。"
        />
      </section>
      <aside className="flex flex-col gap-snug rounded-md border border-border-subtle bg-surface-raised p-base">
        <h2 className="text-h3 font-semibold text-text-primary">分集列表</h2>
        <EmptyState title="导入素材后按集列出" description="逐集查看识别进度与切点数量。" />
      </aside>
    </div>
  );
}

/** 阶段 3 · 成片预览与导出:勾选网格+预览导出(Task 6) */
function StageCompose() {
  return (
    <div className="grid items-start gap-base lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
      <section className="flex flex-col gap-base rounded-md border border-border-subtle bg-surface-raised p-base">
        <h2 className="text-h3 font-semibold text-text-primary">第三步 · 成片预览与导出</h2>
        <EmptyState
          title="成片网格在此勾选导出"
          description="逐条预览、勾选要保留的成片,确认后导出到本地。"
        />
      </section>
      <aside className="flex flex-col gap-snug rounded-md border border-border-subtle bg-surface-raised p-base">
        <h2 className="text-h3 font-semibold text-text-primary">预览与导出</h2>
        <EmptyState title="选中成片后可预览" description="导出格式与输出目录在这里确认。" />
      </aside>
    </div>
  );
}
