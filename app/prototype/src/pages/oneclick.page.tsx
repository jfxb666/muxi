/**
 * 工作台（W7 驾驶舱改版）：
 * - 顶栏保留品牌/剧名/任务/设置入口；主流程升级为 CockpitFlow 流程卡（带数字与副标题）；
 * - 单一工作区按阶段切换主内容：素材(分集网格+分析) / 打点(播放器时间轴) / 成片(预览+组合表)；
 * - 右侧「控制台」随阶段变化：阶段1=参数与预估 / 阶段2=点详情+打点质量 / 阶段3=导出；
 *   吸底主操作按阶段给唯一入口（开始分析 / 用这版打点去成片 / 合成并导出草稿）。
 * 交互语义与旧三栏一致，仅信息架构重排：流程总览上移，参数/导出常驻右栏不再与引导混排。
 */
import { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, Loader2, Sparkles, X } from 'lucide-react';
// 浏览器预览/E2E 专用桌面桥 mock：必须在页面模块求值前装好（desktop 是惰性 Proxy，访问时才取 window.desktop）
import { installBrowserMock } from '../../tools/install-browser-mock.mjs';
installBrowserMock();
import { SettingsDrawer } from '@components/settings-drawer';
import { resolveShortcut } from '../utils/shortcuts';
import { OneclickTopbar } from '../components/oneclick/oneclick-topbar';
import { TaskCenter } from '../components/oneclick/task-center';
import { CockpitFlow } from '../components/oneclick/cockpit-flow';
import { useTaskStore } from '../stores/task.store';
import { MaterialGrid } from '../components/oneclick/material-grid';
import { MarkerTimeline } from '../components/oneclick/marker-timeline';
import { MarkerQualityPanel } from '../components/oneclick/marker-quality-panel';
import { ParamPanel } from '../components/oneclick/param-panel';
import { ComposeGrid } from '../components/oneclick/compose-grid';
import { ComposePreview } from '../components/oneclick/compose-preview';
import { ExportPanel } from '../components/oneclick/export-panel';
import { GenerateBar } from '../components/oneclick/generate-bar';
import { PointDetail } from '../components/oneclick/point-detail';
import { useOneclickStore } from '../stores/oneclick.store';
import { desktop } from '../desktop/bridge';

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
      <main className="layout-safe px-base pb-base pt-tight">
        {/* W7 驾驶舱流程卡:五节点带数字,任意时刻可见全流程与产出量 */}
        <div className="mb-base">
          <CockpitFlow />
        </div>
        <div className="workspace-shell">
          <main className="workspace-main flex min-w-0 flex-col gap-base">
            {stage === 1 ? <StageImport /> : null}
            {stage === 2 ? <StageMark /> : null}
            {stage === 3 ? <StageCompose /> : null}
          </main>
          <aside aria-label="当前阶段操作" className="workspace-inspector">
            <div className="workspace-inspector-body flex flex-col gap-base">
              {stage === 1 ? <ParamPanel /> : null}
              {stage === 2 ? (
                <>
                  <PointDetail />
                  <MarkerQualityPanel />
                </>
              ) : null}
              {stage === 3 ? <ExportPanel /> : null}
            </div>
            {stage === 1 ? <StageImportFooter /> : null}
            {stage === 2 ? <StageMarkFooter /> : null}
            {stage === 3 ? <GenerateBar /> : null}
          </aside>
        </div>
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

/** 阶段 1 主区:素材导入 + 分集网格(分析按钮随 MaterialGrid 内聚,不再三处入口) */
function StageImport() {
  return <MaterialGrid />;
}

/** 阶段 2 主区:视频播放器 + 时间轴打点轨(点详情移到右栏控制台) */
function StageMark() {
  return <MarkerTimeline showPointDetail={false} />;
}

/** 阶段 1 吸底主操作:分析中给进度 + 取消;完成给「去打点」(W7.1 主出口);
 *  未完成给开始分析(含未导入禁用态;全部已分析时按钮改为「去打点」直达下一阶段) */
function StageImportFooter() {
  const setStage = useOneclickStore((s) => s.setStage);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const tags = useOneclickStore((s) => s.tags);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const analyzeProgress = useOneclickStore((s) => s.analyzeProgress);
  const episodes = tags?.episodes ?? [];
  const analyzedCount = episodes.filter((e) => e.pointCount > 0).length;
  // 全部分集都有 AI 点 = 分析闭环完成,主按钮让位给「去打点」(不再悬一个无意义的「开始分析」)
  const analysisComplete = !analyzing && materialDir !== '' && episodes.length > 0 && analyzedCount === episodes.length;
  const analyzeLabel = (() => {
    if (!analyzing) return '开始分析';
    const total = analyzeProgress?.total ?? 0;
    const current = analyzeProgress?.current ?? 0;
    // 总批数已知时带「第 N/M 批」；未知(起跑第一秒)只说分析中
    return total > 0 ? `分析中 · 第 ${Math.max(current, 1)}/${total} 批` : '分析中…';
  })();
  /** 取消进行中的分析:台词预处理与 AI 识别都可能占着「分析中」,两个取消都发,主进程各自兜底 */
  const cancelAnalyze = () => {
    void desktop?.analysisCancel?.();
    void desktop?.aiAnalyzeCancel?.();
  };
  return (
    <div className="flex flex-col gap-tight">
      {analyzing ? (
        <button
          type="button"
          data-testid="analyze-cancel-footer"
          onClick={cancelAnalyze}
          className="w-full rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary u-t-hover hover:border-status-error hover:text-status-error"
        >
          取消分析
        </button>
      ) : analysisComplete ? (
        <button
          type="button"
          data-testid="goto-mark-footer"
          onClick={() => setStage(2)}
          className="ui-btn ui-btn--primary w-full"
        >
          去打点 · 进入剪辑 →
        </button>
      ) : (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('muxi:analyze'))}
          disabled={!materialDir}
          title={materialDir ? '' : '先在项目库或导入条选择素材目录'}
          className="ui-btn ui-btn--primary w-full"
        >
          {analyzeLabel}
        </button>
      )}
    </div>
  );
}

/** 阶段 2 吸底主操作:有点才能去成片 */
function StageMarkFooter() {
  const setStage = useOneclickStore((s) => s.setStage);
  const points = useOneclickStore((s) => s.points);
  // 门禁看全工程点数:成片组合跨集取点,只看当前集会误锁(其他集有点也进不去)
  const totalPoints = points.length;
  return (
    <button
      type="button"
      onClick={() => setStage(3)}
      disabled={totalPoints === 0}
      className="ui-btn ui-btn--primary w-full"
      title={totalPoints === 0 ? '至少保留 1 个标记点才能去成片' : ''}
    >
      用这版打点去成片
    </button>
  );
}

/** 阶段 3 主区:真实预览(紧凑行)+ 组合表 */
function StageCompose() {
  return (
    <>
      <ComposePreview />
      <ComposeGrid />
    </>
  );
}
