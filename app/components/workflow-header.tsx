import React from 'react';
import { Settings, Play, CheckCircle2, AlertTriangle, AlertCircle, ChevronRight, ArrowLeft } from 'lucide-react';
import { DemoStateMode } from '../prototype/src/stores/app.store';

interface WorkflowHeaderProps {
  currentStep: 1 | 2 | 3;
  demoState: DemoStateMode;
  onStepChange: (step: 1 | 2 | 3) => void;
  onDemoStateChange: (state: DemoStateMode) => void;
  onOpenSettings: () => void;
  /** 传入时才渲染「开始页」返回按钮 */
  onBackToStart?: () => void;
  /** 传入时，点击「返回开始页」会先调用此回调；回调内可自行决定是否真正离开 */
  confirmLeave?: () => void;
}

export function WorkflowHeader({
  currentStep,
  demoState,
  onStepChange,
  onDemoStateChange,
  onOpenSettings,
  onBackToStart,
  confirmLeave,
}: WorkflowHeaderProps) {
  const steps = [
    { num: 1, label: '导入' },
    { num: 2, label: '理解' },
    { num: 3, label: '剪辑' },
  ];

  const demoModes: { key: DemoStateMode; label: string }[] = [
    { key: 'normal', label: '正常态' },
    { key: 'loading', label: '加载态' },
    { key: 'partial', label: '部分成功' },
    { key: 'error', label: '报错态' },
    { key: 'modal', label: '确认弹窗' },
  ];

  return (
    <header className="w-full bg-surface-base border-b border-border-subtle px-base py-tight select-none">
      <div className="layout-safe flex items-center justify-between gap-base">
        {/* Left: App title and subtle version badge */}
        <div className="flex items-center gap-tight shrink-0">
          {onBackToStart && (
            <button
              type="button"
              onClick={() => {
                if (confirmLeave) {
                  confirmLeave();
                } else {
                  onBackToStart?.();
                }
              }}
              className="flex items-center gap-micro px-snug py-micro rounded-md text-caption text-text-muted hover:text-brand-primary hover:bg-surface-elevated border border-transparent hover:border-border-subtle transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>返回开始页</span>
            </button>
          )}
          <div className="w-6 h-6 rounded-md bg-brand-primary flex items-center justify-center text-text-inverse font-bold text-caption shadow-sm">
            短
          </div>
          <span className="font-semibold text-body text-text-primary tracking-tight">
            短剧切片工具
          </span>
          <span className="text-caption text-text-muted px-micro py-micro bg-surface-raised rounded border border-border-subtle font-mono">
            桌面版 v1.4.0
          </span>
        </div>

        {/* Center: 3-step progress bar */}
        <div className="flex items-center gap-tight bg-surface-raised px-base py-tight rounded-lg border border-border-subtle shadow-inner">
          <span className="text-caption text-text-muted font-medium mr-micro">步骤进度</span>
          {steps.map((st, idx) => {
            const isActive = currentStep === st.num;
            const isPassed = currentStep > st.num;
            return (
              <React.Fragment key={st.num}>
                {idx > 0 && (
                  <div
                    className={`w-6 h-[2px] transition-colors ${
                      isPassed ? 'bg-brand-primary' : 'bg-border-subtle'
                    }`}
                  />
                )}
                <button
                  type="button"
                  onClick={() => onStepChange(st.num as 1 | 2 | 3)}
                  className={`u-t-hover flex items-center gap-tight px-snug py-micro rounded-md text-caption font-medium ${
                    isActive
                      ? 'bg-brand-primary text-text-inverse font-semibold shadow-sm'
                      : isPassed
                      ? 'bg-surface-elevated text-text-primary hover:text-brand-primary'
                      : 'text-text-muted hover:text-text-secondary hover:bg-surface-elevated'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-micro font-bold ${
                      isActive
                        ? 'bg-text-inverse text-brand-primary'
                        : isPassed
                        ? 'bg-brand-primary text-text-inverse'
                        : 'bg-surface-base text-text-muted border border-border-subtle'
                    }`}
                  >
                    {isPassed ? '✓' : st.num}
                  </span>
                  <span>{st.label}</span>
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {/* Right: Demo state tabs & Settings cog */}
        <div className="flex items-center gap-snug shrink-0">
          {/* Demo state tabs switch */}
          <div className="ui-segment">
            {demoModes.map((dm) => (
              <button
                key={dm.key}
                type="button"
                onClick={() => onDemoStateChange(dm.key)}
                aria-pressed={demoState === dm.key}
              >
                {dm.label}
              </button>
            ))}
          </div>

          {/* Settings button */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-8 h-8 rounded-md bg-surface-raised hover:bg-surface-elevated text-text-secondary hover:text-text-primary border border-border-subtle flex items-center justify-center transition-colors active:scale-[0.96]"
            title="打开设置抽屉"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
