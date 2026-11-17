/**
 * 桌面壳顶栏（项目库专用）：品牌 + 返回项目库 + 环境状态灯 + 设置入口。
 * 旧版七项并列导航已下线（PRD 4.3）：主路径只有 项目库 → 工作台三阶段。
 */
import { useEffect, useState } from 'react';
import { Settings } from 'lucide-react';
import { useOnboardingStore } from './onboarding/onboarding.store';
import { navigateTo } from '../core/navigation';
import { desktop, type DesktopEnvCheckReport } from '../desktop/bridge';
import { StatusDot } from './ui/status-dot';

type EnvState =
  | { kind: 'loading' }
  | { kind: 'preview' }
  | { kind: 'error' }
  | { kind: 'report'; report: DesktopEnvCheckReport };

function envBlockingCount(report: DesktopEnvCheckReport) {
  return report.blocking?.length ?? report.checks.filter((c) => c.status === 'fail').length;
}

function NeutralDot() {
  return <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0 bg-text-muted/60" />;
}

export interface DesktopTopbarProps {
  current?: string;
  onOpenSettings?: () => void;
}

export function DesktopTopbar({ current: _current, onOpenSettings }: DesktopTopbarProps) {
  const [env, setEnv] = useState<EnvState>({ kind: 'loading' });
  const openOnboarding = useOnboardingStore((s) => s.open);
  const openSettings = onOpenSettings ?? (() => navigateTo('settings'));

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
      <div className="layout-safe flex h-14 items-center justify-between gap-base px-base">
        <button
          type="button"
          onClick={() => navigateTo('start')}
          className="flex items-center gap-tight rounded-sm u-focus shrink-0"
          title="回到项目库"
        >
          <span
            aria-hidden="true"
            className="w-6 h-6 rounded-sm bg-brand-primary text-text-inverse text-caption font-bold flex items-center justify-center"
          >
            幕
          </span>
          <span className="font-semibold text-body tracking-tight text-text-primary">幕析</span>
          <span className="text-caption text-text-muted">项目库</span>
        </button>

        <div className="flex items-center gap-snug shrink-0">
          <button
            type="button"
            onClick={openOnboarding}
            className="text-caption text-text-muted hover:text-text-secondary rounded-sm px-micro py-micro u-focus"
          >
            引导
          </button>
          <button
            type="button"
            onClick={openSettings}
            title="设置：Key、素材目录、模板管理、片尾库"
            aria-label="打开设置"
            className="flex items-center gap-tight px-snug py-micro rounded-sm text-caption text-text-secondary hover:text-text-primary transition-colors u-focus"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            设置
          </button>
          <button
            type="button"
            onClick={openSettings}
            title="环境状态：点开去设置页看逐项明细"
            className="flex items-center gap-tight px-snug py-micro rounded-sm border border-border-subtle bg-surface-raised text-caption text-text-secondary hover:border-brand-primary/60 hover:text-text-primary transition-colors u-focus"
          >
            {env.kind === 'report' ? (
              <>
                <StatusDot status={envBlockingCount(env.report) > 0 ? 'fail' : 'pass'} />
                <span>{envBlockingCount(env.report) > 0 ? `${envBlockingCount(env.report)} 项要修` : '可以出片'}</span>
              </>
            ) : (
              <>
                <NeutralDot />
                <span>{env.kind === 'error' ? '环境状态没读到' : env.kind === 'preview' ? '应用内显示环境状态' : '正在准备…'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
