/**
 * U3 右栏:工程规则参数投影(F4)。
 * 白名单键改动只进 paramOverrides → comboEstimate({overrides}) 150ms 防抖实时预估,不落盘;
 * preferMode 不参与 build_combos,变更须先 setProjectConfig 落盘再重算(控件旁标「保存后生效」);
 * 「保存全部修改」是白名单键唯一的显式落盘路径。
 * 视觉增强卡(videoSpeed/endFreeze/frontSticker,均既有键)同 preferMode 口径:不进预估白名单,改动直接 api.commit 落盘。
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { desktop, type ProjectParamSchemaItem } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { createEstimateGate, debouncedEstimate, filterOverrides, maxModeDisablesCount, runEstimate } from '../../utils/oneclick-estimate';
import { PARAM_TIER_LABEL, TIERED_PARAM_GROUPS, defaultOpenGroups, type TieredParamGroup } from '../../utils/param-tiers';
import { HintLine, SectionCard } from '../settings/help';
import { ParamField, useProjectConfig, type ProjectConfigApi } from '../settings/project-config';
import { AiConfigModal } from './ai-config-modal';
import { StylePresetCards } from './style-preset-cards';
import { EstimateBar } from './estimate-bar';
import { StructurePanel } from './structure-panel';
import { EmptyState } from '../ui/empty-state';
import { pushToast } from '../ui/toast';

/** W3.3 E5:参数分层分组(新手 3 组默认露出 / 进阶折叠 / 专家折叠;键集与旧 5 组一致) */
const GROUPS: TieredParamGroup[] = TIERED_PARAM_GROUPS;

/** 高级收敛 3 项:回显当前值,完整编辑在设置抽屉 */
const ECHO_KEYS = ['headTemplate', 'tailTemplate', 'quantityMode'] as const;

/** 视觉增强卡(U5c):暴露既有键,不新增 schema;risk 文案取 schema 原文逐字展示 */
const VISUAL_KEYS = ['videoSpeed', 'endFreeze', 'frontSticker'] as const;

function VisualEnhancementCard({ api }: { api: ProjectConfigApi }) {
  const demoId = useOneclickStore((s) => s.demoId);

  const schema = api.data?.schema ?? [];
  const config = api.data?.config ?? {};
  const items = VISUAL_KEYS.map((key) => schema.find((item) => item.key === key)).filter(
    (item): item is ProjectParamSchemaItem => Boolean(item),
  );

  const onCommit = async (item: ProjectParamSchemaItem, next: unknown) => {
    // 演示集不落盘,与风格预设卡同一口径
    if (demoId) {
      pushToast('演示数据不参与参数保存');
      return;
    }
    const ok = await api.commit({ [item.key]: next }, item.label);
    if (!ok) pushToast('没保存成功,请重试', 'error');
  };

  if (items.length === 0) return null;

  return (
    <SectionCard title="视觉增强" desc="默认全关;每项对草稿结构的影响见各行标注。">
      <div className="flex flex-col gap-tight" data-testid="visual-enhancement-card">
        {items.map((item) => (
          <div key={item.key} className="flex flex-col gap-micro">
            <ParamField
              item={item}
              value={config[item.key]}
              onCommit={(next) => void onCommit(item, next)}
            />
            {item.risk ? <HintLine>{item.risk}</HintLine> : null}
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

export function ParamPanel() {
  const api = useProjectConfig();
  const overrides = useOneclickStore((s) => s.paramOverrides);
  const setParamOverrides = useOneclickStore((s) => s.setParamOverrides);
  // W5.1:结构建议读实时预估(150ms 防抖回传的同一份),不读 useProjectConfig 的静态预估
  const estimate = useOneclickStore((s) => s.estimate);
  const setEstimate = useOneclickStore((s) => s.setEstimate);
  const setEstimateBusy = useOneclickStore((s) => s.setEstimateBusy);
  const setAiModalOpen = useOneclickStore((s) => s.setAiModalOpen);
  const materialDir = useOneclickStore((s) => s.materialDir);
  // W3.3 E5 规则分组手风琴:只展开新手 3 组,进阶/专家折叠,收起时显示项数
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(defaultOpenGroups);

  // 评审 round1:慢 IPC 回包非最新一律丢弃,防旧参数结果覆盖新参数预估
  const estimateGate = useMemo(() => createEstimateGate(), []);

  const debounced = useMemo(
    () =>
      debouncedEstimate(async (nextOverrides: Record<string, unknown>) => {
        const call = estimateGate.begin();
        // 演示集不参与预估;浏览器直开无桌面桥也没有预估
        if (useOneclickStore.getState().demoId || !desktop?.comboEstimate) {
          estimateGate.invalidate();
          setEstimate(null);
          setEstimateBusy(false);
          return;
        }
        setEstimateBusy(true);
        try {
          const result = await runEstimate(desktop, nextOverrides);
          if (!estimateGate.isLatest(call)) return;
          setEstimate(result);
        } catch {
          if (!estimateGate.isLatest(call)) return;
          setEstimate(null);
        } finally {
          if (estimateGate.isLatest(call)) setEstimateBusy(false);
        }
      }, 150),
    [estimateGate, setEstimate, setEstimateBusy],
  );

  // 配置到达 / 保存回写后重算一次(覆盖 preferMode 先落盘再重算与显式保存两条路径);
  // materialDir 入依赖:loadProject 切换工程后 store 复位,须按新素材目录重算组合预估
  useEffect(() => {
    if (!api.data) return;
    debounced.run(filterOverrides(useOneclickStore.getState().paramOverrides));
    return () => debounced.cancel();
  }, [api.data, debounced, materialDir]);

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

      {/* W5.1 爆款结构库:题材结构建议(阶段1右栏体检位;数据随预估回传,不另发请求) */}
      <SectionCard title="题材结构建议" desc="按题材给开场钩子 / 钩子类型序列 / 卡点位置建议;选择题材后组合排序优先贴合题材结尾钩子。">
        <StructurePanel structure={estimate?.structure ?? null} />
      </SectionCard>

      <StylePresetCards api={api} />

      <SectionCard title="顺剪工程规则" actions={actions}>
        <div className="flex flex-col gap-base">
          {GROUPS.map((group) => {
            const items = group.keys.map(itemOf).filter((item): item is ProjectParamSchemaItem => Boolean(item));
            if (items.length === 0) return null;
            const open = openGroups[group.title] ?? false;
            return (
              <div key={group.title} className="flex flex-col gap-tight" data-testid={`param-group-${group.title}`}>
                <button
                  type="button"
                  onClick={() => setOpenGroups((prev) => ({ ...prev, [group.title]: !open }))}
                  aria-expanded={open}
                  className="flex items-center justify-between gap-snug rounded-sm py-micro text-left u-t-hover u-focus hover:text-text-primary"
                >
                  <span className="flex items-center gap-micro">
                    <ChevronDown
                      aria-hidden="true"
                      className={'h-4 w-4 shrink-0 text-text-muted transition-transform' + (open ? '' : ' -rotate-90')}
                    />
                    <span className="text-caption font-semibold text-text-primary">{group.title}</span>
                    {group.tier === 'novice' ? (
                      <span
                        data-testid={`param-tier-${group.tier}`}
                        className="rounded-sm border border-brand-primary/30 bg-brand-primary/10 px-micro py-[1px] text-micro font-medium text-brand-primary"
                      >
                        {PARAM_TIER_LABEL.novice}
                      </span>
                    ) : (
                      <span
                        data-testid={`param-tier-${group.tier}`}
                        className="rounded-sm border border-border-subtle bg-surface-base px-micro py-[1px] text-micro text-text-muted"
                      >
                        {PARAM_TIER_LABEL[group.tier]}
                      </span>
                    )}
                  </span>
                  {open ? null : <span className="text-micro text-text-muted">{items.length} 项</span>}
                </button>
                {open ? (
                  <div className="flex flex-col gap-micro">
                    {group.desc ? <HintLine>{group.desc}</HintLine> : null}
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
                ) : null}
              </div>
            );
          })}
          {overriddenKeys.length > 0 ? (
            <HintLine tone="warn">有 {overriddenKeys.length} 项改动未保存:当前预估按改动值计算,保存后才写回工程参数。</HintLine>
          ) : null}
        </div>
      </SectionCard>

      <VisualEnhancementCard api={api} />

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
