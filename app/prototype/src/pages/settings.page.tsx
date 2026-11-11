import { Info } from 'lucide-react';
import { AppTopbar } from '@components/app-topbar';
import { navigateTo } from '../core/navigation';
import { useSettingsStore } from '../stores/settings.store';
import { LayerSwitch } from '../components/settings/layer-switch';
import { NovicePanel } from '../components/settings/novice-panel';
import { DailyPanel } from '../components/settings/daily-panel';
import { ExpertPanel } from '../components/settings/expert-panel';

const LAYER_HINT: Record<string, string> = {
  novice: '只要三步：挑个预设、选好素材和输出位置，就能开始。',
  daily: '常用设置都在这一层：AI、剪映、影响出片结果的几个参数。',
  expert: '全部参数都在这一层，每一项都有白话说明。不确定的项保持默认即可。',
};

export function SettingsPage() {
  const layer = useSettingsStore((state) => state.layer);
  const setLayer = useSettingsStore((state) => state.setLayer);
  const notice = useSettingsStore((state) => state.notice);
  const clearNotice = useSettingsStore((state) => state.clearNotice);

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans antialiased select-none">
      <AppTopbar
        title="设置"
        subtitle="按你的熟悉程度分三层"
        onBack={() => navigateTo('start')}
        right={<span className="text-micro text-text-muted">只保存在这台电脑上</span>}
      />

      <main className="layout-safe flex-1 flex flex-col p-base gap-base">
        <div className="layout-content w-full flex flex-col gap-base">
          <div className="flex flex-col gap-snug">
            <LayerSwitch layer={layer} onChange={setLayer} />
            <p className="text-caption text-text-muted">{LAYER_HINT[layer]}</p>
          </div>

          {notice && (
            <div className="flex items-start gap-tight rounded-md border border-border-subtle bg-surface-raised px-snug py-tight u-fade-in">
              <Info size={14} className="mt-[2px] shrink-0 text-brand-primary" />
              <span className="flex-1 text-caption text-text-secondary leading-relaxed">{notice}</span>
              <button
                type="button"
                onClick={clearNotice}
                className="text-micro text-text-muted hover:text-text-primary transition-colors shrink-0"
              >
                知道了
              </button>
            </div>
          )}

          <div key={layer} className="u-fade-in">
            {layer === 'novice' && <NovicePanel />}
            {layer === 'daily' && <DailyPanel />}
            {layer === 'expert' && <ExpertPanel />}
          </div>

          <p className="text-micro text-text-muted pt-tight">
            这些设置只保存在本机，换电脑不会丢失原来的文件，但需要重新选一次目录。
          </p>
        </div>
      </main>
    </div>
  );
}

export default SettingsPage;
