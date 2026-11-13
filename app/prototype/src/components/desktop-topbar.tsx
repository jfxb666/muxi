/**
 * 桌面壳顶栏：品牌「幕析」+ 六页导航 + 右侧环境状态灯。
 *
 * 只挂在开始页：其余五页各自已有页头（WorkflowHeader / AppTopbar），
 * 全局挂会出现两套导航。状态灯数据来自 envCheck()，并订阅 onEnvStatus
 * 的主进程主动推送；点状态灯进设置页看逐项明细。
 */
import { useEffect, useState } from 'react';
import { useOnboardingStore } from './onboarding/onboarding.store';
import { navigateTo } from '../core/navigation';
import { desktop, type DesktopEnvCheckReport } from '../desktop/bridge';
import { StatusDot } from './ui/status-dot';

const NAV: { id: string; label: string }[] = [
  { id: 'start', label: '开始' },
  { id: 'oneclick', label: '工作台' },
  { id: 'import', label: '导入' },
  { id: 'understand', label: '理解' },
  { id: 'cut', label: '剪辑' },
  { id: 'library', label: '片尾库' },
  { id: 'settings', label: '设置' },
];

type EnvState =
  | { kind: 'loading' }
  | { kind: 'preview' }
  | { kind: 'error' }
  | { kind: 'report'; report: DesktopEnvCheckReport };

/** 只有真正会拦住生成的项才亮红；剪映版本/磁盘等提醒不改变状态灯 */
function envBlockingCount(report: DesktopEnvCheckReport) {
  return report.blocking?.length ?? report.checks.filter((c) => c.status === 'fail').length;
}

function envSentence(report: DesktopEnvCheckReport) {
  const count = envBlockingCount(report);
  return count > 0 ? `${count} 项要修` : '可以出片';
}

function NeutralDot() {
  return <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0 bg-text-muted/60" />;
}

export interface DesktopTopbarProps {
  /** 当前页 id（PAGE_IDS 之一），用于导航高亮 */
  current: string;
}

export function DesktopTopbar({ current }: DesktopTopbarProps) {
  const [env, setEnv] = useState<EnvState>({ kind: 'loading' });
  const openOnboarding = useOnboardingStore((s) => s.open);

  useEffect(() => {
    let alive = true;
    const apply = (report: DesktopEnvCheckReport) => {
      if (alive) setEnv({ kind: 'report', report });
    };

    if (!desktop?.envCheck) {
      setEnv({ kind: 'preview' });
      return () => {
        alive = false;
      };
    }

    desktop.envCheck().then(apply).catch(() => {
      if (alive) setEnv({ kind: 'error' });
    });
    const unsubscribe = desktop.onEnvStatus?.(apply);

    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);

  return (
    <header className="sticky top-0 z-30 w-full border-b border-border-subtle bg-surface-base/95 backdrop-blur select-none">
      <div className="layout-safe flex h-12 items-center justify-between gap-base px-base">
        <div className="flex items-center gap-comfortable min-w-0">
          <button
            type="button"
            onClick={() => navigateTo('start')}
            className="flex items-center gap-tight rounded-sm u-focus shrink-0"
            title="回到开始页"
          >
            <span
              aria-hidden="true"
              className="w-6 h-6 rounded-sm bg-brand-primary text-text-inverse text-caption font-bold flex items-center justify-center"
            >
              幕
            </span>
            <span className="font-semibold text-body tracking-tight text-text-primary">幕析</span>
          </button>

          <nav aria-label="主导航" className="flex items-center gap-micro min-w-0">
            {NAV.map((item) => {
              const active = item.id === current;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`px-snug py-micro rounded-sm text-caption transition-colors u-focus ${
                    active
                      ? 'bg-surface-elevated text-text-primary font-medium'
                      : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-snug shrink-0">
          <button
            type="button"
            onClick={openOnboarding}
            className="text-caption text-text-muted hover:text-text-secondary rounded-sm px-micro py-micro u-focus"
            title="重新看一遍四步引导"
          >
            引导
          </button>

          <button
            type="button"
            onClick={() => navigateTo('settings')}
            title="环境状态：点开去设置页看逐项明细"
            className="flex items-center gap-tight px-snug py-micro rounded-sm border border-border-subtle bg-surface-raised text-caption text-text-secondary hover:border-brand-primary/60 hover:text-text-primary transition-colors u-focus"
          >
            {env.kind === 'report' ? (
              <>
                <StatusDot status={envBlockingCount(env.report) > 0 ? 'fail' : 'pass'} />
                <span>{envSentence(env.report)}</span>
              </>
            ) : env.kind === 'error' ? (
              <>
                <NeutralDot />
                <span>环境状态没读到</span>
              </>
            ) : env.kind === 'preview' ? (
              <>
                <NeutralDot />
                <span>应用内显示环境状态</span>
              </>
            ) : (
              <>
                <NeutralDot />
                <span>正在准备…</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
