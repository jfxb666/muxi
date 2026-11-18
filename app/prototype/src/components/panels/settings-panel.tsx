/**
 * 设置面板(v3.1 Task 11):Lumen 风格真实设置。
 * 只有真实可用项:云端供应商/Key(只显示掩码)、更新通道;其余项目设置留在工程页。
 */
import { useEffect, useState, type JSX } from 'react';
import { KeyRound, Plug, ShieldCheck } from 'lucide-react';
import { desktop, type LlmProvider } from '../../desktop/bridge';
import { Badge, Button, Input, Overlay, Select } from '../lumen/ui';

export function SettingsPanel({ open, onClose }: { open: boolean; onClose: () => void }): JSX.Element {
  const [providers, setProviders] = useState<LlmProvider[]>([]);
  const [activeId, setActiveId] = useState('');
  const [keyMasked, setKeyMasked] = useState('');
  const [draftKey, setDraftKey] = useState('');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTestResult(null);
    void (async () => {
      const result = await desktop?.llmProvidersGet?.().catch(() => null);
      if (result) {
        setProviders(result.providers ?? []);
        setActiveId(result.activeProviderId ?? '');
      }
      const masked = await desktop?.getLlmKeyMasked?.().catch(() => '');
      setKeyMasked(masked || '');
    })();
  }, [open]);

  const active = providers.find((p) => p.id === activeId) ?? providers[0] ?? null;
  const shownMask = active?.keyMasked || keyMasked;

  const saveKey = async () => {
    if (!draftKey.trim()) return;
    setBusy(true);
    const result = await desktop?.setLlmKey?.(draftKey.trim()).catch(() => null);
    setBusy(false);
    if (!result || !result.ok) {
      setError(result?.error || 'Key 没有保存成功。');
      return;
    }
    setError(null);
    setKeyMasked(result.masked || '');
    setDraftKey('');
  };

  const test = async () => {
    setBusy(true);
    const result = await desktop?.llmTest?.(active ? { baseUrl: active.baseUrl, modelId: active.model } : undefined).catch(() => null);
    setBusy(false);
    setTestResult(result ? (result.ok ? `连接成功:${result.message}` : result.message || '连接失败。') : '连接测试没有返回结果。');
  };

  return (
    <Overlay open={open} label="设置" onClose={onClose} className="max-w-xl">
      <div className="flex flex-col gap-5">
        <header className="flex flex-col gap-1">
          <h2 className="font-title text-title-sm text-ink">设置</h2>
          <p className="text-micro text-ink-muted">Key 只存主进程,这里永远只显示掩码;界面设置仍在 Lumen 规范内。</p>
        </header>

        <section className="flex flex-col gap-2" aria-label="云端供应商">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-body font-medium text-ink">
              <Plug size={16} strokeWidth={1.75} aria-hidden="true" />
              云端供应商
            </span>
            {active ? <Badge variant="info">{active.model || '未填模型'}</Badge> : null}
          </div>
          {providers.length === 0 ? (
            <p className="text-caption text-ink-muted">还没有供应商。全片精看需要先在桌面端添加一个供应商。</p>
          ) : (
            <Select aria-label="当前供应商" value={active?.id ?? ''} onChange={(event) => setActiveId(event.target.value)}>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}
          {active?.baseUrl ? <p className="break-all text-micro text-ink-muted">{active.baseUrl}</p> : null}
        </section>

        <section className="flex flex-col gap-2" aria-label="API Key">
          <span className="inline-flex items-center gap-2 text-body font-medium text-ink">
            <KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />
            API Key
          </span>
          <p className="lumen-numeric text-micro text-ink-muted">{shownMask ? `当前:${shownMask}` : '还没有保存 Key'}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="新的 API Key"
              type="password"
              autoComplete="off"
              placeholder="粘贴新 Key 后保存"
              value={draftKey}
              onChange={(event) => setDraftKey(event.target.value)}
              className="min-w-48 flex-1"
            />
            <Button variant="primary" onClick={() => void saveKey()} disabled={busy || !draftKey.trim()}>
              保存
            </Button>
            <Button variant="secondary" onClick={() => void test()} disabled={busy || !active} aria-label="测试连接">
              测试连接
            </Button>
          </div>
          {error ? <p role="alert" className="text-caption text-danger">{error}</p> : null}
          {testResult ? <p role="status" className="text-caption text-ink-secondary">{testResult}</p> : null}
        </section>

        <section className="flex flex-col gap-1 text-micro text-ink-muted" aria-label="隐私说明">
          <span className="inline-flex items-center gap-2 text-ink-secondary">
            <ShieldCheck size={16} strokeWidth={1.75} aria-hidden="true" />
            数据边界
          </span>
          <p>Key 不写入配置文件、任务快照或日志;导出诊断时不带 Key。</p>
        </section>
      </div>
    </Overlay>
  );
}