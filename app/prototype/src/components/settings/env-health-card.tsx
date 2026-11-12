import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Wrench } from 'lucide-react';
import { desktop, type DesktopEnvCheckItem, type DesktopEnvCheckReport } from '../../desktop/bridge';
import { StatusDot } from '../ui/status-dot';
import { SectionCard } from './help';
import { ENV_CHECK_HELP, envCheckLabel, plainJargon, splitErrorCode } from './plain-copy';

type ItemState = 'pass' | 'warn' | 'fail';

const SUMMARY_CELL: { key: ItemState; label: string; className: string }[] = [
  { key: 'pass', label: '正常', className: 'text-status-success' },
  { key: 'warn', label: '要注意', className: 'text-status-warning' },
  { key: 'fail', label: '还没就绪', className: 'text-status-error' },
];

/**
 * 环境体检卡：三态汇总 + 重新检测 + 一键修复 / 步骤指引。
 * 检测是异步真实调用，加载中显示 loading，绝不先画成「全部正常」。
 */
export function EnvHealthCard() {
  const supported = Boolean(desktop?.envCheck);
  const [report, setReport] = useState<DesktopEnvCheckReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fixingId, setFixingId] = useState('');
  const [fixMessage, setFixMessage] = useState('');
  const [openHelp, setOpenHelp] = useState<string[]>([]);
  const [openSteps, setOpenSteps] = useState<string[]>([]);

  const runCheck = useCallback(async (force = false) => {
    if (!desktop?.envCheck) return;
    setBusy(true);
    setError('');
    setFixMessage('');
    try {
      // 挂载时读启动后台那份缓存；只有点「重新检测」才真跑一遍
      setReport(await desktop.envCheck(force ? { force: true } : {}));
    } catch (cause) {
      setError('这次没检查成功：' + plainJargon(String((cause as Error)?.message ?? cause)) + '。可以点「重新检测」再试一次。');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!desktop?.envCheck) return;
    void runCheck();
    const off = desktop.onEnvStatus?.((next) => setReport(next));
    return () => off?.();
  }, [runCheck]);

  const toggle = (list: string[], id: string) =>
    list.indexOf(id) >= 0 ? list.filter((entry) => entry !== id) : [...list, id];

  const runFix = async (item: DesktopEnvCheckItem) => {
    if (!desktop?.envFix) return;
    setFixingId(item.id);
    setFixMessage('');
    try {
      const result = await desktop.envFix({ checkId: item.id });
      if (result.envReport) setReport(result.envReport);
      else await runCheck();
      const plain = splitErrorCode(result.message || '');
      setFixMessage(
        (result.ok ? '修好了：' : '没修成：') + plainJargon(plain.text) + (plain.meaning ? '（' + plain.meaning + '）' : ''),
      );
    } catch (cause) {
      setFixMessage('修复没成功：' + plainJargon(String((cause as Error)?.message ?? cause)));
    } finally {
      setFixingId('');
    }
  };

  const summary = report?.summary;
  const problems = (report?.checks ?? []).filter((item) => item.status !== 'pass');
  const passing = (report?.checks ?? []).filter((item) => item.status === 'pass');
  // 旧版主进程没带 blocking 时退回「所有 fail 都算要修」，不误报「可以出片」
  const blockingIds = report?.blocking ? new Set(report.blocking) : null;
  const blocked = blockingIds
    ? (report?.checks ?? []).filter((item) => blockingIds.has(item.id))
    : (report?.checks ?? []).filter((item) => item.status === 'fail');
  const checkedAt = report?.generatedAt ? new Date(report.generatedAt) : null;

  return (
    <SectionCard
      title="运行环境"
      desc="开机后台看一次就行，结果全应用共用。只有真正跑不了的项会拦住出片，其余只是提醒；想重新看一遍才点「重新检测」。"
      actions={
        <button
          type="button"
          onClick={() => void runCheck(true)}
          disabled={!supported || busy}
          className="ui-btn ui-btn--secondary"
          aria-busy={busy}
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          {busy ? '正在检查…' : '重新检测'}
        </button>
      }
    >
      {!supported && (
        <p className="text-caption text-text-muted">
          浏览器预览里没法检查本机环境。装好应用后打开这一页，会自动体检一次。
        </p>
      )}

      {supported && busy && !report && (
        <div className="flex items-center gap-tight text-caption text-text-muted">
          <Loader2 size={14} className="animate-spin" />
          正在看剪映、视频组件、运行环境和磁盘，通常要一两秒…
        </div>
      )}

      {error && <p className="text-caption text-status-error">{error}</p>}

      {report && (
        <div
          className={`rounded-md border px-snug py-tight text-caption ${
            blocked.length
              ? 'border-status-warning/30 bg-status-warning/10 text-status-warning'
              : 'border-status-success/30 bg-status-success/10 text-status-success'
          }`}
        >
          {blocked.length
            ? `有 ${blocked.length} 项会拦住出片，先修这几项；下面的其他提醒不影响生成。`
            : '可以出片，下面的提醒不影响生成。'}
        </div>
      )}

      {report && (
        <>
          <div className="flex flex-wrap items-center gap-snug">
            {SUMMARY_CELL.map((cell) => (
              <span key={cell.key} className="flex items-baseline gap-micro">
                <span className={'text-body font-semibold u-num ' + cell.className}>{summary?.[cell.key] ?? 0}</span>
                <span className="text-micro text-text-muted">{cell.label}</span>
              </span>
            ))}
            <span className="text-micro text-text-muted">
              {busy ? '正在重新检查…' : checkedAt ? '上次检查 ' + checkedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''}
            </span>
          </div>

          {fixMessage && <p className="text-caption text-text-secondary">{fixMessage}</p>}
        </>
      )}

      {report && problems.length === 0 && (
        <div className="flex items-center gap-tight text-caption text-status-success">
          <CheckCircle2 size={15} />
          全部正常，可以直接开始生成。
        </div>
      )}

      {problems.map((item) => {
        const label = envCheckLabel(item.id, item.label);
        const helpOpen = openHelp.indexOf(item.id) >= 0;
        const stepsOpen = openSteps.indexOf(item.id) >= 0;
        const detail = splitErrorCode(item.detail || '');
        const guide = item.fix;
        return (
          <div key={item.id} className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-tight">
            <div className="flex items-center gap-tight">
              <StatusDot status={item.status} />
              <span className="text-caption font-medium text-text-primary flex-1 min-w-0">{label}</span>
              <button
                type="button"
                onClick={() => setOpenHelp((list) => toggle(list, item.id))}
                className="text-micro text-text-muted hover:text-text-secondary u-t-hover rounded-sm px-micro"
              >
                {helpOpen ? '收起说明' : '这是什么'}
              </button>
            </div>

            {item.detail && <p className="text-micro text-text-secondary leading-relaxed">{plainJargon(detail.text)}</p>}

            {helpOpen && (
              <div className="rounded-sm border border-border-subtle bg-surface-raised px-snug py-tight flex flex-col gap-micro u-fade-in">
                <p className="text-micro text-text-secondary leading-relaxed">{ENV_CHECK_HELP[item.id] ?? '这一项是出片前的准备检查。'}</p>
                {detail.meaning && (
                  <p className="text-micro text-text-muted leading-relaxed">
                    内部编号 {detail.code}：{detail.meaning}
                  </p>
                )}
              </div>
            )}

            {guide?.kind === 'auto' && (
              <div className="flex items-center gap-tight">
                <button
                  type="button"
                  onClick={() => void runFix(item)}
                  disabled={fixingId === item.id}
                  className="ui-btn ui-btn--primary"
                  aria-busy={fixingId === item.id}
                >
                  {fixingId === item.id ? <Loader2 size={14} className="animate-spin" /> : <Wrench size={14} />}
                  {fixingId === item.id ? '正在修…' : guide.label || '一键修复'}
                </button>
                <span className="text-micro text-text-muted">应用会自己把这一项准备好，然后重新检查一遍。</span>
              </div>
            )}

            {guide?.kind === 'guide' && (
              <div className="flex flex-col gap-tight">
                <div className="flex flex-wrap items-center gap-tight">
                  <button
                    type="button"
                    onClick={() => setOpenSteps((list) => toggle(list, item.id))}
                    className="ui-btn ui-btn--secondary"
                  >
                    <AlertTriangle size={14} />
                    {stepsOpen ? '收起怎么修' : guide.label || '需要你手动弄一下'}
                  </button>
                  {guide.url && (
                    <button
                      type="button"
                      onClick={() => {
                        if (desktop?.openUrl) void desktop.openUrl(guide.url as string);
                      }}
                      className="ui-btn ui-btn--ghost"
                    >
                      打开下载页
                    </button>
                  )}
                </div>
                {stepsOpen && guide.steps && guide.steps.length > 0 && (
                  <ol className="text-micro text-text-secondary leading-relaxed flex flex-col gap-micro pl-comfortable list-decimal u-fade-in">
                    {guide.steps.map((step) => (
                      <li key={step}>{plainJargon(step)}</li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </div>
        );
      })}

      {passing.length > 0 && (
        <details className="text-caption">
          <summary className="cursor-pointer select-none text-text-muted hover:text-text-secondary rounded-sm px-micro py-micro -mx-micro u-t-hover">
            已经正常的 {passing.length} 项
          </summary>
          <ul className="mt-tight flex flex-col gap-micro">
            {passing.map((item) => (
              <li key={item.id} className="flex items-center gap-tight text-micro text-text-secondary">
                <StatusDot status="pass" />
                <span className="flex-1 min-w-0">{envCheckLabel(item.id, item.label)}</span>
                <span className="text-text-muted truncate max-w-[55%]">{plainJargon(item.detail || '')}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </SectionCard>
  );
}
