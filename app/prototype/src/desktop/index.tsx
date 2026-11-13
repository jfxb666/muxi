/**
 * Electron 渲染层入口（desktop.html）。
 * 单窗口内承载工作台与旧版六个页面：所有页面组件挂在同一棵 React 树里，
 * 页间跳转由 slicebench:navigate 事件驱动，不再加载新 HTML、不再靠 localStorage 传数据。
 */
import '../core/app';
import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, motion } from 'framer-motion';

import OneclickPage from '../pages/oneclick.page';
import StartPage from '../pages/start.page';
import ImportPage from '../pages/import.page';
import UnderstandPage from '../pages/understand.page';
import CutPage from '../pages/cut.page';
import LibraryPage from '../pages/library.page';
import SettingsPage from '../pages/settings.page';

import { useUiMotionPresets } from '../components/ui/motion';
import { DesktopTopbar } from '../components/desktop-topbar';
import { OnboardingPanel } from '../components/onboarding/onboarding-panel';
import { SplashScreen } from './splash';
import { desktop } from './bridge';
import { useOneclickStore, type OneclickStage } from '../stores/oneclick.store';

const PAGE_IDS = ['oneclick', 'start', 'import', 'understand', 'cut', 'library', 'settings'] as const;
type DesktopPageId = (typeof PAGE_IDS)[number];

const PAGE_COMPONENT: Record<DesktopPageId, React.ComponentType> = {
  oneclick: OneclickPage,
  start: StartPage,
  import: ImportPage,
  understand: UnderstandPage,
  cut: CutPage,
  library: LibraryPage,
  settings: SettingsPage,
};

const PAGE_LABEL: Record<DesktopPageId, string> = {
  oneclick: '工作台',
  start: '开始',
  import: '导入',
  understand: '理解',
  cut: '剪辑',
  library: '片尾库',
  settings: '设置',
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
  // 启动阶段：先展示 Splash（品牌 + 环境体检预取），结束再进开始页
  const [booted, setBooted] = useState(false);
  // 页面切换动效预设：prefers-reduced-motion 时自动降级为 opacity-only
  const motionPresets = useUiMotionPresets();
  // 稳定回调：避免 Splash 的 effect 因函数引用变化重跑（会重复计时/重复体检）
  const handleSplashDone = useCallback(() => setBooted(true), []);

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
      const target = resolveTargetPage(detail?.page);
      if (!target) {
        console.warn('[desktop] 忽略未知页面跳转:', detail?.page);
        return;
      }
      setPage((current) => (current === target ? current : target));
    };

    window.addEventListener('slicebench:navigate', handleNavigate as EventListener);
    return () => {
      alive = false;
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
      {booted && page === 'start' && <DesktopTopbar current={page} />}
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
    </div>
  );
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(<DesktopShell />);
} else {
  console.error('[desktop] #root 不存在，页面无法挂载');
}
