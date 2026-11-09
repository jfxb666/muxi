import { useMemo, useState } from 'react';
import { Dialog } from 'radix-ui';
import { useAppStore } from '../stores/app.store';
import { useSnapshotStore } from '../stores/snapshot.store';
import { useStartStore } from '../stores/start.store';
import { buildSnapshotPreflightField } from '../utils/snapshot-payload';
import { PathText } from './ui/path-text';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  Clock,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  History,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react';

interface SnapshotPanelProps {
  projectId: string;
  projectTitle: string;
  onClose: () => void;
}

type ArtifactKey = 'plain' | 'table' | 'report';

const ARTIFACT_LABEL: Record<ArtifactKey, string> = {
  plain: '明文草稿快照',
  table: '切点表',
  report: '建稿报告',
};

/** 快照目前未关联预检报告产物;接上真实报告后传入即可,绝不写死兜底结论 */
const SNAPSHOT_PREFLIGHT_REPORT = null;

const downloadText = (fileName: string, content: string, mime = 'text/plain;charset=utf-8') => {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
};

export function SnapshotPanel({ projectId, projectTitle, onClose }: SnapshotPanelProps) {
  const cuts = useAppStore((s) => s.timelineCuts);
  const versions = useSnapshotStore((s) => s.versions);
  const snapshots = useSnapshotStore((s) => s.snapshots);
  const rebuild = useSnapshotStore((s) => s.rebuild);
  const createSnapshot = useSnapshotStore((s) => s.createSnapshot);
  const markEncrypted = useSnapshotStore((s) => s.markEncrypted);
  const markProjectRebuilt = useStartStore((s) => s.markProjectRebuilt);
  const showToast = useStartStore((s) => s.showToast);

  const projectVersions = versions.filter((v) => v.projectId === projectId);
  const projectSnapshots = snapshots.filter((s) => s.projectId === projectId);

  const [selectedVersion, setSelectedVersion] = useState(projectVersions[projectVersions.length - 1]?.id ?? '');
  const [confirming, setConfirming] = useState(false);
  const [artifact, setArtifact] = useState<{ snapshotId: string; key: ArtifactKey } | null>(null);

  const activeSnapshot = projectSnapshots.find((s) => s.id === artifact?.snapshotId) ?? null;

  const artifacts = useMemo(() => {
    if (!activeSnapshot) return '';
    if (artifact?.key === 'table') {
      const header = '条号,起集-止集,时长,片尾段,开场句,结尾句';
      const rows = cuts.map((c) => `T${c.index},${c.epRange},${c.duration},${c.endingName},"${c.startLine}","${c.endLine}"`);
      return [header, ...rows].join('\n');
    }
    if (artifact?.key === 'plain') {
      return JSON.stringify(
        {
          project: projectTitle,
          version: activeSnapshot.versionLabel,
          generatedAt: activeSnapshot.createdAt,
          draft: 'draft_content.json（明文，脚本可直接改；剪映打开保存后转密文）',
          tracks: cuts.map((c) => ({
            no: `T${c.index}`,
            epRange: c.epRange,
            duration: c.duration,
            endingSegment: c.endingName,
            startLine: c.startLine,
            endLine: c.endLine,
          })),
        },
        null,
        2,
      );
    }
    return JSON.stringify(
      {
        project: projectTitle,
        version: activeSnapshot.versionLabel,
        acceptance: activeSnapshot.report,
        timeline: { tracks: cuts.length, endings: new Set(cuts.map((c) => c.endingName)).size },
        preflight: buildSnapshotPreflightField(SNAPSHOT_PREFLIGHT_REPORT),
        snapshotState: activeSnapshot.state,
      },
      null,
      2,
    );
  }, [activeSnapshot, artifact, cuts, projectTitle]);

  const handleRebuild = () => {
    const result = rebuild(projectId, selectedVersion);
    if (!result) return;
    markProjectRebuilt(projectId, result.version.label);
    showToast(`已基于 ${projectVersions.find((v) => v.id === selectedVersion)?.label ?? ''} 整份重建为 ${result.version.label}，旧草稿未被覆盖`);
    setConfirming(false);
    setSelectedVersion(result.version.id);
  };

  const handleSnapshot = () => {
    const snap = createSnapshot(projectId, cuts.length);
    showToast(`已留明文快照 ${snap.versionLabel}（${snap.cutsCount} 条）`);
  };

  const targetVersion = projectVersions.find((v) => v.id === selectedVersion);

  // 页面按 snapshotProject 条件挂载本组件;Radix 承担焦点圈定 / Esc / 遮罩点击关闭
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="u-overlay-in fixed inset-0 z-[60] bg-black/60" />
        {/* Content 只做全屏定位壳(pointer-events 穿透到遮罩);面板由内层承担,焦点圈定范围是整层 */}
        <Dialog.Content
          aria-describedby={undefined}
          className="ui-dlg-panel fixed inset-0 z-[60] flex items-center justify-center p-base pointer-events-none"
        >
          <div className="u-scale-in pointer-events-auto relative w-[920px] max-w-[96vw] max-h-[90vh] bg-surface-raised border border-border-subtle rounded-lg shadow-xl flex flex-col overflow-hidden">
            <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
              <div className="flex flex-col gap-micro min-w-0">
                <span className="text-caption text-text-muted">项目「{projectTitle}」· 快照与重建</span>
                <Dialog.Title asChild>
                  <span className="text-body font-semibold text-text-primary">明文快照 · 切点表 · 整份重建</span>
                </Dialog.Title>
              </div>
              <Dialog.Close
                asChild
                className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated shrink-0"
              >
                <button type="button" title="关闭快照与重建" aria-label="关闭快照与重建">
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </header>

            <div className="px-base py-tight border-b border-border-subtle bg-status-warning/[0.05] flex items-start gap-snug shrink-0">
              <Lock className="w-3.5 h-3.5 text-status-warning mt-micro shrink-0" />
              <span className="text-micro text-text-secondary leading-relaxed">
                产品规则：剪映打开并保存后草稿会变密文，脚本无法再改。所以改稿一律走
                <span className="text-brand-primary font-semibold">「改切点表 → 整份重建 → 新草稿」</span>
                ，不覆盖旧草稿；旧草稿的快照保留为只读历史。
              </span>
            </div>

            <div className="flex-1 min-h-0 flex">
              {/* 左：切点表版本 */}
              <div className="w-[300px] border-r border-border-subtle flex flex-col min-h-0 shrink-0">
                <div className="px-snug py-micro border-b border-border-subtle flex items-center gap-micro shrink-0">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-brand-primary" />
                  <span className="text-caption font-semibold text-text-primary">切点表版本（{projectVersions.length}）</span>
                </div>
                <div className="flex-1 overflow-y-auto p-snug flex flex-col gap-micro">
                  {projectVersions.map((v, i) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setSelectedVersion(v.id);
                        setConfirming(false);
                      }}
                      className={`u-press u-stagger-in text-left rounded-md border px-snug py-micro flex flex-col gap-micro transition-colors ${
                        selectedVersion === v.id
                          ? 'border-brand-primary bg-brand-primary/[0.08]'
                          : 'border-border-subtle bg-surface-base hover:border-border-strong'
                      }`}
                      style={{ animationDelay: `${i * 18}ms` }}
                    >
                      <div className="flex items-center justify-between gap-micro">
                        <span className="text-caption font-semibold text-text-primary font-mono">{v.label}</span>
                        <span className="text-micro text-text-muted u-num">{v.cutsCount} 条</span>
                      </div>
                      <span className="text-micro text-text-muted leading-snug">{v.note}</span>
                      <span className="text-micro text-text-muted/70 font-mono flex items-center gap-micro">
                        <Clock className="w-2.5 h-2.5" />
                        {v.createdAt}
                      </span>
                    </button>
                  ))}
                  {projectVersions.length === 0 && (
                    <span className="text-micro text-text-muted">该项目还没有切点表版本。</span>
                  )}
                </div>

                <div className="p-snug border-t border-border-subtle flex flex-col gap-micro shrink-0">
                  {confirming ? (
                    <>
                      <span className="text-micro text-status-warning leading-relaxed">
                        将基于 {targetVersion?.label} 整份重建为新版本，旧草稿不被覆盖、旧快照保留。确认？
                      </span>
                      <div className="flex items-center gap-micro">
                        <button
                          type="button"
                          onClick={handleRebuild}
                          className="flex-1 py-micro rounded-sm bg-brand-primary text-text-inverse text-micro font-semibold hover:brightness-110 transition-all"
                        >
                          确认重建
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirming(false)}
                          className="flex-1 py-micro rounded-sm border border-border-subtle text-micro text-text-secondary hover:text-text-primary transition-colors"
                        >
                          取消
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!targetVersion}
                        onClick={() => setConfirming(true)}
                        className={`w-full py-tight rounded-sm text-caption font-semibold flex items-center justify-center gap-micro transition-all ${
                          targetVersion
                            ? 'bg-brand-primary text-text-inverse hover:brightness-110 active:scale-[0.98]'
                            : 'bg-surface-elevated text-text-muted border border-border-subtle opacity-60 cursor-not-allowed'
                        }`}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        基于此版本重建
                      </button>
                      <button
                        type="button"
                        onClick={handleSnapshot}
                        className="w-full py-micro rounded-sm border border-border-subtle text-micro text-text-secondary hover:text-text-primary transition-colors flex items-center justify-center gap-micro"
                      >
                        <Camera className="w-3 h-3" />
                        为当前版本留明文快照
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* 右：历史快照 */}
              <div className="flex-1 min-w-0 flex flex-col">
                <div className="px-snug py-micro border-b border-border-subtle flex items-center gap-micro shrink-0">
                  <History className="w-3.5 h-3.5 text-brand-primary" />
                  <span className="text-caption font-semibold text-text-primary">历史草稿快照（{projectSnapshots.length}）</span>
                  <span className="ml-auto text-micro text-text-muted">只增不改 · 不可删除旧版本</span>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-snug flex flex-col gap-snug">
                  {projectSnapshots.map((snap, i) => (
                    <div
                      key={snap.id}
                      className="u-stagger-in rounded-lg border border-border-subtle bg-surface-base px-snug py-snug flex flex-col gap-micro"
                      style={{ animationDelay: `${i * 22}ms` }}
                    >
                      <div className="flex items-center gap-snug">
                        <span className="text-caption font-semibold text-text-primary font-mono">{snap.versionLabel}</span>
                        <span
                          className={`px-micro py-micro rounded-sm border text-micro flex items-center gap-micro ${
                            snap.state === '明文'
                              ? 'border-status-success/40 bg-status-success/10 text-status-success'
                              : 'border-border-subtle bg-surface-elevated text-text-muted'
                          }`}
                        >
                          {snap.state === '明文' ? <FileText className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                          {snap.state}
                        </span>
                        <span className="text-micro text-text-muted font-mono">{snap.createdAt}</span>
                        <span className="ml-auto text-micro text-text-muted u-num">{snap.cutsCount} 条</span>
                      </div>

                      <div className="grid grid-cols-4 gap-micro text-micro text-text-muted">
                        <span>结尾唯一 <b className="text-text-secondary font-mono">{snap.report.endingUnique}</b></span>
                        <span>复用 <b className="text-text-secondary font-mono">{snap.report.reuse}</b></span>
                        <span>总时长 <b className="text-text-secondary font-mono">{snap.report.totalDuration}</b></span>
                        <span className="truncate">验收 <b className="text-text-secondary">{snap.report.conflicts}</b></span>
                      </div>

                      <div className="flex items-center gap-micro flex-wrap">
                        {(['plain', 'table', 'report'] as const).map((key) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setArtifact({ snapshotId: snap.id, key })}
                            className="u-press px-snug py-micro rounded-sm border border-border-subtle text-micro text-text-secondary hover:text-brand-primary hover:border-brand-primary/50 transition-colors flex items-center gap-micro"
                          >
                            {key === 'table' ? (
                              <FileSpreadsheet className="w-2.5 h-2.5" />
                            ) : key === 'report' ? (
                              <FileJson className="w-2.5 h-2.5" />
                            ) : (
                              <FileText className="w-2.5 h-2.5" />
                            )}
                            查看{ARTIFACT_LABEL[key]}
                          </button>
                        ))}
                        {snap.state === '明文' && (
                          <button
                            type="button"
                            onClick={() => {
                              markEncrypted(snap.id);
                              showToast(`${snap.versionLabel} 已标记为剪映保存（密文），后续只能基于它重建`);
                            }}
                            className="u-press ml-auto px-snug py-micro rounded-sm border border-status-warning/40 text-micro text-status-warning hover:bg-status-warning/10 transition-colors"
                          >
                            剪映已保存（转密文）
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {projectSnapshots.length === 0 && (
                    <span className="text-micro text-text-muted">还没有快照；建稿后会自动留一份明文快照 + 切点表 + 建稿报告。</span>
                  )}
                </div>

                <div className="px-snug py-tight border-t border-border-subtle flex items-start gap-snug shrink-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-status-warning mt-micro shrink-0" />
                  <span className="text-micro text-text-muted leading-relaxed">
                    重建不会动素材与归一化副本，也不会删除任何旧快照；新草稿落到新的版本目录，剪映里看到的是多一份草稿。
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 详情层(第二级):嵌套 Dialog,Esc/遮罩先关详情,再按 Esc 才关面板 */}
          {artifact && activeSnapshot && (
            <Dialog.Root
              open
              onOpenChange={(open) => {
                if (!open) setArtifact(null);
              }}
            >
              <Dialog.Portal>
                <Dialog.Overlay className="u-overlay-in fixed inset-0 z-[70] bg-black/70" />
                <Dialog.Content
                  aria-describedby={undefined}
                  className="ui-dlg-panel fixed inset-0 z-[70] flex items-center justify-center p-base pointer-events-none"
                >
                  <div className="u-scale-in pointer-events-auto relative w-[720px] max-w-[94vw] max-h-[84vh] bg-surface-raised border border-border-subtle rounded-lg shadow-xl flex flex-col overflow-hidden">
                    <header className="px-base py-snug border-b border-border-subtle flex items-center justify-between gap-base shrink-0">
                      <div className="flex flex-col gap-micro min-w-0">
                        <span className="text-caption text-text-muted">
                          {activeSnapshot.versionLabel} · {activeSnapshot.createdAt}
                        </span>
                        <Dialog.Title asChild>
                          <span className="text-body font-semibold text-text-primary">{ARTIFACT_LABEL[artifact.key]}</span>
                        </Dialog.Title>
                      </div>
                      <div className="flex items-center gap-micro">
                        <button
                          type="button"
                          onClick={() =>
                            downloadText(
                              `${projectTitle}_${activeSnapshot.versionLabel}_${
                                artifact.key === 'table' ? 'cut-table.csv' : artifact.key === 'plain' ? 'draft_content.json' : 'build-report.json'
                              }`,
                              artifacts,
                              artifact.key === 'table' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
                            )
                          }
                          className="px-snug py-micro rounded-sm border border-border-subtle text-micro text-text-secondary hover:text-brand-primary hover:border-brand-primary/50 transition-colors flex items-center gap-micro"
                        >
                          <Download className="w-3 h-3" />
                          下载
                        </button>
                        <Dialog.Close
                          asChild
                          className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated"
                        >
                          <button type="button" title="关闭" aria-label="关闭详情">
                            <X className="w-4 h-4" />
                          </button>
                        </Dialog.Close>
                      </div>
                    </header>
                    <pre className="flex-1 min-h-0 overflow-auto p-snug text-micro leading-relaxed text-text-secondary font-mono bg-surface-base whitespace-pre">
                      {artifacts}
                    </pre>
                    <footer className="px-base py-micro border-t border-border-subtle flex items-center justify-between gap-base shrink-0 min-w-0">
                      <span className="text-micro truncate min-w-0">
                        <PathText
                          path={
                            artifact.key === 'table'
                              ? activeSnapshot.tablePath
                              : artifact.key === 'plain'
                                ? activeSnapshot.plainPath
                                : activeSnapshot.reportPath
                          }
                          maxChars={72}
                        />
                      </span>
                      <span className="text-micro flex items-center gap-micro text-status-success">
                        <Check className="w-2.5 h-2.5" />
                        明文可改
                      </span>
                    </footer>
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
