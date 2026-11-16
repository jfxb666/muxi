/**
 * 工作台:单页三段阶段(1 导入与规则 → 2 识别与打点 → 3 成片预览与导出),0 跨页跳转。
 * 品牌条(含设置入口与 legacy 折叠入口)由本页自带;左栏素材区 material-grid(Task 3)、
 * 中栏播放器时间轴 marker-timeline(内含点详情,Task 4)、右栏参数面板 param-panel
 * (内含实时预估条与 AI 识别配置模态,Task 5)、阶段 3 勾选网格 compose-grid 与
 * 常驻导出区 export-panel(内含草稿结构预览)+ 生成条 generate-bar(Task 6)。
 */
import { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, Sparkles, X } from 'lucide-react';
// 浏览器预览/E2E 专用桌面桥 mock：必须在页面模块求值前装好（desktop 是惰性 Proxy，访问时才取 window.desktop）
import { installBrowserMock } from '../../tools/install-browser-mock.mjs';
installBrowserMock();
import { SettingsDrawer } from '@components/settings-drawer';
import { resolveShortcut } from '../utils/shortcuts';
import { OneclickTopbar } from '../components/oneclick/oneclick-topbar';
import { TaskCenter } from '../components/oneclick/task-center';
import { useTaskStore } from '../stores/task.store';
import { MaterialGrid } from '../components/oneclick/material-grid';
import { MarkerTimeline } from '../components/oneclick/marker-timeline';
import { MarkerQualityPanel } from '../components/oneclick/marker-quality-panel';
import { ParamPanel } from '../components/oneclick/param-panel';
import { ComposeGrid } from '../components/oneclick/compose-grid';
import { ComposePreview } from '../components/oneclick/compose-preview';
import { ExportPanel } from '../components/oneclick/export-panel';
import { GenerateBar } from '../components/oneclick/generate-bar';
import { WorkspaceShell } from '../components/oneclick/workspace-shell';
import { WorkspaceRail } from '../components/oneclick/workspace-rail';
import { PointDetail } from '../components/oneclick/point-detail';
import { useOneclickStore } from '../stores/oneclick.store';
import { desktop } from '../desktop/bridge';
import { PipelineProgress } from '../components/ui/pipeline-progress';

/** 快捷键帮助清单(? 键开关) */
const HELP_ROWS: [string, string][] = [
  ['1 / 2 / 3', '切换阶段(需已导入素材)'],
  ['Space', '阶段 2 播放/暂停 · 阶段 3 模拟播放'],
  ['H', '在播放头添加高光点'],
  ['K', '在播放头添加钩子点'],
  ['Delete / Backspace', '删除选中的点'],
  ['Ctrl+Z', '撤销上一次打点改动 / 排序或移除'],
  ['?', '打开/关闭本帮助'],
  ['Esc', '关闭最上层的弹层'],
];

export default function OneclickPage() {
  const stage = useOneclickStore((s) => s.stage);
  const helpOpen = useOneclickStore((s) => s.helpOpen);
  const setHelpOpen = useOneclickStore((s) => s.setHelpOpen);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const runningTasks = useTaskStore((s) => s.tasks.filter((task) => task.status === 'running').length);
  const applyProgress = useTaskStore((s) => s.applyProgress);

  // 任务中心：把主进程进度事件归一进全局任务列表
  useEffect(() => {
    const unsubscribe = desktop?.onProgress?.((event) => applyProgress(event as never));
    return () => unsubscribe?.();
  }, [applyProgress]);

  // 项目库「查看队列」入口：从项目库跳转过来后打开任务中心抽屉（W1.3 E1）
  useEffect(() => {
    const openTasks = () => setTasksOpen(true);
    window.addEventListener('muxi:open-tasks', openTasks);
    return () => window.removeEventListener('muxi:open-tasks', openTasks);
  }, []);

  // 帮助弹层焦点管理(ui-design-brain:焦点圈定+归还焦点):打开即聚焦关闭钮,Tab 锁在弹层内,关闭归还触发处焦点
  const helpPanelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!helpOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    helpPanelRef.current?.querySelector<HTMLElement>('[data-help-close]')?.focus();
    return () => previous?.focus?.();
  }, [helpOpen]);

  // v5 全局快捷键:捕获层先于视频播放器等子组件处理;输入框聚焦时让位,弹层打开时只认 Esc
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const s = useOneclickStore.getState();
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const inputFocused =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);
      const action = resolveShortcut(
        {
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        },
        {
          inputFocused,
          modalOpen: s.helpOpen || s.aiModalOpen || settingsOpen,
          stage: s.stage,
          stageUnlocked: s.materialDir !== '',
          generating: s.analyzing || s.runPhase === 'running',
        },
      );
      if (!action) return;
      if (action === 'close-overlay') {
        event.preventDefault();
        event.stopPropagation();
        if (s.helpOpen) useOneclickStore.getState().setHelpOpen(false);
        else if (s.aiModalOpen) useOneclickStore.getState().setAiModalOpen(false);
        else setSettingsOpen(false);
        return;
      }
      if (action === 'help') {
        event.preventDefault();
        event.stopPropagation();
        useOneclickStore.getState().setHelpOpen(!s.helpOpen);
        return;
      }
      if (action === 'stage-1' || action === 'stage-2' || action === 'stage-3') {
        event.preventDefault();
        event.stopPropagation();
        useOneclickStore.getState().setStage(action === 'stage-1' ? 1 : action === 'stage-2' ? 2 : 3);
        return;
      }
      if (action === 'undo') {
        event.preventDefault();
        event.stopPropagation();
        if (s.stage === 2) {
          // 阶段 2 撤销最近一次打点改动（store 撤销栈，含新增/修改/删除）
          useOneclickStore.getState().undoPointEdit();
        } else {
          useOneclickStore.getState().undoCompose();
        }
        return;
      }
      if (action === 'add-highlight' || action === 'add-hook' || action === 'delete-point') {
        event.preventDefault();
        event.stopPropagation();
        useOneclickStore.getState().emitShortcutCmd(action);
        return;
      }
      if (action === 'toggle-play') {
        if (s.stage === 3) {
          event.preventDefault();
          event.stopPropagation();
          useOneclickStore.getState().setComposePlaying(!s.composePlaying);
        }
        // 阶段 2 不拦截:放行给视频播放器的空格播放/暂停
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [settingsOpen]);

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary">
      <OneclickTopbar
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenTasks={() => setTasksOpen(true)}
        runningTasks={runningTasks}
      />
      <main className="layout-safe px-base py-base">
        {stage === 1 ? <StageImport /> : null}
        {stage === 2 ? <StageMark /> : null}
        {stage === 3 ? <StageCompose /> : null}
      </main>
      {/* 设置抽屉(工作台模式):Key/素材目录/模板管理/片尾库,内容自包含直连桌面桥 */}
      <SettingsDrawer workbench isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <TaskCenter isOpen={tasksOpen} onClose={() => setTasksOpen(false)} />
      {helpOpen ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-base u-overlay-in"
          data-testid="shortcut-help"
          onClick={() => setHelpOpen(false)}
        >
          <div
            ref={helpPanelRef}
            role="dialog"
            aria-modal="true"
            aria-label="快捷键帮助"
            className="relative w-full max-w-md rounded-lg border border-border-subtle bg-surface-raised p-base shadow-[var(--shadow-overlay)] u-modal-in"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key !== 'Tab') return;
              const focusables = helpPanelRef.current?.querySelectorAll<HTMLElement>(
                'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
              );
              if (!focusables || focusables.length === 0) return;
              const first = focusables[0];
              const last = focusables[focusables.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
              }
            }}
          >
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              aria-label="关闭帮助"
              data-help-close
              className="absolute right-snug top-snug flex h-7 w-7 items-center justify-center rounded-sm border border-border-subtle bg-surface-base text-text-muted transition-colors hover:border-border-strong hover:text-text-primary u-focus"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            <h3 className="text-title-sm font-semibold text-text-primary">快捷键</h3>
            <ul className="mt-snug flex flex-col gap-tight text-body-sm text-text-secondary">
              {HELP_ROWS.map(([keys, desc]) => (
                <li key={keys} className="flex items-center justify-between gap-base">
                  <kbd className="rounded-sm border border-border-subtle bg-surface-base px-micro py-micro font-mono text-micro text-text-primary">
                    {keys}
                  </kbd>
                  <span>{desc}</span>
                </li>
              ))}
            </ul>
            <p className="mt-snug text-micro text-text-muted">
              输入框聚焦时快捷键不生效;Esc 依次关闭:帮助 → 识别弹窗 → 设置。
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** 出片流程引导(空态右栏):导入 → 识别 → 导出 三步 */
const GUIDE_STEPS: [(typeof FolderOpen), string, string][] = [
  [FolderOpen, '导入素材', '拖入素材文件夹,或先体验演示工程'],
  [Sparkles, '识别与打点', 'AI 自动找出高光与钩子点'],
  [Download, '成片与导出', '勾选要保留的条,一键出剪映草稿'],
];

function WorkflowGuideCard() {
  return (
    <section aria-label="出片流程" className="u-glass rounded-xl p-base">
      <h2 className="text-title-sm font-semibold text-text-primary">出片流程 · 三步</h2>
      <ol className="mt-snug flex flex-col gap-tight">
        {GUIDE_STEPS.map(([Icon, title, desc], index) => (
          <li
            key={title}
            className="flex items-center gap-snug rounded-md border border-border-subtle/60 bg-surface-base px-snug py-tight"
          >
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-border-subtle bg-surface-elevated text-text-secondary"
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-body-sm font-medium text-text-primary">
                {index + 1}. {title}
              </span>
              <span className="text-micro text-text-muted">{desc}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 阶段 1 · 素材：左栏工程结构 + 中栏分集网格 + 右栏参数/分析，主按钮吸底 */
function StageImport() {
  const materialDir = useOneclickStore((s) => s.materialDir);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const analyzeProgress = useOneclickStore((s) => s.analyzeProgress);
  const setStage = useOneclickStore((s) => s.setStage);
  const analyzeLabel = (() => {
    if (!analyzing) return '开始分析';
    const total = analyzeProgress?.total ?? 0;
    const current = analyzeProgress?.current ?? 0;
    // 总批数已知时带「第 N/M 批」；未知(起跑第一秒)只说分析中
    return total > 0 ? `分析中 · 第 ${Math.max(current, 1)}/${total} 批` : '分析中…';
  })();
  return (
    <WorkspaceShell
      rail={<WorkspaceRail />}
      inspector={
        <>
          {materialDir === '' ? <WorkflowGuideCard /> : null}
          <ParamPanel />
        </>
      }
      footer={
        <div className="flex flex-col gap-tight">
          {analyzing ? (
            <PipelineProgress
              task={analyzeLabel}
              percent={analyzeProgress?.total ? analyzeProgress.percent : 0}
              current={analyzeProgress?.total ? analyzeProgress.current : undefined}
              total={analyzeProgress?.total || undefined}
              phase="running"
            />
          ) : null}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('muxi:analyze'))}
            disabled={!materialDir || analyzing}
            title={materialDir ? '' : '先在项目库或导入条选择素材目录'}
            className="ui-btn ui-btn--primary w-full"
          >
            {analyzeLabel}
          </button>
        </div>
      }
    >
      <MaterialGrid />
      {materialDir ? (
        <button
          type="button"
          onClick={() => setStage(2)}
          className="self-end text-caption font-medium text-brand-primary hover:underline"
        >
          已分析？直接去打点 →
        </button>
      ) : null}
    </WorkspaceShell>
  );
}

/** 阶段 2 · 打点：中栏真实播放器+时间轴，右栏=决策面板（点详情+打点质量），主按钮去成片 */
function StageMark() {
  const setStage = useOneclickStore((s) => s.setStage);
  const points = useOneclickStore((s) => s.points);
  const activeEpisode = useOneclickStore((s) => s.activeEpisode);
  const episodePoints = points.filter((p) => p.episode === activeEpisode).length;
  return (
    <WorkspaceShell
      rail={<WorkspaceRail />}
      inspector={
        <>
          <PointDetail />
          <MarkerQualityPanel />
        </>
      }
      footer={
        <button
          type="button"
          onClick={() => setStage(3)}
          disabled={episodePoints === 0}
          className="ui-btn ui-btn--primary w-full"
          title={episodePoints === 0 ? '本集至少保留 1 个点' : ''}
        >
          用这版打点去成片
        </button>
      }
    >
      <MarkerTimeline showPointDetail={false} />
    </WorkspaceShell>
  );
}

/** 阶段 3 · 成片：中栏真实预览+组合表，右栏验收独立滚动，生成条吸底 */
function StageCompose() {
  return (
    <WorkspaceShell
      rail={<WorkspaceRail />}
      inspector={<ExportPanel />}
      footer={<GenerateBar />}
    >
      <ComposePreview />
      <ComposeGrid />
    </WorkspaceShell>
  );
}
