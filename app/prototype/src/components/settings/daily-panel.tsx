import { Loader2 } from 'lucide-react';
import { useSettingsStore } from '../../stores/settings.store';
import { AiServicePanel } from './ai-service-panel';
import { EnvHealthCard } from './env-health-card';
import { HintLine, SectionCard } from './help';
import { ParamField, useProjectConfig } from './project-config';
import { TemplateSection } from './template-card';

/** 只要影响出片结果的几项，其余留给「高级」 */
const DAILY_PARAM_KEYS = ['customQuantity', 'minTotal', 'maxTotal', 'headRangeEpisodes'];

/** 常用层：环境体检 + AI + 剪映相关 + 少数会影响成片的参数 */
export function DailyPanel() {
  const jianyingVersion = useSettingsStore((state) => state.jianyingVersion);
  const setJianyingVersion = useSettingsStore((state) => state.setJianyingVersion);
  const endingAllocation = useSettingsStore((state) => state.endingAllocation);
  const setEndingAllocation = useSettingsStore((state) => state.setEndingAllocation);
  const draftNamePattern = useSettingsStore((state) => state.draftNamePattern);
  const setDraftNamePattern = useSettingsStore((state) => state.setDraftNamePattern);
  const api = useProjectConfig();

  const schema = api.data?.schema ?? [];
  const config = api.data?.config ?? {};
  const dailyItems = DAILY_PARAM_KEYS.map((key) => schema.find((item) => item.key === key)).filter(
    (item): item is NonNullable<typeof item> => Boolean(item),
  );

  return (
    <div className="flex flex-col gap-base">
      <EnvHealthCard />

      <AiServicePanel api={api} />

      <TemplateSection />

      <SectionCard title="剪映" desc="只跟你装的剪映和草稿长什么样有关，不涉及出片内容。">
        <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-tight">
          <span className="text-caption text-text-secondary">装的是哪一个剪映</span>
          <div className="ui-segment self-start">
            <button type="button" aria-pressed={jianyingVersion === 'pro'} onClick={() => setJianyingVersion('pro')}>
              国内版（剪映专业版）
            </button>
            <button type="button" aria-pressed={jianyingVersion === 'capcut'} onClick={() => setJianyingVersion('capcut')}>
              CapCut（国际版）
            </button>
          </div>
          <HintLine>按电脑上实际装的那个选。选错了建稿会失败，改成另一个就好。</HintLine>
        </div>

        <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-tight">
          <span className="text-caption text-text-secondary">片尾怎么分到每条成片</span>
          <div className="ui-segment self-start">
            <button type="button" aria-pressed={endingAllocation === 'auto'} onClick={() => setEndingAllocation('auto')}>
              自动均分
            </button>
            <button type="button" aria-pressed={endingAllocation === 'manual'} onClick={() => setEndingAllocation('manual')}>
              手动指定
            </button>
          </div>
          <HintLine>
            {endingAllocation === 'auto'
              ? '按片尾段数平均分给各条成片，除不尽时前面几条多拿一段，同一条里不会放同一段片尾。'
              : '应用不自动分配，需要你在剪辑屏逐条挑片尾。'}
          </HintLine>
        </div>

        <label className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-tight">
          <span className="text-caption text-text-secondary">草稿在剪映里叫什么</span>
          <input
            type="text"
            defaultValue={draftNamePattern}
            onBlur={(event) => setDraftNamePattern(event.target.value.trim() || '短剧切片_{date}_v{n}')}
            onKeyDown={(event) => {
              if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
            }}
            className="ui-field"
          />
          <HintLine>{'{date} 换成年月日，{drama} 换成剧名，{n} 换成第几条。一个项目一批草稿，名字不会撞。'}</HintLine>
        </label>
      </SectionCard>

      <SectionCard title="出片结果相关" desc="这几项最直接决定出多少条、每条多长，改完下一次生成就生效。">
        {api.loading && (
          <span className="flex items-center gap-tight text-caption text-text-muted">
            <Loader2 size={14} className="animate-spin" />
            正在读取现在的设置…
          </span>
        )}
        {!api.loading && dailyItems.length === 0 && <HintLine>浏览器预览里读不到参数，请在桌面应用内查看。</HintLine>}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-tight">
          {dailyItems.map((item) => (
            <ParamField
              key={item.key}
              item={item}
              value={config[item.key]}
              disabled={!api.ready || api.busy}
              onCommit={(next) => void api.commit({ [item.key]: next }, item.label)}
            />
          ))}
        </div>
        {api.status.kind !== 'idle' && (
          <p className={'text-micro ' + (api.status.kind === 'ok' ? 'text-status-success' : 'text-status-error')}>
            {api.status.text}
          </p>
        )}
        <HintLine>完整参数（旁白、画幅、时长上限之外的高级项）都在「高级」里，默认值一般不用动。</HintLine>
      </SectionCard>
    </div>
  );
}
