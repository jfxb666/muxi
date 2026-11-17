/**
 * Electron 渲染层入口（desktop.html）。
 * 主路径只有项目库与工作台；旧页路由统一重定向（PRD 4.2），不再加载旧页面代码。
 */
import '../core/app';
import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, motion } from 'framer-motion';

import OneclickPage from '../pages/oneclick.page';
import StartPage from '../pages/start.page';
import DashboardPage from '../pages/dashboard.page';
import { SettingsDrawer } from '@components/settings-drawer';

import { useUiMotionPresets } from '../components/ui/motion';
import { DesktopTopbar } from '../components/desktop-topbar';
import { OnboardingPanel } from '../components/onboarding/onboarding-panel';
import { SplashScreen } from './splash';
import { desktop } from './bridge';
import { useOneclickStore, type OneclickStage } from '../stores/oneclick.store';
import { Toast, pushToast } from '../components/ui/toast';
import { ErrorBoundary } from './error-boundary';

const PAGE_IDS = ['oneclick', 'start', 'dashboard'] as const;
type DesktopPageId = (typeof PAGE_IDS)[number];

const PAGE_COMPONENT: Record<DesktopPageId, React.ComponentType> = {
  oneclick: OneclickPage,
  start: StartPage,
  dashboard: DashboardPage,
};

const PAGE_LABEL: Record<DesktopPageId, string> = {
  oneclick: '工作台',
  start: '项目库',
  dashboard: '驾驶舱',
};

/**
 * 五步 stage 持久值兼容(v5):主进程 config 里存的是 1..3 三段值,
 * 按语义映射到五步 {1→1 素材, 2→3 高光, 3→4 组合};越界值钳回 1..5。
 */
const LEGACY_PERSISTED_STAGE: Record<number, OneclickStage> = { 1: 1, 2: 3, 3: 4 };
const normalizePersistedStage = (value: unknown): OneclickStage => {
  const numeric = Math.round(Number(value) || 1);
  return LEGACY_PERSISTED_STAGE[numeric] ?? (Math.min(5, Math.max(1, numeric)) as OneclickStage);
};

/** 旧页 → 工作台阶段（PRD 4.2 重定向，v5 五步语义） */
const LEGACY_STAGE: Record<string, OneclickStage> = {
  import: 1,
  understand: 3,
  cut: 4,
};

const isDesktopPageId = (value: unknown): value is DesktopPageId =>
  typeof value === 'string' && (PAGE_IDS as readonly string[]).includes(value);

const resolveTargetPage = (value: unknown): DesktopPageId | null => {
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/\.html$/, '').trim().toLowerCase();
  return isDesktopPageId(normalized) ? normalized : null;
};

interface NavigateDetail {
  page?: string;
}

function DesktopShell() {
  // 每次打开都先进入首页（项目库）：页面态恒定从 start 起。
  // 主进程「上次打开的工程」只回填工作台数据，不触发跳页（见下方启动 effect）。
  const [page, setPage] = useState<DesktopPageId>('start');
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 启动阶段：先展示 Splash（品牌 + 环境体检预取），结束再进开始页
  const [booted, setBooted] = useState(false);
  // 页面切换动效预设：prefers-reduced-motion 时自动降级为 opacity-only
  const motionPresets = useUiMotionPresets();
  // 稳定回调：避免 Splash 的 effect 因函数引用变化重跑（会重复计时/重复体检）
  const handleSplashDone = useCallback(() => setBooted(true), []);
  // 打点撤销提示通道：store 不能发 React 态，统一经 muxi:undo-toast 事件转入全局 toast
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === 'string' && detail) pushToast(detail);
    };
    window.addEventListener('muxi:undo-toast', handler);
    return () => window.removeEventListener('muxi:undo-toast', handler);
  }, []);

  // 语气化事件通道：detail = { message, tone }（error/success/info），与 undo 通道并存
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; tone?: 'info' | 'success' | 'error' }>).detail;
      if (detail && typeof detail.message === 'string' && detail.message) {
        pushToast(detail.message, detail.tone ?? 'info');
      }
    };
    window.addEventListener('muxi:toast', handler);
    return () => window.removeEventListener('muxi:toast', handler);
  }, []);

  useEffect(() => {
    // 标记「在桌面壳里」：core/navigation.ts 据此改用窗口内切换
    window.__SLICE_DESKTOP__ = true;
    // 回填上次工程数据供工作台使用，但绝不自动跳页：
    // 每次冷启动先停在首页（项目库），是否进入工作台由用户显式点击工程卡决定。
    let alive = true;
    void (async () => {
      const current = await desktop?.projectCurrent?.().catch(() => null);
      if (!alive || !current) return;
      const store = useOneclickStore.getState();
      store.loadProject(current.sourceDir, current.title);
      const stage = normalizePersistedStage(current.stage);
      store.setStage(stage);
      // 不调用 setPage：保留用户落在首页的确定性。
    })();

    const handleNavigate = (event: Event) => {
      const detail = (event as CustomEvent<NavigateDetail>).detail;
      const raw = String(detail?.page || '').replace(/\.html$/, '').trim().toLowerCase();
      if (LEGACY_STAGE[raw]) {
        useOneclickStore.getState().setStage(LEGACY_STAGE[raw]);
        setPage('oneclick');
        return;
      }
      if (raw === 'settings') {
        setSettingsOpen(true);
        return;
      }
      if (raw === 'library') {
        setPage('start');
        return;
      }
      const target = resolveTargetPage(raw);
      if (!target) {
        console.warn('[desktop] 忽略未知页面跳转:', detail?.page);
        return;
      }
      setPage((current) => (current === target ? current : target));
    };

    const openSettings = () => setSettingsOpen(true);
    window.addEventListener('muxi:open-settings', openSettings);
    window.addEventListener('slicebench:navigate', handleNavigate as EventListener);
    return () => {
      alive = false;
      window.removeEventListener('muxi:open-settings', openSettings);
      window.removeEventListener('slicebench:navigate', handleNavigate as EventListener);
      delete window.__SLICE_DESKTOP__;
    };
  }, []);

  useEffect(() => {
    const label = PAGE_LABEL[page];
    document.title = `MUXI — ${label}`;
    desktop?.setPage(page);
  }, [page]);

  const PageComponent = PAGE_COMPONENT[page];

  // 只包渲染层：setPage / slicebench:navigate 导航逻辑零改动，页间跳转淡入淡出（mode="wait" 不叠页）
  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col">
      {/* W6.3 错误边界:渲染层崩溃 → 友好恢复页(工程数据在主进程不丢,一键重载/导诊断包) */}
      <ErrorBoundary page={page}>
      {/* 顶栏只在开始页挂，且必须排在页面之前：sticky 贴顶，首屏就能看到品牌与导航 */}
      {booted && page === 'start' && (
        <DesktopTopbar current={page} onOpenSettings={() => setSettingsOpen(true)} />
      )}
      {/* Splash 与页面互斥地挂在同一个 AnimatePresence 下：splash 退出动画播完再进页面 */}
      <AnimatePresence mode="wait" initial={false}>
        {!booted ? (
          <SplashScreen key="splash" onDone={handleSplashDone} />
        ) : (
          <motion.div
            key={page}
            className="min-h-screen w-full bg-surface-base text-text-primary"
            variants={motionPresets.pageVariants}
            initial="hidden"
            animate="visible"
            exit="hidden"
          >
            <PageComponent key={page} />
          </motion.div>
        )}
      </AnimatePresence>
      </ErrorBoundary>
      {/* 首启向导：与页面无关，首次启动无 done 标记时自动展开 */}
      {booted && <OnboardingPanel />}
      <SettingsDrawer workbench isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <Toast />
    </div>
  );
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(<DesktopShell />);
} else {
  console.error('[desktop] #root 不存在，页面无法挂载');
}
