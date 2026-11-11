import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  FileSearch,
  Loader2,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { desktop, type DesktopDraftInspectReport } from '../../desktop/bridge';
import { useSettingsStore } from '../../stores/settings.store';
import { StatusDot } from '../ui/status-dot';
import { HelperCircle, HelpPanel, HintLine, SectionCard } from './help';
import { plainJargon } from './plain-copy';
import { ComboEstimateCard, ParamField, useProjectConfig } from './project-config';

const DRAFT_STATUS: Record<string, { plain: string; status: 'pass' | 'warn' | 'fail'; help: string }> = {
  plaintext: { plain: '可以正常读写', status: 'pass', help: '这份草稿没有被加密，应用能直接读和改。' },
  encrypted: {
    plain: '被剪映加密了',
    status: 'warn',
    help: '剪映把这个版本的草稿上了锁，应用只能看到基本信息；换一个剪映版本或关掉草稿加密再试。',
  },
  multitimeline: {
    plain: '里面有多个时间线',
    status: 'warn',
    help: '这份草稿在剪映里被拆成了几条时间线，应用只认最外层的结构，建议新建一份干净草稿。',
  },
  broken: { plain: '文件读不出来', status: 'fail', help: '草稿文件可能不完整或已损坏，删掉重新生成一份。' },
  empty: { plain: '文件是空的', status: 'fail', help: '草稿目录里只剩一个空壳，通常说明上次建稿中途被打断。' },
};

const formatSeconds = (ms: number | null): string => {
  if (!ms) return '—';
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return minutes > 0 ? minutes + ' 分 ' + rest + ' 秒' : rest + ' 秒';
};

function DraftInspectCard() {
  const [report, setReport] = useState<DesktopDraftInspectReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string[]>([]);

  const run = async () => {
    if (!desktop?.draftInspect) return;
    setBusy(true);
    setError('');
    try {
      const result = await desktop.draftInspect();
      setReport(result);
      if (!result.ok) setError(plainJargon(result.error || '草稿目录打不开。'));
    } catch (cause) {
      setError('没检查成功：' + plainJargon(String((cause as Error)?.message ?? cause)));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void run();
  }, []);

  const draftWarnings = report?.warnings ?? [];

  return (
    <SectionCard
      title="剪映草稿检查"
      desc="看看剪映那边的草稿应用能不能正常读写。建稿失败时，先来这里看一眼。"
      actions={
        <button type="button" onClick={() => void run()} disabled={!desktop?.draftInspect || busy} className="ui-btn ui-btn--secondary" aria-busy={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <FileSearch size={14} />}
          {busy ? '正在看…' : '检查草稿'}
        </button>
      }
    >
      {!desktop?.draftInspect && <HintLine>浏览器预览里读不到剪映草稿，请在桌面应用内检查。</HintLine>}
      {error && <HintLine tone="error">{error}</HintLine>}
      {report?.ok && (
        <div className="flex flex-wrap items-center gap-snug text-micro text-text-secondary">
          <span>共 {report.summary.total} 份草稿</span>
          <span className="text-status-success">可读写 {report.summary.plaintext}</span>
          <span className="text-status-warning">加密 {report.summary.encrypted}</span>
          <span className="text-status-warning">多时间线 {report.summary.multitimeline}</span>
          <span className="text-status-error">异常 {report.summary.broken}</span>
        </div>
      )}
      {draftWarnings.length > 0 && (
        <ul className="flex flex-col gap-micro">
          {draftWarnings.map((warning) => (
            <li key={warning} className="text-micro text-status-warning flex gap-micro">
              <AlertTriangle size={13} className="shrink-0 mt-[1px]" />
              <span>{plainJargon(warning)}</span>
            </li>
          ))}
        </ul>
      )}
      {report?.ok && report.drafts.length === 0 && (
        <HintLine>草稿目录里还没有草稿。生成一次就会出现在这里。</HintLine>
      )}
      {report?.ok && report.drafts.length > 0 && (
        <div className="flex flex-col gap-micro">
          {report.drafts.map((draft) => {
            const meta = DRAFT_STATUS[draft.status] ?? DRAFT_STATUS.broken;
            const open = expanded.indexOf(draft.path) >= 0;
            const canExpand = Boolean(draft.summary || draft.timelines);
            return (
              <div key={draft.path} className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex flex-col gap-micro">
                <button
                  type="button"
                  onClick={() => canExpand && setExpanded((list) => (open ? list.filter((p) => p !== draft.path) : [...list, draft.path]))}
                  className="flex items-center gap-tight text-left w-full"
                >
                  {canExpand ? open ? <ChevronDown size={14} className="text-text-muted" /> : <ChevronRight size={14} className="text-text-muted" /> : <span className="w-[14px]" />}
                  <StatusDot status={meta.status} />
                  <span className="text-caption text-text-primary flex-1 min-w-0 truncate">{draft.name}</span>
                  <span className="text-micro text-text-muted shrink-0">{meta.plain}</span>
                </button>
                {open && (
                  <div className="pl-comfortable flex flex-col gap-micro u-fade-in">
                    <span className="text-micro text-text-muted leading-relaxed">{meta.help}</span>
                    {draft.summary && (
                      <span className="text-micro text-text-secondary">
                        时长 {formatSeconds(draft.summary.durationMs)} · {draft.summary.segments} 个片段 · 视频轨 {draft.summary.videoTracks} · 音频轨 {draft.summary.audioTracks} · 文字轨 {draft.summary.textTracks} · 贴图轨 {draft.summary.overlayTracks}
                        {draft.summary.scaleViolations > 0 && (
                          <span className="text-status-warning"> · 有 {draft.summary.scaleViolations} 个片段画面尺寸和画布不一致</span>
                        )}
                      </span>
                    )}
                    {draft.timelines && (
                      <span className="text-micro text-text-muted">
                        里面拆成了 {draft.timelines.count} 条时间线（可读写 {draft.timelines.plaintext}，加密 {draft.timelines.encrypted}）
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}

function RuntimeCard() {
  const ffmpeg = useSettingsStore((state) => state.ffmpeg);
  const ffmpegBusy = useSettingsStore((state) => state.ffmpegBusy);
  const refreshFfmpeg = useSettingsStore((state) => state.refreshFfmpeg);
  const chooseFfmpegPath = useSettingsStore((state) => state.chooseFfmpegPath);
  const clearFfmpegPath = useSettingsStore((state) => state.clearFfmpegPath);

  const [pythonPath, setPythonPath] = useState(String(desktop?.initialConfig?.pipeline?.pythonPath ?? ''));
  const [pythonBusy, setPythonBusy] = useState(false);
  const [pythonHelp, setPythonHelp] = useState(false);

  useEffect(() => {
    if (!desktop?.ffmpegStatus) return;
    void refreshFfmpeg();
  }, [refreshFfmpeg]);

  const choosePython = async () => {
    if (!desktop?.pickFile || !desktop.setConfig) return;
    const picked = await desktop.pickFile({ title: '选择应用自带运行环境里的 Python（python.exe）' });
    if (picked.canceled || !picked.path) return;
    setPythonBusy(true);
    await desktop.setConfig({ pipeline: { pythonPath: picked.path } });
    setPythonPath(picked.path);
    setPythonBusy(false);
  };

  const resetPython = async () => {
    if (!desktop?.setConfig) return;
    setPythonBusy(true);
    await desktop.setConfig({ pipeline: { pythonPath: '' } });
    setPythonPath('');
    setPythonBusy(false);
  };

  return (
    <SectionCard
      title="运行组件位置"
      desc="正常情况下应用自己就能找到。只有在换了硬盘、装了绿色版的时候才需要手动指定。"
      actions={
        <button type="button" onClick={() => void refreshFfmpeg()} disabled={ffmpegBusy || !desktop?.ffmpegStatus} className="ui-btn ui-btn--secondary" aria-busy={ffmpegBusy}>
          {ffmpegBusy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          重新查找
        </button>
      }
    >
      <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-micro">
        <div className="flex items-center gap-tight">
          <StatusDot status={ffmpeg?.ready ? 'pass' : ffmpeg ? 'fail' : 'warn'} />
          <span className="text-caption text-text-primary flex-1">视频处理组件（ffmpeg / ffprobe）</span>
          <span className="text-micro text-text-muted">
            {ffmpeg ? (ffmpeg.ready ? '已找到' : '没找到') : '还没检查'}
          </span>
        </div>
        {ffmpeg && (
          <span className="text-micro font-mono break-all text-text-secondary">
            {ffmpeg.ffmpeg.found ? ffmpeg.ffmpeg.path : 'ffmpeg 没找到'}
            {ffmpeg.ffprobe.found ? '　·　' + ffmpeg.ffprobe.path : '　·　ffprobe 没找到'}
          </span>
        )}
        <div className="flex flex-wrap items-center gap-tight">
          <button type="button" onClick={() => void chooseFfmpegPath()} disabled={!desktop?.setFfmpegPath} className="ui-btn ui-btn--secondary">
            手动指定
          </button>
          <button type="button" onClick={() => void clearFfmpegPath()} disabled={!desktop?.setFfmpegPath} className="ui-btn ui-btn--ghost">
            <RotateCcw size={14} />
            改回自动查找
          </button>
        </div>
        <HintLine>指定之后马上生效，不用重启应用。</HintLine>
      </div>

      <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-micro">
        <div className="flex items-center gap-tight">
          <StatusDot status="pass" />
          <span className="text-caption text-text-primary flex-1">应用自带运行环境</span>
          <HelperCircle open={pythonHelp} onClick={() => setPythonHelp((open) => !open)} label="应用自带运行环境" />
        </div>
        <span className="text-micro font-mono break-all text-text-secondary">
          {pythonPath || '使用应用自带的那一份（推荐）'}
        </span>
        {pythonHelp && (
          <HelpPanel
            what="跑切条和建稿用的运行环境。应用自带一份，装好就能用。"
            when="只有在你想换成自己装的那份、或者自带的那份被杀毒软件删掉时才手动指定。"
            effect="指定哪份就用哪份；选错了会出不了片，改回「自动」就恢复。"
          />
        )}
        <div className="flex flex-wrap items-center gap-tight">
          <button type="button" onClick={() => void choosePython()} disabled={pythonBusy || !desktop?.setConfig} className="ui-btn ui-btn--secondary" aria-busy={pythonBusy}>
            {pythonBusy ? <Loader2 size={14} className="animate-spin" /> : null}
            手动指定
          </button>
          <button type="button" onClick={() => void resetPython()} disabled={pythonBusy || !desktop?.setConfig || !pythonPath} className="ui-btn ui-btn--ghost">
            <RotateCcw size={14} />
            改回自动
          </button>
        </div>
        <HintLine>改完立即生效，不用重启应用；下一次生成就用新的这一份。</HintLine>
      </div>
    </SectionCard>
  );
}

function PathsCard() {
  const materialPath = useSettingsStore((state) => state.materialPath);
  const endingPath = useSettingsStore((state) => state.endingPath);
  const outputDir = useSettingsStore((state) => state.outputDir);
  const writeCheck = useSettingsStore((state) => state.writeCheck);
  const episodes = useSettingsStore((state) => state.episodes);
  const episodeProbe = useSettingsStore((state) => state.episodeProbe);
  const setMaterialPath = useSettingsStore((state) => state.setMaterialPath);
  const setEndingPath = useSettingsStore((state) => state.setEndingPath);
  const setOutputDir = useSettingsStore((state) => state.setOutputDir);
  const browsePath = useSettingsStore((state) => state.browsePath);
  const probeMaterial = useSettingsStore((state) => state.probeMaterial);
  const verifyOutputDir = useSettingsStore((state) => state.verifyOutputDir);
  const clearNotice = useSettingsStore((state) => state.clearNotice);

  const rows = [
    {
      label: '素材目录',
      value: materialPath,
      onChange: setMaterialPath,
      extra: (
        <button type="button" onClick={() => void probeMaterial()} className="ui-btn ui-btn--ghost">
          数一下有几集
        </button>
      ),
    },
    {
      label: '片尾目录',
      value: endingPath,
      onChange: setEndingPath,
      extra: (
        <button type="button" onClick={() => browsePath('片尾目录', endingPath)} className="ui-btn ui-btn--ghost">
          选目录
        </button>
      ),
    },
    {
      label: '草稿输出目录',
      value: outputDir,
      onChange: setOutputDir,
      extra: (
        <button type="button" onClick={() => verifyOutputDir()} className="ui-btn ui-btn--ghost">
          能不能写入
        </button>
      ),
    },
  ];

  return (
    <SectionCard title="目录" desc="可以直接粘贴路径，也可以点「选目录」。改完按回车或点别处就保存。">
      {rows.map((row) => (
        <div key={row.label} className="flex flex-col gap-micro">
          <span className="text-caption text-text-secondary">{row.label}</span>
          <div className="flex flex-wrap items-center gap-tight">
            <input
              type="text"
              defaultValue={row.value}
              placeholder="例如 D:\\素材\\某部剧"
              onBlur={(event) => row.onChange(event.target.value.trim())}
              onKeyDown={(event) => {
                if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
              }}
              className="ui-field flex-1 min-w-[240px]"
            />
            <button type="button" onClick={() => browsePath(row.label, row.value)} className="ui-btn ui-btn--secondary">
              选目录
            </button>
            {row.extra}
          </div>
        </div>
      ))}
      {episodeProbe.message && (
        <HintLine tone={episodeProbe.state === 'error' ? 'error' : episodeProbe.state === 'done' ? 'ok' : 'muted'}>
          {plainJargon(episodeProbe.message)}
          {episodes.length > 0 ? '（读到 ' + episodes.length + ' 集）' : ''}
        </HintLine>
      )}
      {writeCheck === 'ok' && <HintLine tone="ok">草稿输出目录可以写入。</HintLine>}
      {writeCheck === 'error' && <HintLine tone="error">草稿输出目录写不进去，换一个自己建的文件夹。</HintLine>}
      <button type="button" onClick={clearNotice} className="self-start text-micro text-text-muted hover:text-text-secondary">
        收起提示
      </button>
    </SectionCard>
  );
}

const PRESET_LABEL: Record<string, string> = { default: '默认', count: '数量优先', rich: '丰富度优先' };

/** 高级层：全部技术参数（逐项「?」白话）、运行组件位置、目录、草稿检查、导入导出 */
export function ExpertPanel() {
  const api = useProjectConfig();
  const logRetentionDays = useSettingsStore((state) => state.logRetentionDays);
  const setLogRetentionDays = useSettingsStore((state) => state.setLogRetentionDays);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [importInfo, setImportInfo] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const schema = api.data?.schema ?? [];
  const groups = api.data?.groups ?? [];
  const config = api.data?.config ?? {};
  const normalItems = schema.filter((item) => !item.advanced);
  const advancedItems = schema.filter((item) => item.advanced);

  const exportConfig = () => {
    if (!api.data) return;
    const blob = new Blob([JSON.stringify(api.data.config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'muxi-settings.json';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const importConfig = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      const known = new Set(schema.map((item) => item.key));
      const patch: Record<string, unknown> = {};
      const unknown: string[] = [];
      for (const [key, value] of Object.entries(parsed)) {
        if (known.has(key)) patch[key] = value;
        else unknown.push(key);
      }
      setImportInfo(
        '导入了 ' + Object.keys(patch).length + ' 项' + (unknown.length ? '，另有 ' + unknown.length + ' 项不是这一版认识的，已跳过' : '') + '。',
      );
      await api.commit(patch, '导入设置');
    } catch {
      setImportInfo('这个文件读不出设置，换一个导出的 json 再试。');
    }
  };

  return (
    <div className="flex flex-col gap-base">
      <SectionCard
        title="全部参数"
        desc="每一项右边都有「?」，点开能看到它是什么、什么时候该改、改完会怎样。不确定就别动。"
        actions={
          <>
            {Object.keys(api.data?.presets ?? {}).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => void api.usePreset(name, PRESET_LABEL[name] ?? name)}
                disabled={!api.ready || api.busy}
                className="ui-btn ui-btn--ghost"
              >
                {PRESET_LABEL[name] ?? name}
              </button>
            ))}
            <button type="button" onClick={() => void api.resetDefaults()} disabled={!api.ready || api.busy} className="ui-btn ui-btn--secondary">
              <RotateCcw size={14} />
              恢复推荐值
            </button>
          </>
        }
      >
        {api.loading && (
          <span className="flex items-center gap-tight text-caption text-text-muted">
            <Loader2 size={14} className="animate-spin" />
            正在读取设置…
          </span>
        )}
        {!api.loading && !api.data && <HintLine>浏览器预览里读不到设置，请在桌面应用内查看。</HintLine>}

        {groups.map((group) => {
          const items = normalItems.filter((item) => item.group === group);
          if (items.length === 0) return null;
          return (
            <div key={group} className="flex flex-col gap-tight">
              <span className="text-caption font-medium text-text-secondary">{group}</span>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-tight">
                {items.map((item) => (
                  <ParamField
                    key={item.key}
                    item={item}
                    value={config[item.key]}
                    disabled={!api.ready || api.busy}
                    onCommit={(next) => void api.commit({ [item.key]: next }, item.label)}
                  />
                ))}
              </div>
            </div>
          );
        })}

        {advancedItems.length > 0 && (
          <div className="flex flex-col gap-tight border-t border-border-subtle pt-snug">
            <button
              type="button"
              onClick={() => setAdvancedOpen((open) => !open)}
              className="flex items-center gap-tight text-caption text-text-secondary hover:text-text-primary transition-colors self-start"
            >
              {advancedOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              高级参数（{advancedItems.length} 项，默认折叠）
              <span className="text-micro text-text-muted">一般不用动，出问题时再展开</span>
            </button>
            {advancedOpen && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-tight u-fade-in">
                {advancedItems.map((item) => (
                  <ParamField
                    key={item.key}
                    item={item}
                    value={config[item.key]}
                    disabled={!api.ready || api.busy}
                    onCommit={(next) => void api.commit({ [item.key]: next }, item.label)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {api.status.kind !== 'idle' && (
          <p className={'text-micro ' + (api.status.kind === 'ok' ? 'text-status-success' : 'text-status-error')}>
            {api.status.text}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-tight border-t border-border-subtle pt-snug">
          <button type="button" onClick={exportConfig} disabled={!api.data} className="ui-btn ui-btn--secondary">
            <Download size={14} />
            导出设置
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={!api.ready} className="ui-btn ui-btn--secondary">
            <Upload size={14} />
            导入设置
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importConfig(file);
              event.target.value = '';
            }}
          />
          <span className="text-micro text-text-muted">导出的文件不含 Key，只含参数。可以拿去另一台机器导入。</span>
        </div>
        {importInfo && <HintLine>{importInfo}</HintLine>}
      </SectionCard>

      <RuntimeCard />
      <DraftInspectCard />
      <PathsCard />

      <SectionCard title="组合预估" desc="按现在的设置和素材，大概能出多少条。跑过 AI 之后这里的数字会更接近实际。">
        <ComboEstimateCard api={api} />
      </SectionCard>

      <SectionCard title="运行日志" desc="每次生成都会留一份日志，出问题时便于查。">
        <div className="flex items-center gap-tight">
          <span className="text-caption text-text-secondary">保留最近</span>
          <input
            type="number"
            min={1}
            max={90}
            defaultValue={logRetentionDays}
            onBlur={(event) => setLogRetentionDays(Math.min(90, Math.max(1, Number(event.target.value) || 7)))}
            className="ui-field w-[96px]"
          />
          <span className="text-caption text-text-secondary">天</span>
        </div>
        <HintLine>超过天数的旧日志会被自动清掉，不占空间。</HintLine>
      </SectionCard>
    </div>
  );
}
