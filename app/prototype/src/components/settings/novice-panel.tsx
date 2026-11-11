import { useState } from 'react';
import { Check, FolderOpen, Sparkles } from 'lucide-react';
import { useSettingsStore } from '../../stores/settings.store';
import { HintLine, SectionCard } from './help';
import { useProjectConfig } from './project-config';

const PRESETS: { name: string; label: string; desc: string; detail: string }[] = [
  {
    name: 'default',
    label: '默认',
    desc: '大多数剧集直接用这个',
    detail: '开头结尾的搭配按推荐比例来，条数和完整度都不吃亏。第一次用选它。',
  },
  {
    name: 'count',
    label: '数量优先',
    desc: '同样素材，多出几条',
    detail: '让同一个开头多配几种后文，条数更多，单条会更短、重复度略高。',
  },
  {
    name: 'rich',
    label: '丰富度优先',
    desc: '每条更完整、更像正片',
    detail: '每条都留出完整的前因后果，条数少一些，但更像成片。',
  },
];

/** 新手层：只留「选一个预设 + 指好三个文件夹」，其余全部收起 */
export function NovicePanel() {
  const materialPath = useSettingsStore((state) => state.materialPath);
  const endingPath = useSettingsStore((state) => state.endingPath);
  const outputDir = useSettingsStore((state) => state.outputDir);
  const writeCheck = useSettingsStore((state) => state.writeCheck);
  const browsePath = useSettingsStore((state) => state.browsePath);
  const api = useProjectConfig();
  const [activePreset, setActivePreset] = useState('');

  const paths = [
    {
      label: '素材目录',
      hint: '放剧集文件的地方，应用会自己数出有几集。',
      value: materialPath,
    },
    {
      label: '片尾目录',
      hint: '放片尾素材的地方；不想加片尾就先空着。',
      value: endingPath,
    },
    {
      label: '草稿输出目录',
      hint: '生成的剪映草稿存到这里，需要能写入。',
      value: outputDir,
    },
  ];

  return (
    <div className="flex flex-col gap-base">
      <SectionCard
        title="先选出片风格"
        desc="三个风格都调好了。选一个就能开始，之后随时能换。"
        actions={
          <span className="flex items-center gap-tight text-micro text-text-muted">
            <Sparkles size={13} className="text-brand-primary" />
            {api.loading ? '正在读取…' : activePreset ? '已选好' : '还没选'}
          </span>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-tight">
          {PRESETS.map((preset) => {
            const active = activePreset === preset.name;
            return (
              <button
                key={preset.name}
                type="button"
                aria-pressed={active}
                disabled={!api.ready || api.busy}
                onClick={() => {
                  setActivePreset(preset.name);
                  void api.usePreset(preset.name, preset.label);
                }}
                className={
                  'text-left rounded-md border px-snug py-snug flex flex-col gap-micro transition-colors u-press ' +
                  (active
                    ? 'border-brand-primary bg-brand-primary/10'
                    : 'border-border-subtle bg-surface-base hover:border-border-strong')
                }
              >
                <span className="flex items-center gap-tight">
                  <span className={'text-caption font-semibold ' + (active ? 'text-text-primary' : 'text-text-secondary')}>
                    {preset.label}
                  </span>
                  {active && <Check size={14} className="text-brand-primary" />}
                </span>
                <span className="text-micro text-text-secondary">{preset.desc}</span>
                <span className="text-micro text-text-muted leading-relaxed">{preset.detail}</span>
              </button>
            );
          })}
        </div>
        <HintLine>
          {api.ready
            ? '选完会马上保存，下一次生成就按这个风格走。想细调可以去「常用」或「高级」。'
            : '浏览器预览里没法保存预设，请在桌面应用内选择。'}
        </HintLine>
        {api.status.kind !== 'idle' && (
          <p className={'text-micro ' + (api.status.kind === 'ok' ? 'text-status-success' : 'text-status-error')}>
            {api.status.text}
          </p>
        )}
      </SectionCard>

      <SectionCard title="指好三个文件夹" desc="这三件事指好就能出片。其他设置不用管，默认值都是调好的。">
        <div className="flex flex-col gap-tight">
          {paths.map((item) => (
            <div
              key={item.label}
              className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex flex-wrap items-center gap-tight"
            >
              <div className="flex-1 min-w-[220px] flex flex-col gap-micro">
                <span className="text-caption text-text-primary">{item.label}</span>
                <span
                  className={'text-micro font-mono break-all ' + (item.value ? 'text-text-secondary' : 'text-text-muted')}
                >
                  {item.value || '还没选'}
                </span>
                <span className="text-micro text-text-muted leading-relaxed">{item.hint}</span>
              </div>
              <button
                type="button"
                onClick={() => browsePath(item.label, item.value)}
                className="ui-btn ui-btn--secondary shrink-0"
              >
                <FolderOpen size={14} />
                选目录
              </button>
            </div>
          ))}
        </div>
        {writeCheck === 'error' && <HintLine tone="error">草稿输出目录现在没法写入，换一个自己建的文件夹就好。</HintLine>}
        {writeCheck === 'ok' && <HintLine tone="ok">草稿输出目录可以写入。</HintLine>}
        <HintLine>选目录时会顺便记进本机配置，下次打开还在。素材和片尾只读不写，不会动你的原文件。</HintLine>
      </SectionCard>
    </div>
  );
}
