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
import { SettingsDrawer } from '@components/settings-drawer';

import { useUiMotionPresets } from '../components/ui/motion';
import { DesktopTopbar } from '../components/desktop-topbar';
import { OnboardingPanel } from '../components/onboarding/onboarding-panel';
import { SplashScreen } from './splash';
import { desktop } from './bridge';
import { useOneclickStore, type OneclickStage } from '../stores/oneclick.store';

const PAGE_IDS = ['oneclick', 'start'] as const;
type DesktopPageId = (typeof PAGE_IDS)[number];

const PAGE_COMPONENT: Record<DesktopPageId, React.ComponentType> = {
  oneclick: OneclickPage,
  start: StartPage,
};

const PAGE_LABEL: Record<DesktopPageId, string> = {
  oneclick: '工作台',
  start: '项目库',
};

/** 旧页 → 工作台阶段（PRD 4.2 重定向） */
const LEGACY_STAGE: Record<string, OneclickStage> = {
  import: 1,
  understand: 2,
  cut: 3,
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
  // 默认落在项目库；主进程有「上次打开的工程」时自动恢复进工作台（PRD G5）
  const [page, setPage] = useState<DesktopPageId>('start');
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 启动阶段：先展示 Splash（品牌 + 环境体检预取），结束再进开始页
  const [booted, setBooted] = useState(false);
  // 页面切换动效预设：prefers-reduced-motion 时自动降级为 opacity-only
  const motionPresets = useUiMotionPresets();
  // 稳定回调：避免 Splash 的 effect 因函数引用变化重跑（会重复计时/重复体检）
  const handleSplashDone = useCallback(() => setBooted(true), []);
  // 打点撤销提示通道：store 不能发 React 态，统一经 muxi:undo-toast 事件到这里展示
  const [undoToast, setUndoToast] = useState('');

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === 'string' && detail) setUndoToast(detail);
    };
    window.addEventListener('muxi:undo-toast', handler);
    return () => window.removeEventListener('muxi:undo-toast', handler);
  }, []);

  useEffect(() => {
    if (!undoToast) return undefined;
    const timer = window.setTimeout(() => setUndoToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [undoToast]);

  useEffect(() => {
    // 标记「在桌面壳里」：core/navigation.ts 据此改用窗口内切换
    window.__SLICE_DESKTOP__ = true;
    // 恢复上次工程：主进程注册表里有 currentId 就回填工作台标识与阶段
    let alive = true;
    void (async () => {
      const current = await desktop?.projectCurrent?.().catch(() => null);
      if (!alive || !current) return;
      const store = useOneclickStore.getState();
      store.loadProject(current.sourceDir, current.title);
      const stage = Math.min(3, Math.max(1, Number(current.stage) || 1)) as OneclickStage;
      store.setStage(stage);
      setPage('oneclick');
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
      {/* 首启向导：与页面无关，首次启动无 done 标记时自动展开 */}
      {booted && <OnboardingPanel />}
      <SettingsDrawer workbench isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
      {undoToast ? (
        <div
          role="status"
          data-testid="undo-toast"
          className="fixed bottom-loose left-1/2 z-[65] -translate-x-1/2 rounded-md border border-border-subtle bg-surface-elevated px-snug py-tight text-body-sm text-text-primary shadow-[var(--shadow-overlay)] u-toast-in"
        >
          {undoToast}
        </div>
      ) : null}
    </div>
  );
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(<DesktopShell />);
} else {
  console.error('[desktop] #root 不存在，页面无法挂载');
}
