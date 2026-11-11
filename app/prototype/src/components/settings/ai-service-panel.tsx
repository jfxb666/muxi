import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, RotateCcw, Sparkles, Wand2 } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { Toggle } from '../ui/toggle';
import { HintLine, SectionCard } from './help';
import type { ProjectConfigApi } from './project-config';

interface Provider {
  key: string;
  name: string;
  desc: string;
  baseUrl: string;
  model: string;
}

/** 服务商预设：只用来「填好地址和模型名」，Key 永远由用户自己填 */
const PROVIDERS: Provider[] = [
  {
    key: 'openai',
    name: 'OpenAI 兼容',
    desc: '任何按这套接口做的服务都选这个。',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o',
  },
  {
    key: 'deepseek',
    name: 'DeepSeek',
    desc: '国内直连、便宜，长台词也读得下。',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    key: 'qwen',
    name: '通义千问',
    desc: '阿里云百炼，国内访问稳定。',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  {
    key: 'kimi',
    name: 'Kimi',
    desc: '月之暗面，长文本理解好。',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
  },
  {
    key: 'custom',
    name: '自定义',
    desc: '自建服务、代理，或本机跑的模型。',
    baseUrl: '',
    model: '',
  },
];

const findProvider = (baseUrl: string): Provider | undefined =>
  PROVIDERS.find((provider) => provider.baseUrl && provider.baseUrl === baseUrl.trim());

/**
 * AI 配置：选一张服务商卡片 → 地址和模型名自动填好 → 只填 Key。
 * 明确告诉用户「不配 AI 也能出片」，以及配了之后多得到什么。
 */
export function AiServicePanel({ api }: { api: ProjectConfigApi }) {
  const config = api.data?.config ?? {};
  const llmEnabled = config.llmEnabled !== false;
  const savedBaseUrl = String(config.llmBaseUrl ?? '');
  const savedModel = String(config.llmModel ?? '');

  const [providerKey, setProviderKey] = useState<string>('openai');
  const [baseUrl, setBaseUrl] = useState(savedBaseUrl);
  const [model, setModel] = useState(savedModel);
  const [keyDraft, setKeyDraft] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingPreset, setPendingPreset] = useState<Provider | null>(null);

  useEffect(() => {
    setBaseUrl(savedBaseUrl);
    setModel(savedModel);
    setProviderKey(findProvider(savedBaseUrl)?.key ?? 'custom');
  }, [savedBaseUrl, savedModel]);

  const activeProvider = PROVIDERS.find((provider) => provider.key === providerKey) ?? PROVIDERS[0];
  const presetDirty =
    Boolean(activeProvider.baseUrl) && (baseUrl.trim() !== activeProvider.baseUrl || model.trim() !== activeProvider.model);

  const applyProvider = (provider: Provider) => {
    setProviderKey(provider.key);
    setTestResult(null);
    if (!provider.baseUrl) {
      // 自定义：地址和模型名留空让用户自己填，不覆盖已经填好的值
      setPendingPreset(null);
      return;
    }
    const currentLooksUntouched = !baseUrl.trim() || Boolean(findProvider(baseUrl));
    if (currentLooksUntouched) {
      setBaseUrl(provider.baseUrl);
      setModel(provider.model);
      setPendingPreset(null);
      void api.commit({ llmBaseUrl: provider.baseUrl, llmModel: provider.model }, provider.name + ' 服务地址');
      return;
    }
    // 用户手改过：只提示，不偷偷覆盖
    setPendingPreset(provider);
  };

  const saveAddress = (nextBaseUrl: string, nextModel: string) => {
    const patch: Record<string, unknown> = { llmBaseUrl: nextBaseUrl, llmModel: nextModel };
    if (/localhost|127\.0\.0\.1/.test(nextBaseUrl)) patch.llmProvider = 'ollama';
    else if (nextBaseUrl.trim()) patch.llmProvider = 'api';
    void api.commit(patch, 'AI 服务地址与模型名');
  };

  const runTest = async () => {
    if (!desktop?.llmTest) return;
    setTestBusy(true);
    setTestResult(null);
    try {
      const result = await desktop.llmTest({ baseUrl: baseUrl.trim(), modelId: model.trim() });
      setTestResult({
        ok: result.ok,
        text: result.ok
          ? '连上了，这个模型可以用。' + (result.models?.length ? '服务商那边有 ' + result.models.length + ' 个模型可选。' : '')
          : '没连上：' + (result.message || '检查一下地址、模型名和 Key。'),
      });
    } catch (error) {
      setTestResult({ ok: false, text: '没连上：' + String((error as Error)?.message ?? error) });
    } finally {
      setTestBusy(false);
    }
  };

  const saveKey = async () => {
    setKeyBusy(true);
    const ok = await api.saveKey(keyDraft);
    setKeyBusy(false);
    if (ok) setKeyDraft('');
  };

  return (
    <SectionCard
      title="AI 配置（可选）"
      desc="配了 AI，应用会读台词内容再挑开头结尾和写旁白；不配也能出片。"
      actions={
        <span className="flex items-center gap-tight">
          <Toggle
            checked={llmEnabled}
            label="用 AI 挑片段"
            disabled={!api.ready || api.busy}
            onChange={(next) => void api.commit({ llmEnabled: next }, next ? '开启 AI 分析' : '改成只用本地规则')}
          />
        </span>
      }
    >
      <div className="rounded-md border border-brand-primary/30 bg-brand-primary/10 px-snug py-tight flex flex-col gap-micro">
        <span className="text-caption font-medium text-text-primary flex items-center gap-tight">
          <Wand2 size={14} className="text-brand-primary" />
          不配 AI 也能出片 —— 走规则模式
        </span>
        <p className="text-micro text-text-secondary leading-relaxed">
          规则模式按画面和节奏挑片段，不需要联网、不需要 Key，能正常出片。
          配上 AI 之后会多这些：读完台词再挑开头结尾，选段更贴剧情；能给高光写一句旁白；同一批素材出片重复率更低。
        </p>
        <span className="text-micro text-text-muted">
          现在：{llmEnabled && (api.keyMasked || keyDraft) ? 'AI 模式' : '规则模式'}（随时可以来回切，不影响已有草稿）
        </span>
      </div>

      {!api.ready && <HintLine>浏览器预览里读不到 AI 设置，请在桌面应用内配置。</HintLine>}
      {api.loading && (
        <span className="flex items-center gap-tight text-caption text-text-muted">
          <Loader2 size={14} className="animate-spin" />
          正在读取现在的 AI 设置…
        </span>
      )}

      <div className="flex flex-col gap-tight">
        <span className="text-caption text-text-secondary">用哪家的服务</span>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-tight">
          {PROVIDERS.map((provider) => {
            const active = provider.key === providerKey;
            return (
              <button
                key={provider.key}
                type="button"
                aria-pressed={active}
                onClick={() => applyProvider(provider)}
                className={
                  'text-left rounded-md border px-snug py-tight flex flex-col gap-micro transition-colors u-press ' +
                  (active
                    ? 'border-brand-primary bg-brand-primary/10'
                    : 'border-border-subtle bg-surface-base hover:border-border-strong')
                }
              >
                <span className={'text-caption font-medium ' + (active ? 'text-text-primary' : 'text-text-secondary')}>
                  {provider.name}
                </span>
                <span className="text-micro text-text-muted leading-relaxed">{provider.desc}</span>
              </button>
            );
          })}
        </div>
        <p className="text-micro text-text-muted">
          选一张卡片，下面的地址和模型名会自动填好。你只需要再填一个 Key。
        </p>
      </div>

      {pendingPreset && (
        <div className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex flex-wrap items-center gap-tight">
          <span className="text-micro text-text-secondary flex-1 min-w-0">
            你已经手动改过地址，我没有覆盖。要换成「{pendingPreset.name}」的标准设置吗？
          </span>
          <button
            type="button"
            onClick={() => {
              setBaseUrl(pendingPreset.baseUrl);
              setModel(pendingPreset.model);
              setPendingPreset(null);
              saveAddress(pendingPreset.baseUrl, pendingPreset.model);
            }}
            className="ui-btn ui-btn--secondary"
          >
            <RotateCcw size={14} />
            恢复预设
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-tight">
        <label className="flex flex-col gap-micro">
          <span className="text-caption text-text-secondary">服务地址</span>
          <input
            type="text"
            value={baseUrl}
            disabled={!api.ready || api.busy}
            placeholder="https://…/v1"
            onChange={(event) => setBaseUrl(event.target.value)}
            onBlur={() => {
              if (baseUrl.trim() !== savedBaseUrl) saveAddress(baseUrl.trim(), model.trim());
            }}
            className="ui-field"
          />
        </label>
        <label className="flex flex-col gap-micro">
          <span className="text-caption text-text-secondary">模型名</span>
          <input
            type="text"
            value={model}
            disabled={!api.ready || api.busy}
            placeholder="例如 gpt-4o / deepseek-chat"
            onChange={(event) => setModel(event.target.value)}
            onBlur={() => {
              if (model.trim() !== savedModel) saveAddress(baseUrl.trim(), model.trim());
            }}
            className="ui-field"
          />
        </label>
      </div>

      {presetDirty && (
        <button
          type="button"
          onClick={() => {
            setBaseUrl(activeProvider.baseUrl);
            setModel(activeProvider.model);
            saveAddress(activeProvider.baseUrl, activeProvider.model);
          }}
          className="ui-btn ui-btn--ghost self-start"
        >
          <RotateCcw size={14} />
          恢复「{activeProvider.name}」预设
        </button>
      )}

      <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-tight">
        <div className="flex items-center gap-tight">
          <KeyRound size={14} className="text-text-muted" />
          <span className="text-caption text-text-secondary flex-1">API Key</span>
          <span className="text-micro text-text-muted font-mono">{api.keyMasked || '还没填'}</span>
        </div>
        <div className="flex flex-wrap items-center gap-tight">
          <input
            type="password"
            value={keyDraft}
            disabled={!api.ready}
            placeholder={api.keyMasked ? '要换 Key 就在这里填新的' : '粘贴服务商给的 Key'}
            onChange={(event) => setKeyDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void saveKey();
            }}
            className="ui-field flex-1 min-w-[220px]"
          />
          <button type="button" onClick={() => void saveKey()} disabled={!api.ready || keyBusy || !keyDraft.trim()} className="ui-btn ui-btn--secondary" aria-busy={keyBusy}>
            {keyBusy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            保存 Key
          </button>
          <button type="button" onClick={() => void runTest()} disabled={testBusy || !baseUrl.trim() || !model.trim()} className="ui-btn ui-btn--ghost" aria-busy={testBusy}>
            {testBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            {testBusy ? '正在试…' : '测试连接'}
          </button>
        </div>
        <HintLine>Key 只存在这台电脑上，不会写进工程文件，也不会跟着项目一起发出去。</HintLine>
        {testResult && (
          <p className={'text-micro leading-relaxed ' + (testResult.ok ? 'text-status-success' : 'text-status-error')}>
            {testResult.text}
          </p>
        )}
      </div>
    </SectionCard>
  );
}
