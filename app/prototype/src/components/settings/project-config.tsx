import { useCallback, useEffect, useRef, useState } from 'react';
import {
  desktop,
  type ComboEstimate,
  type ProjectConfigResponse,
  type ProjectParamSchemaItem,
} from '../../desktop/bridge';
import { HelperCircle, HelpPanel } from './help';
import { enumLabel, paramFaq } from './plain-copy';

export interface ProjectStatus {
  kind: 'idle' | 'ok' | 'error';
  text: string;
}

export interface ProjectConfigApi {
  data: ProjectConfigResponse | null;
  estimate: ComboEstimate | null;
  loading: boolean;
  busy: boolean;
  status: ProjectStatus;
  keyMasked: string;
  /** 桌面端才有读写能力；浏览器预览只能看 */
  ready: boolean;
  reload: () => Promise<void>;
  commit: (patch: Record<string, unknown>, label: string) => Promise<boolean>;
  usePreset: (name: string, label: string) => Promise<void>;
  resetDefaults: () => Promise<void>;
  refreshEstimate: () => Promise<void>;
  saveKey: (key: string) => Promise<boolean>;
  setStatus: (status: ProjectStatus) => void;
}

/**
 * 工程参数（真相源是主进程 project-config）：读取 / 保存 / 应用预设 / 组合预估 / API Key。
 * 三个层共用同一套接口，哪一层渲染就由哪一层调用。
 */
export function useProjectConfig(): ProjectConfigApi {
  const ready = Boolean(desktop?.getProjectConfig);
  const [data, setData] = useState<ProjectConfigResponse | null>(null);
  const [estimate, setEstimate] = useState<ComboEstimate | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ProjectStatus>({ kind: 'idle', text: '' });
  const [keyMasked, setKeyMasked] = useState('');

  const refreshEstimate = useCallback(async () => {
    if (!desktop?.comboEstimate) return;
    try {
      setEstimate(await desktop.comboEstimate());
    } catch {
      setEstimate(null);
    }
  }, []);

  const reload = useCallback(async () => {
    if (!desktop?.getProjectConfig) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const response = await desktop.getProjectConfig();
      setData(response);
      setStatus({ kind: 'idle', text: '' });
      if (desktop.getLlmKeyMasked) {
        try {
          setKeyMasked(await desktop.getLlmKeyMasked());
        } catch {
          setKeyMasked('');
        }
      }
      void refreshEstimate();
    } catch (error) {
      setStatus({ kind: 'error', text: '读取设置失败：' + String((error as Error)?.message ?? error) + '。可以点「重新读取」再试一次。' });
    } finally {
      setLoading(false);
    }
  }, [refreshEstimate]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const commit = useCallback(
    async (patch: Record<string, unknown>, label: string) => {
      if (!desktop?.setProjectConfig) return false;
      setBusy(true);
      try {
        const response = await desktop.setProjectConfig(patch);
        setData(response);
        setStatus({ kind: 'ok', text: '已保存：' + label + '。下一次生成就按新设置走。' });
        void refreshEstimate();
        return true;
      } catch (error) {
        setStatus({ kind: 'error', text: '没保存成功：' + String((error as Error)?.message ?? error) });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refreshEstimate],
  );

  const usePreset = useCallback(
    async (name: string, label: string) => {
      if (!desktop?.applyPreset) return;
      setBusy(true);
      try {
        const response = await desktop.applyPreset(name);
        setData(response);
        setStatus({ kind: 'ok', text: '已换成「' + label + '」，直接用就行。' });
        void refreshEstimate();
      } catch (error) {
        setStatus({ kind: 'error', text: '没切换成功：' + String((error as Error)?.message ?? error) });
      } finally {
        setBusy(false);
      }
    },
    [refreshEstimate],
  );

  const resetDefaults = useCallback(async () => {
    if (!data) return;
    const patch: Record<string, unknown> = {};
    for (const item of data.schema) patch[item.key] = item.default;
    await commit(patch, '全部恢复推荐值');
  }, [commit, data]);

  const saveKey = useCallback(async (key: string) => {
    if (!desktop?.setLlmKey) return false;
    const trimmed = key.trim();
    if (!trimmed) {
      setStatus({ kind: 'error', text: 'Key 是空的，没法保存。' });
      return false;
    }
    try {
      const result = await desktop.setLlmKey(trimmed);
      if (!result.ok) {
        setStatus({ kind: 'error', text: 'Key 没存上：' + (result.error || '请再试一次。') });
        return false;
      }
      setKeyMasked(result.masked);
      setStatus({ kind: 'ok', text: 'Key 已保存，只留在这台电脑上。' });
      return true;
    } catch (error) {
      setStatus({ kind: 'error', text: 'Key 没存上：' + String((error as Error)?.message ?? error) });
      return false;
    }
  }, []);

  return {
    data,
    estimate,
    loading,
    busy,
    status,
    keyMasked,
    ready,
    reload,
    commit,
    usePreset,
    resetDefaults,
    refreshEstimate,
    saveKey,
    setStatus,
  };
}

const secondsToMinutesText = (seconds: number): string => {
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes <= 0) return rest + ' 秒';
  if (rest === 0) return minutes + ' 分钟';
  return minutes + ' 分 ' + rest + ' 秒';
};

function SliderField({
  item,
  value,
  disabled,
  onCommit,
}: {
  item: ProjectParamSchemaItem;
  value: number;
  disabled: boolean;
  onCommit: (next: number) => void;
}) {
  const [display, setDisplay] = useState(value);
  const valueKey = item.key + ':' + String(value);
  useEffect(() => {
    setDisplay(value);
  }, [valueKey]);

  const commitIfChanged = () => {
    if (display !== value) onCommit(display);
  };

  const min = item.min ?? 0;
  const max = item.max ?? 100;

  return (
    <div className="flex flex-col gap-micro">
      <input
        type="range"
        min={min}
        max={max}
        step={item.step ?? 1}
        value={display}
        disabled={disabled}
        onChange={(event) => setDisplay(Number(event.target.value))}
        onBlur={commitIfChanged}
        onPointerUp={commitIfChanged}
        onKeyUp={commitIfChanged}
        className="w-full accent-[color:var(--color-brand-primary)]"
      />
      <div className="flex items-center justify-between text-micro text-text-muted">
        <span>
          当前 {display} 秒（约 {secondsToMinutesText(display)}）
        </span>
        <span>
          {min}–{max} 秒
        </span>
      </div>
    </div>
  );
}

/**
 * 一行参数：标签 + 「?」白话解释 + 按类型渲染的输入控件。
 * 解释不复述参数名，只说「是什么 / 什么时候改 / 改了会怎样」。
 */
export function ParamField({
  item,
  value,
  disabled,
  onCommit,
}: {
  item: ProjectParamSchemaItem;
  value: unknown;
  disabled?: boolean;
  onCommit: (next: unknown) => void;
}) {
  const [helpOpen, setHelpOpen] = useState(false);
  const faq = paramFaq(item);
  const numeric = typeof value === 'number' ? value : Number(item.default);
  const isDisabled = Boolean(disabled);

  return (
    <div className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-micro">
      <div className="flex items-center gap-tight">
        <span className="text-caption text-text-secondary flex-1 min-w-0">{item.label}</span>
        {item.unit && <span className="text-micro text-text-muted">{item.unit}</span>}
        <HelperCircle open={helpOpen} onClick={() => setHelpOpen((open) => !open)} label={item.label} />
      </div>

      {helpOpen && <HelpPanel what={faq.what} when={faq.when} effect={faq.effect} />}

      {item.type === 'boolean' && (
        <div className="flex items-center gap-tight">
          <button
            type="button"
            aria-pressed={Boolean(value)}
            disabled={isDisabled}
            onClick={() => onCommit(!value)}
            className="ui-btn ui-btn--secondary"
          >
            {value ? '已开启' : '已关闭'}
          </button>
          <span className="text-micro text-text-muted">{value ? '点击可关掉' : '点击可打开'}</span>
        </div>
      )}

      {item.type === 'enum' && (
        <div className="ui-segment flex flex-wrap gap-micro">
          {(item.options ?? []).map((raw) => {
            const option = typeof raw === 'string' ? { value: raw, label: raw } : raw;
            const friendly = enumLabel(item.key, option.value);
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={String(value) === option.value}
                disabled={isDisabled}
                onClick={() => onCommit(option.value)}
              >
                {friendly === option.value ? option.label : friendly}
              </button>
            );
          })}
        </div>
      )}

      {item.type === 'number' && item.slider && (
        <SliderField item={item} value={numeric} disabled={isDisabled} onCommit={onCommit} />
      )}

      {item.type === 'number' && !item.slider && (
        <input
          key={item.key + ':' + String(value)}
          type="number"
          defaultValue={numeric}
          min={item.min}
          max={item.max}
          step={item.step ?? 1}
          disabled={isDisabled}
          onBlur={(event) => {
            const next = Number(event.target.value);
            if (!Number.isFinite(next)) {
              event.target.value = String(numeric);
              return;
            }
            if (next !== numeric) onCommit(next);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
          }}
          className="ui-field"
        />
      )}

      {item.type === 'string' && (
        <input
          key={item.key + ':' + String(value)}
          type="text"
          defaultValue={typeof value === 'string' ? value : String(item.default ?? '')}
          disabled={isDisabled}
          onBlur={(event) => {
            if (event.target.value !== value) onCommit(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
          }}
          className="ui-field"
        />
      )}
    </div>
  );
}

/** 组合预估：只报主进程算出来的数字，没有就明确空态 */
export function ComboEstimateCard({ api }: { api: ProjectConfigApi }) {
  const estimate = api.estimate;
  if (!estimate) {
    return (
      <div className="text-caption text-text-muted">
        还没有组合预估：先跑一次生成、并让 AI 完成高光识别，这里就会算出大概能出多少条。
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-tight">
      <div className="grid grid-cols-2 gap-tight sm:grid-cols-4">
        {[
          { label: '理论上限', value: estimate.total },
          { label: '现在能出', value: estimate.available },
          { label: '开头够用', value: estimate.headQuota },
          { label: '结尾够用', value: estimate.tailQuota },
        ].map((cell) => (
          <div key={cell.label} className="bg-surface-base border border-border-subtle rounded-md px-snug py-tight">
            <div className="text-micro text-text-muted">{cell.label}</div>
            <div className="text-body font-semibold u-num">{cell.value}</div>
          </div>
        ))}
      </div>
      {estimate.warnings?.length > 0 && (
        <ul className="flex flex-col gap-micro">
          {estimate.warnings.map((warning) => (
            <li key={warning} className="text-micro text-status-warning">
              · {warning}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
