import { Lightbulb, SlidersHorizontal, Wrench } from 'lucide-react';
import type { SettingsLayer } from '../../stores/settings.store';

const LAYERS: { id: SettingsLayer; title: string; desc: string; icon: typeof Lightbulb }[] = [
  { id: 'novice', title: '新手', desc: '选个预设、指好三个文件夹，就能出片', icon: Lightbulb },
  { id: 'daily', title: '常用', desc: 'AI、剪映和几个会影响成片的设置', icon: SlidersHorizontal },
  { id: 'expert', title: '高级', desc: '全部技术参数，改了马上生效', icon: Wrench },
];

/** 三层切换：默认新手层，选择会记住 */
export function LayerSwitch({ layer, onChange }: { layer: SettingsLayer; onChange: (next: SettingsLayer) => void }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-tight" role="tablist" aria-label="设置层次">
      {LAYERS.map((item) => {
        const active = layer === item.id;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={
              'text-left rounded-md border px-snug py-tight flex flex-col gap-micro transition-colors u-press ' +
              (active
                ? 'border-brand-primary bg-brand-primary/10'
                : 'border-border-subtle bg-surface-raised hover:border-border-strong')
            }
          >
            <span className="flex items-center gap-tight">
              <Icon size={15} className={active ? 'text-brand-primary' : 'text-text-muted'} strokeWidth={1.9} />
              <span className={'text-caption font-medium ' + (active ? 'text-text-primary' : 'text-text-secondary')}>
                {item.title}
              </span>
              {active && <span className="text-micro text-brand-primary">当前</span>}
            </span>
            <span className="text-micro text-text-muted leading-relaxed">{item.desc}</span>
          </button>
        );
      })}
    </div>
  );
}
