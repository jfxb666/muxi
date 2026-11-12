/**
 * U3 右栏:工程规则参数投影(F4)。
 * 白名单键改动只进 paramOverrides → comboEstimate({overrides}) 150ms 防抖实时预估,不落盘;
 * preferMode 不参与 build_combos,变更须先 setProjectConfig 落盘再重算(控件旁标「保存后生效」);
 * 「保存全部修改」是白名单键唯一的显式落盘路径。
 */
import { useEffect, useMemo } from 'react';
import { desktop, type ProjectParamSchemaItem } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { debouncedEstimate, filterOverrides, maxModeDisablesCount } from '../../utils/oneclick-estimate';
import { HintLine, SectionCard } from '../settings/help';
import { ParamField, useProjectConfig, type ProjectConfigApi } from '../settings/project-config';
import { AiConfigModal } from './ai-config-modal';
import { StylePresetCards } from './style-preset-cards';
import { EstimateBar } from './estimate-bar';
import { EmptyState } from '../ui/empty-state';

/** 右栏分组(计划 §12);minTotal/maxTotal 按计划单列「每条时长」 */
const GROUPS: { title: string; desc?: string; keys: string[]; hint?: string }[] = [
  { title: '每条时长', desc: '拉拽条 0–10 分钟,常用 2–8 分钟', keys: ['minTotal', 'maxTotal'] },
  {
    title: '片头设置',
    desc: '只约束片头起点落在前 N 集,结尾全剧自由',
    keys: ['headRangeEpisodes', 'headSharePct', 'openPerHead'],
  },
  {
    title: '片尾设置',
    keys: ['endMatch'],
    hint: '钩子止点得分 ≥ 0.7 优先作结尾;无可用钩子止点时,出点自动用高光段兜底(原片结尾口径),不硬凑。',
  },
  { title: '数量与偏好', keys: ['quantityMode', 'customQuantity', 'preferMode', 'avoidSimilar'] },
  {
    title: '特殊规则',
    keys: ['firstEpisodeExtra'],
    hint: '额外条数只从第一集的开头里出,在主策略配额之外叠加。',
  },
];

/** 高级收敛 3 项:回显当前值,完整编辑在设置抽屉 */
const ECHO_KEYS = ['headTemplate', 'tailTemplate', 'quantityMode'] as const;

export function ParamPanel() {
  const api = useProjectConfig();
  const overrides = useOneclickStore((s) => s.paramOverrides);
  const setParamOverrides = useOneclickStore((s) => s.setParamOverrides);
  const setEstimate = useOneclickStore((s) => s.setEstimate);
  const setEstimateBusy = useOneclickStore((s) => s.setEstimateBusy);
  const setAiModalOpen = useOneclickStore((s) => s.setAiModalOpen);

  const debounced = useMemo(
    () =>
      debouncedEstimate(async (nextOverrides: Record<string, unknown>) => {
        // 演示集不参与预估;浏览器直开无桌面桥也没有预估
        if (useOneclickStore.getState().demoId || !desktop?.comboEstimate) {
          setEstimate(null);
          return;
        }
        setEstimateBusy(true);
        try {
          setEstimate(await desktop.comboEstimate({ overrides: nextOverrides }));
        } catch {
          setEstimate(null);
        } finally {
          setEstimateBusy(false);
        }
      }, 150),
    [setEstimate, setEstimateBusy],
  );

  // 配置到达 / 保存回写后重算一次(覆盖 preferMode 先落盘再重算与显式保存两条路径)
  useEffect(() => {
    if (!api.data) return;
    debounced.run(filterOverrides(useOneclickStore.getState().paramOverrides));
    return () => debounced.cancel();
  }, [api.data, debounced]);

  const schema = api.data?.schema ?? [];
  const config = api.data?.config ?? {};
  const itemOf = (key: string) => schema.find((item) => item.key === key);
  const valueOf = (key: string) => (key in overrides ? overrides[key] : config[key]);
  const countDisabled = maxModeDisablesCount(String(valueOf('quantityMode') ?? ''));

  const overriddenKeys = Object.keys(overrides);

  const onParamCommit = async (item: ProjectParamSchemaItem, next: unknown) => {
    if (item.key === 'preferMode') {
      // 偏好先落盘再重算;api.data 更新触发上面的防抖重算
      await api.commit({ preferMode: next }, '偏好');
      return;
    }
    const nextOverrides = { ...overrides, [item.key]: next };
    setParamOverrides(nextOverrides);
    debounced.run(filterOverrides(nextOverrides));
  };

  const saveAll = async () => {
    if (overriddenKeys.length === 0) return;
    const ok = await api.commit({ ...overrides }, '顺剪参数');
    if (ok) setParamOverrides({});
  };

  if (!api.ready) {
    return (
      <SectionCard title="顺剪工程规则">
        <EmptyState title="参数读取需要桌面端" description="浏览器预览下无法读取工程参数,请通过桌面壳打开。" />
      </SectionCard>
    );
  }

  const actions = (
    <div className="flex items-center gap-snug">
      {overriddenKeys.length > 0 ? (
        <button type="button" className="ui-btn ui-btn--secondary" onClick={() => void saveAll()} disabled={api.busy}>
          保存全部修改({overriddenKeys.length})
        </button>
      ) : null}
      <button type="button" className="ui-btn ui-btn--secondary" onClick={() => setAiModalOpen(true)}>
        AI 识别配置
      </button>
    </div>
  );

  return (
    <>
      <SectionCard title="组合预估" desc="改动即时预估,保存后写回工程参数。">
        <EstimateBar />
      </SectionCard>

      <StylePresetCards api={api} />

      <SectionCard title="顺剪工程规则" actions={actions}>
        <div className="flex flex-col gap-base">
          {GROUPS.map((group) => {
            const items = group.keys.map(itemOf).filter((item): item is ProjectParamSchemaItem => Boolean(item));
            if (items.length === 0) return null;
            return (
              <div key={group.title} className="flex flex-col gap-tight" data-testid={`param-group-${group.title}`}>
                <div className="flex flex-col gap-micro">
                  <span className="text-caption font-semibold text-text-primary">{group.title}</span>
                  {group.desc ? <HintLine>{group.desc}</HintLine> : null}
                </div>
                {items.map((item) => (
                  <div key={item.key} className="flex flex-col gap-micro">
                    <ParamField
                      item={item}
                      value={valueOf(item.key)}
                      disabled={item.key === 'customQuantity' && countDisabled}
                      onCommit={(next) => void onParamCommit(item, next)}
                    />
                    {item.key === 'preferMode' ? (
                      <div className="flex justify-end">
                        <span className="text-micro text-status-warning">保存后生效</span>
                      </div>
                    ) : null}
                    {item.key === 'customQuantity' && countDisabled ? (
                      <HintLine>最大数量模式下,数量由可用组合上限决定,指定条数不生效。</HintLine>
                    ) : null}
                  </div>
                ))}
                {group.hint ? <HintLine>{group.hint}</HintLine> : null}
              </div>
            );
          })}
          {overriddenKeys.length > 0 ? (
            <HintLine tone="warn">有 {overriddenKeys.length} 项改动未保存:当前预估按改动值计算,保存后才写回工程参数。</HintLine>
          ) : null}
        </div>
      </SectionCard>

      <SectionCard title="高级(当前值)" desc="模板与数量回显;完整编辑在设置抽屉。">
        <ul className="flex flex-col gap-micro">
          {ECHO_KEYS.map((key) => {
            const item = itemOf(key);
            const value = key in overrides ? overrides[key] : config[key];
            const option = item?.options?.find((o) => o.value === value);
            const text = option
              ? option.label
              : value === '' || value === undefined || value === null
                ? '未设置'
                : `${String(value)}${item?.unit ? ` ${item.unit}` : ''}`;
            return (
              <li key={key} className="flex items-center justify-between gap-snug">
                <span className="text-caption text-text-secondary">{item?.label ?? key}</span>
                <span className="text-caption text-text-primary" data-testid={`echo-${key}`}>{text}</span>
              </li>
            );
          })}
        </ul>
      </SectionCard>

      <AiConfigModal api={api} />
    </>
  );
}
