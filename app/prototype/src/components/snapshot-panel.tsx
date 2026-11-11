import { useEffect } from 'react';
import { Dialog } from 'radix-ui';
import { useSnapshotStore } from '../stores/snapshot.store';
import { PathText } from './ui/path-text';
import { EmptyState } from './ui/empty-state';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  Clock,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  History,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';

interface SnapshotPanelProps {
  projectId: string;
  projectTitle: string;
  onClose: () => void;
}

/** bytes → 中文可读体积；B/KB/MB 按大小自动进位 */
const sizeText = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes < 0) return '未知';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

/** ISO 时间 → 本地「YYYY-MM-DD HH:mm」读数 */
const localTime = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * 快照面板：数据全部来自桌面主进程真实扫描的 workDir/snapshot（snapshot.store），
 * 渲染层不造任何演示数据。没跑过产线或本次没产出快照 → 明确空态。
 */
export function SnapshotPanel({ projectId, projectTitle, onClose }: SnapshotPanelProps) {
  const snapshots = useSnapshotStore((s) => s.snapshots);
  const plan = useSnapshotStore((s) => s.plan);
  const workDir = useSnapshotStore((s) => s.workDir);
  const loading = useSnapshotStore((s) => s.loading);
  const error = useSnapshotStore((s) => s.error);
  const emptyReason = useSnapshotStore((s) => s.emptyReason);
  const missing = useSnapshotStore((s) => s.missing);
  const refresh = useSnapshotStore((s) => s.refresh);

  // 面板挂载即读取真实快照（projectId 目前未参与过滤：主进程按 workDir 全量返回）
  useEffect(() => {
    void refresh();
    // 仅挂载时读取一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
                <span className="text-caption text-text-muted">
                  项目「{projectTitle}」· 快照（{projectId || '未关联项目'}）
                </span>
                <Dialog.Title asChild>
                  <span className="text-body font-semibold text-text-primary">产线明文快照</span>
                </Dialog.Title>
              </div>
              <div className="flex items-center gap-micro shrink-0">
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated"
                  title="重新扫描快照目录"
                  aria-label="重新扫描快照目录"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <Dialog.Close
                  asChild
                  className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated"
                >
                  <button type="button" title="关闭快照面板" aria-label="关闭快照面板">
                    <X className="w-4 h-4" />
                  </button>
                </Dialog.Close>
              </div>
            </header>

            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {loading ? (
                /* 读取中 */
                <div className="flex-1 flex flex-col items-center justify-center gap-snug text-text-muted">
                  <Loader2 className="w-5 h-5 animate-spin text-brand-primary" />
                  <span className="text-caption">正在扫描产线快照目录…</span>
                </div>
              ) : error ? (
                /* 桥接调用失败：错误态，带重试 */
                <div className="flex-1 flex flex-col items-center justify-center p-comfortable">
                  <EmptyState
                    icon={<AlertCircle className="w-5 h-5 text-status-error" />}
                    title="快照读取失败"
                    description={error}
                    action={
                      <button type="button" className="ui-btn ui-btn--secondary" onClick={() => void refresh()}>
                        <RefreshCw className="w-3.5 h-3.5" />
                        重试
                      </button>
                    }
                  />
                </div>
              ) : snapshots.length === 0 ? (
                /* 空态：没跑过产线 / 本次产线没产出快照 / 浏览器直开 */
                <div className="flex-1 flex flex-col items-center justify-center p-comfortable">
                  <EmptyState
                    icon={<FolderOpen className="w-5 h-5 text-text-muted" />}
                    title="暂无快照"
                    description={emptyReason || '尚未运行产线或本次产线未产出快照。运行一次产线并完成建稿后，明文快照会自动落在产线工作目录的 snapshot/ 下。'}
                  />
                </div>
              ) : (
                /* 有产物：列表 */
                <div className="flex-1 min-h-0 overflow-y-auto p-snug flex flex-col gap-snug">
                  {/* 整次产线共用的切点表 */}
                  <div className="rounded-lg border border-border-subtle bg-surface-base px-snug py-snug flex items-center gap-snug">
                    <FileSpreadsheet className="w-4 h-4 text-brand-primary shrink-0" />
                    <div className="flex flex-col gap-micro min-w-0">
                      <span className="text-caption font-semibold text-text-primary">
                        切点表 plan.tsv{plan ? '' : '（缺失）'}
                      </span>
                      {plan ? (
                        <span className="text-micro text-text-muted font-mono u-num">
                          {sizeText(plan.size)} · 整次产线共用一份
                        </span>
                      ) : (
                        <span className="text-micro text-text-muted">快照目录里没有 plan.tsv</span>
                      )}
                    </div>
                    {plan && (
                      <span className="ml-auto text-micro flex items-center gap-micro text-status-success shrink-0">
                        <Check className="w-3 h-3" />
                        已落盘
                      </span>
                    )}
                  </div>

                  {missing.length > 0 && (
                    <div className="rounded-md border border-status-warning/30 bg-status-warning/[0.06] px-snug py-tight flex items-start gap-snug">
                      <AlertTriangle className="w-3.5 h-3.5 text-status-warning mt-micro shrink-0" />
                      <span className="text-micro text-text-secondary leading-relaxed">
                        部分内容读取失败（已如实跳过）：{missing.join('；')}
                      </span>
                    </div>
                  )}

                  {snapshots.map((snap, i) => (
                    <div
                      key={snap.id}
                      className="u-stagger-in rounded-lg border border-border-subtle bg-surface-base px-snug py-snug flex flex-col gap-micro"
                      style={{ animationDelay: `${i * 22}ms` }}
                    >
                      <div className="flex items-center gap-snug min-w-0">
                        <Camera className="w-4 h-4 text-brand-primary shrink-0" />
                        <span className="text-caption font-semibold text-text-primary font-mono truncate">{snap.label}</span>
                        <span className="text-micro text-text-muted font-mono shrink-0 flex items-center gap-micro">
                          <Clock className="w-2.5 h-2.5" />
                          {localTime(snap.createdAt)}
                        </span>
                        <span className="ml-auto text-micro text-text-muted u-num shrink-0">{sizeText(snap.sizeBytes)}</span>
                      </div>

                      <div className="flex items-center gap-micro flex-wrap">
                        <span
                          className={`px-micro py-micro rounded-sm border text-micro flex items-center gap-micro ${
                            snap.hasPlan
                              ? 'border-status-success/40 bg-status-success/10 text-status-success'
                              : 'border-status-warning/40 bg-status-warning/10 text-status-warning'
                          }`}
                        >
                          <FileText className="w-2.5 h-2.5" />
                          plan.tsv {snap.hasPlan ? '有' : '无'}
                        </span>
                        <span className="text-micro text-text-muted">{snap.files.length} 个顶层文件</span>
                        <span className="ml-auto text-micro text-text-muted truncate min-w-0 max-w-[360px]">
                          <PathText path={snap.dirPath} maxChars={52} />
                        </span>
                      </div>

                      {snap.files.length > 0 && (
                        <div className="flex flex-col gap-micro">
                          {snap.files.map((file) => (
                            <div
                              key={file.path}
                              className="flex items-center gap-snug text-micro text-text-muted min-w-0"
                            >
                              <FileText className="w-2.5 h-2.5 shrink-0" />
                              <span className="font-mono truncate min-w-0">{file.name}</span>
                              <span className="ml-auto u-num shrink-0">{sizeText(file.size)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}

                  {workDir && (
                    <div className="px-snug py-tight border-t border-border-subtle flex items-start gap-snug shrink-0">
                      <span className="text-micro text-text-muted leading-relaxed min-w-0">
                        快照根目录：
                        <PathText path={workDir} maxChars={72} />
                        ；剪映打开并保存后草稿会变密文，这里保留的是产线落盘的明文副本，只增不改。
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
