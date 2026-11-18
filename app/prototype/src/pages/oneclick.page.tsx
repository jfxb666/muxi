/**
 * 工作台（v5 五步版）：
 * - 顶栏保留品牌/剧名/任务/设置入口；主流程为吸顶五步步骤轨（WorkflowStepsbar，唯一进度表达）；
 * - 单一工作区按五步切换主内容：①素材(分集网格) / ②AI 识别 / ③高光(播放器时间轴) / ④组合(预览+组合表) / ⑤导出；
 * - 右侧「控制台」随步骤变化：①工程摘要 / ②本地识别信息 / ③点详情+打点质量 / ④组合策略参数 / ⑤导出摘要；
 *   吸底主操作按步骤给唯一入口，门禁矩阵见 prototype-v5/设计说明书 §4.1。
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
import { WorkflowStepsbar } from '../components/oneclick/workflow-stepsbar';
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
import { RecognizeStep } from '../components/oneclick/recognize-step';
import { EmptyState } from '../components/ui/empty-state';
import { SectionCard, HintLine } from '../components/settings/help';
import { useOneclickStore } from '../stores/oneclick.store';
import { desktop } from '../desktop/bridge';

/** 快捷键帮助清单(? 键开关) */
const HELP_ROWS: [string, string][] = [
  ['1 – 5', '切换步骤(需已导入素材)'],
  ['Space', '步骤 3 播放/暂停 · 步骤 4 组合预览模拟播放'],
  ['H', '在播放头添加高光点'],
  ['K', '在播放头添加钩子点'],
  ['Delete / Backspace', '删除选中的点'],
  ['Ctrl+Z', '撤销上一次打点改动 / 组合排序或移除'],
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
          modalOpen: s.helpOpen || settingsOpen || tasksOpen,
          stage: s.stage,
          stageUnlocked: s.materialDir !== '',
          generating: s.analyzing || s.runPhase === 'running',
        },
      );
      if (!action) return;
      if (action === 'close-overlay') {
        event.preventDefault();
        event.stopPropagation();
        // 关最上层弹层:任务中心 > 设置抽屉 > 帮助(与打开频率相反序,一次只关一层)
        if (tasksOpen) setTasksOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (s.helpOpen) useOneclickStore.getState().setHelpOpen(false);
        return;
      }
      if (action === 'help') {
        event.preventDefault();
        event.stopPropagation();
        useOneclickStore.getState().setHelpOpen(!s.helpOpen);
        return;
      }
      if (action.startsWith('stage-')) {
        event.preventDefault();
        event.stopPropagation();
        useOneclickStore.getState().setStage(Number(action.slice(6)) as 1 | 2 | 3 | 4 | 5);
        return;
      }
      if (action === 'undo') {
        event.preventDefault();
        event.stopPropagation();
        if (s.stage === 3) {
          // 步骤 3 撤销最近一次打点改动（store 撤销栈，含新增/修改/删除）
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
        if (s.stage === 4) {
          event.preventDefault();
          event.stopPropagation();
          useOneclickStore.getState().setComposePlaying(!s.composePlaying);
        }
        // 步骤 3 不拦截:放行给视频播放器的空格播放/暂停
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
        {/* v5 吸顶五步步骤轨:唯一进度表达,自由跳步 */}
        <WorkflowStepsbar />
        <div className="workspace-shell">
          <main className="workspace-main flex min-w-0 flex-col gap-base">
            {stage === 1 ? <StageImport /> : null}
            {stage === 2 ? <RecognizeStep /> : null}
            {stage === 3 ? <StageMark /> : null}
            {stage === 4 ? <StageCompose /> : null}
            {stage === 5 ? <StageExport /> : null}
          </main>
          <aside aria-label="当前步骤操作" className="workspace-inspector">
            <div className="workspace-inspector-body flex flex-col gap-base">
              {stage === 1 ? <ImportSummaryAside /> : null}
              {stage === 2 ? <RecognizeAside /> : null}
              {stage === 3 ? (
                <>
                  <PointDetail />
                  <MarkerQualityPanel />
                </>
              ) : null}
              {stage === 4 ? <ParamPanel /> : null}
              {stage === 5 ? <ExportSummaryAside /> : null}
            </div>
            {stage === 1 ? <StageImportFooter /> : null}
            {stage === 2 ? <RecognizeFooter /> : null}
            {stage === 3 ? <StageMarkFooter /> : null}
            {stage === 4 ? <StageComposeFooter /> : null}
            {stage === 5 ? <GenerateBar /> : null}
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
              输入框聚焦时快捷键不生效;Esc 依次关闭:帮助 → 设置。
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** 步骤 1 主区:素材导入 + 分集网格(导入与增删查内聚) */
function StageImport() {
  return <MaterialGrid />;
}

/** 步骤 3 主区:视频播放器 + 时间轴打点轨(点详情移到右栏控制台) */
function StageMark() {
  return <MarkerTimeline showPointDetail={false} />;
}

/** 步骤 1 右栏:工程信息摘要 + 识别预期(参数归位:组合策略在④,此处不出现) */
function ImportSummaryAside() {
  const projectName = useOneclickStore((s) => s.projectName);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const tags = useOneclickStore((s) => s.tags);
  const episodes = tags?.episodes ?? [];
  return (
    <>
      <SectionCard title="工程信息" desc="工程级规则(剧名/画布/模板)在设置抽屉维护。">
        <ul className="flex flex-col gap-micro text-caption text-text-secondary">
          <li className="flex items-center justify-between gap-snug">
            <span>剧名</span>
            <span className="max-w-[20ch] truncate text-text-primary" title={projectName}>
              {projectName || '—'}
            </span>
          </li>
          <li className="flex items-center justify-between gap-snug">
            <span>分集</span>
            <span className="u-num text-text-primary">{episodes.length > 0 ? `${episodes.length} 集` : '—'}</span>
          </li>
          <li className="flex flex-col gap-micro">
            <span>素材目录</span>
            <span className="break-all font-mono text-micro text-text-muted" title={materialDir}>
              {materialDir || '—'}
            </span>
          </li>
        </ul>
        <button
          type="button"
          className="ui-btn ui-btn--secondary mt-tight w-full"
          onClick={() => window.dispatchEvent(new Event('muxi:open-settings'))}
        >
          工程设置
        </button>
      </SectionCard>
      <SectionCard title="识别预期" desc="下一步做什么、会得到什么。">
        <HintLine>
          进入「AI 识别」后,按整季识别高光点/钩子点并生成旁白;已识别的分集自动跳过,不重复处理。
        </HintLine>
      </SectionCard>
    </>
  );
}

/** 步骤 2 右栏:本地识别信息卡(无调用费用的口径照实说,不造数据) */
function RecognizeAside() {
  const analyzeResult = useOneclickStore((s) => s.analyzeResult);
  const cached = analyzeResult?.batchesCached ?? 0;
  return (
    <SectionCard title="本地识别" desc="识别在本机/自有 Key 上完成。">
      <ul className="flex flex-col gap-micro text-caption text-text-secondary">
        <li>命中缓存的批次 0 次调用;未命中批次每批 1 次模型调用(自有 Key 额度)。</li>
        <li>本地规则模式 0 次调用、0 消耗。</li>
        {analyzeResult?.ok ? (
          <li className="u-num text-text-primary">
            上次识别:缓存复用 {cached} 批{analyzeResult.used ? ` + 模型调用 ${analyzeResult.batchesCalled ?? 0} 次` : '(本地规则)'}
          </li>
        ) : null}
      </ul>
    </SectionCard>
  );
}

/** 步骤 5 右栏:导出摘要卡(确认前最后看一眼) */
function ExportSummaryAside() {
  const estimate = useOneclickStore((s) => s.estimate);
  const selection = useOneclickStore((s) => s.selection);
  const exportName = useOneclickStore((s) => s.exportName);
  const projectName = useOneclickStore((s) => s.projectName);
  const total = estimate?.combos.length ?? 0;
  return (
    <SectionCard title="导出摘要" desc="确认前最后看一眼。">
      <ul className="flex flex-col gap-micro text-caption text-text-secondary">
        <li className="flex items-center justify-between gap-snug">
          <span>组合</span>
          <span className="u-num text-text-primary">
            共 {total} 条{selection.length > 0 ? ` · 已选 ${selection.length} 条` : ''}
          </span>
        </li>
        <li className="flex items-center justify-between gap-snug">
          <span>命名预览</span>
          <span className="max-w-[20ch] truncate text-text-primary" title={exportName || projectName}>
            {exportName || projectName || '—'}
          </span>
        </li>
      </ul>
      <HintLine tone={selection.length > 0 ? 'ok' : 'warn'}>
        {selection.length > 0 ? '已选组合将进入导出队列。' : '尚未勾选组合:回组合预览勾选后再来导出。'}
      </HintLine>
    </SectionCard>
  );
}

/** 步骤 1 吸底主操作:进入②识别(未导入禁用+原因);识别进行中给「查看识别进度」直达② */
function StageImportFooter() {
  const setStage = useOneclickStore((s) => s.setStage);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const analyzing = useOneclickStore((s) => s.analyzing);
  if (analyzing) {
    return (
      <button
        type="button"
        data-testid="analyze-progress-footer"
        onClick={() => setStage(2)}
        className="ui-btn ui-btn--primary w-full"
      >
        识别进行中 · 查看进度 →
      </button>
    );
  }
  return (
    <button
      type="button"
      data-testid="goto-recognize-footer"
      onClick={() => setStage(2)}
      disabled={!materialDir}
      title={materialDir ? '' : '请先导入素材'}
      className="ui-btn ui-btn--primary w-full"
    >
      开始 AI 识别 →
    </button>
  );
}

/** 步骤 2 吸底主操作:开始识别(复用 muxi:analyze 统一入口);演示集/识别中按态切换 */
function RecognizeFooter() {
  const demoId = useOneclickStore((s) => s.demoId);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const setStage = useOneclickStore((s) => s.setStage);
  if (demoId) {
    return (
      <button type="button" onClick={() => setStage(3)} className="ui-btn ui-btn--primary w-full">
        去高光预览(演示) →
      </button>
    );
  }
  if (analyzing) {
    // 识别中禁用主按钮,避免重复发起(闭环由 runAnalyzeFlow 统一把守)
    return (
      <button
        type="button"
        disabled
        className="ui-btn ui-btn--primary w-full"
        title="识别进行中,完成后自动进入高光预览"
      >
        识别中…
      </button>
    );
  }
  return (
    <button
      type="button"
      data-testid="start-recognize-footer"
      onClick={() => window.dispatchEvent(new Event('muxi:analyze'))}
      disabled={!materialDir}
      title={materialDir ? '' : '请先在步骤 1 导入素材'}
      className="ui-btn ui-btn--primary w-full"
    >
      开始识别
    </button>
  );
}

/** 步骤 3 吸底主操作:有点才能去组合(门禁看全工程点数,组合跨集取点) */
function StageMarkFooter() {
  const setStage = useOneclickStore((s) => s.setStage);
  const points = useOneclickStore((s) => s.points);
  const totalPoints = points.length;
  return (
    <button
      type="button"
      onClick={() => setStage(4)}
      disabled={totalPoints === 0}
      className="ui-btn ui-btn--primary w-full"
      title={totalPoints === 0 ? '至少保留 1 个标记点才能去组合' : ''}
    >
      用这版打点去组合
    </button>
  );
}

/** 步骤 4 吸底主操作:有组合结果才能去导出 */
function StageComposeFooter() {
  const setStage = useOneclickStore((s) => s.setStage);
  const estimate = useOneclickStore((s) => s.estimate);
  const comboCount = estimate?.combos.length ?? 0;
  return (
    <button
      type="button"
      onClick={() => setStage(5)}
      disabled={comboCount === 0}
      className="ui-btn ui-btn--primary w-full"
      title={comboCount === 0 ? '暂无组合结果:先回到高光预览打点,或调整策略生成组合' : ''}
    >
      去导出 →
    </button>
  );
}

/** 步骤 4 主区:真实预览(紧凑行)+ 组合表;无点时空态回③(§4.1 门禁矩阵) */
function StageCompose() {
  const points = useOneclickStore((s) => s.points);
  const tags = useOneclickStore((s) => s.tags);
  const setStage = useOneclickStore((s) => s.setStage);
  // store.points 由③的 getAiPoints effect 载入;直接跳④时可能还没载入,
  // 以 tags 的已识别集兜底,避免对已识别工程误报"还没有打点"
  const hasRecognized = (tags?.episodes ?? []).some((e) => ((e as { pointCount?: number }).pointCount ?? 0) > 0);
  if (points.length === 0 && !hasRecognized) {
    return (
      <EmptyState
        title="还没有打点"
        description="组合由高光点与钩子点推导而来:先回高光预览打点,或运行 AI 识别生成候选点。"
        action={
          <button type="button" className="ui-btn ui-btn--secondary" onClick={() => setStage(3)}>
            回高光预览
          </button>
        }
      />
    );
  }
  return (
    <>
      <ComposePreview />
      <ComposeGrid />
    </>
  );
}

/** 步骤 5 主区:导出设置(手风琴);无组合结果时空态回④ */
function StageExport() {
  const estimate = useOneclickStore((s) => s.estimate);
  const setStage = useOneclickStore((s) => s.setStage);
  if ((estimate?.combos.length ?? 0) === 0) {
    return (
      <EmptyState
        title="还没有组合结果"
        description="导出队列由组合结果勾选而来:回组合预览确认策略与勾选,再来导出。"
        action={
          <button type="button" className="ui-btn ui-btn--secondary" onClick={() => setStage(4)}>
            回组合预览
          </button>
        }
      />
    );
  }
  return <ExportPanel />;
}
