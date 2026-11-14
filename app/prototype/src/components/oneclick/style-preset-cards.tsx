/**
 * T7 风格预设卡(U5b):四预设一键写入 customHighlightAspects/customHookAspects 两键
 * (PARAM_SCHEMA 既有键,不新增);保存语义与 preferMode 相同——先 api.commit 落盘,
 * api.data 回写触发右栏防抖重算预估。激活态由 config 两键值与预设常量比对派生,不进 store;
 * 演示数据(demoId)时点卡 toast 拦截,不落盘。
 */
import { useEffect, useState } from 'react';
import {
  activePresetId,
  applyPreset,
  CLEAR_STYLE_PRESET,
  STYLE_PRESETS,
  type StyleAspectPatch,
} from '../../utils/style-presets';
import { useOneclickStore } from '../../stores/oneclick.store';
import { HintLine, SectionCard } from '../settings/help';
import type { ProjectConfigApi } from '../settings/project-config';

export function StylePresetCards({ api }: { api: ProjectConfigApi }) {
  const demoId = useOneclickStore((s) => s.demoId);
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const config = api.data?.config ?? {};
  const activeId = activePresetId(config.customHighlightAspects, config.customHookAspects);

  const applyAspectPatch = async (patch: StyleAspectPatch, failText: string) => {
    // 演示集不落盘,与素材区演示拦截同一口径
    if (demoId) {
      setToast('演示数据不参与参数保存');
      return;
    }
    // 展开成新字面量以满足 api.commit 的 Record<string, unknown> 形参(隐式索引签名)
    const ok = await api.commit({ ...patch }, failText);
    if (!ok) setToast('没保存成功,请重试');
  };

  const toastNode = toast ? (
    <div className="fixed bottom-loose left-1/2 z-50 -translate-x-1/2 rounded-md border border-border-subtle bg-surface-elevated px-snug py-tight text-caption text-text-primary shadow-[var(--shadow-overlay)]">
      {toast}
    </div>
  ) : null;

  return (
    <SectionCard
      title="风格预设"
      desc="一键选定爽点风格,写入高光/钩子自定义策略;清除后恢复手填。"
    >
      <div className="flex flex-col gap-tight" data-testid="style-preset-cards">
        <div className="grid grid-cols-2 gap-snug">
          {STYLE_PRESETS.map((p) => {
            const active = activeId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={active}
                data-testid={`style-preset-${p.id}`}
                disabled={api.busy}
                onClick={() => void applyAspectPatch(applyPreset(p), `风格预设·${p.name}`)}
                className={`flex flex-col gap-micro rounded-md border px-snug py-tight text-left u-t-hover disabled:cursor-not-allowed disabled:opacity-50 ${
                  active
                    ? 'border-brand-primary bg-brand-primary/5'
                    : 'border-border-subtle bg-surface-base hover:border-brand-primary'
                }`}
              >
                <span className={`text-body-sm font-semibold ${active ? 'text-brand-primary' : 'text-text-primary'}`}>
                  {p.name}
                </span>
                <span className="line-clamp-2 text-micro leading-snug text-text-muted">{p.customHighlightAspects}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-snug">
          <HintLine>保存后生效,改动会自动重算组合预估。</HintLine>
          <button
            type="button"
            data-testid="style-preset-clear"
            disabled={api.busy || (!activeId && !(config.customHighlightAspects || config.customHookAspects))}
            onClick={() => void applyAspectPatch(CLEAR_STYLE_PRESET, '风格预设清除')}
            className="ui-btn ui-btn--secondary shrink-0"
          >
            清除回退
          </button>
        </div>
      </div>
      {toastNode}
    </SectionCard>
  );
}
