/**
 * 素材面板(v3.1 Task 11):列出当前工程真实分集与标记数;
 * 目录失效时给真实原因与"重新选择素材目录",重选走 pickDirectory + 真实重开工程。
 */
import { useEffect, useState, type JSX } from 'react';
import { FolderSearch, RefreshCw } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useSelectionStore } from '../../stores/selection.store';
import { Badge, Button, Overlay } from '../lumen/ui';

interface EpisodeRow {
  episode: number;
  durationSec: number;
  highlightCount: number;
  hookCount: number;
  pointCount: number;
}

export function MaterialPanel({ open, onClose }: { open: boolean; onClose: () => void }): JSX.Element {
  const projectId = useSelectionStore((state) => state.projectId);
  const title = useSelectionStore((state) => state.title);
  const materialDir = useSelectionStore((state) => state.materialDir);
  const updateProject = useSelectionStore((state) => state.updateProject);
  const [episodes, setEpisodes] = useState<EpisodeRow[]>([]);
  const [reason, setReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !projectId) return;
    setLoading(true);
    setReason(null);
    void (async () => {
      const result = await desktop?.materialTags?.().catch(() => null);
      if (!result) {
        setEpisodes([]);
        setReason('读不到素材清单:桌面桥不可用。');
      } else if (!result.ok) {
        setEpisodes([]);
        setReason(result.reason || '素材清单读取失败。');
      } else {
        setEpisodes(
          (result.episodes ?? []).map((ep) => ({
            episode: ep.episode,
            durationSec: ep.durationSec ?? 0,
            highlightCount: ep.highlightCount,
            hookCount: ep.hookCount,
            pointCount: ep.pointCount,
          })),
        );
        setReason(null);
      }
      setLoading(false);
    })();
  }, [open, projectId]);

  const reselect = async () => {
    const picked = await desktop?.pickDirectory?.().catch(() => null);
    if (!picked || picked.canceled || !picked.path) return;
    const checked = await desktop?.checkDirectory?.(picked.path).catch(() => null);
    if (checked && !checked.ok) {
      setReason(checked.error || '这个目录不可用。');
      return;
    }
    setBusy(true);
    const opened = projectId ? await desktop?.projectOpen?.({ projectId }).catch(() => null) : null;
    setBusy(false);
    if (opened && opened.ok && opened.project) {
      updateProject({ materialDir: picked.path, title: opened.project.title });
      setReason(null);
    } else {
      setReason('素材目录已选好,但工程没有成功打开;请在工程库重新打开这部作品。');
    }
  };

  return (
    <Overlay open={open} label="素材" onClose={onClose} className="max-w-2xl">
      <div className="flex flex-col gap-4">
        <header className="flex flex-col gap-1">
          <h2 className="font-title text-title-sm text-ink">素材</h2>
          <p className="text-micro break-all text-ink-muted">{materialDir || title || '尚未打开工程'}</p>
        </header>

        {loading ? <p className="text-caption text-ink-muted">正在读取分集…</p> : null}

        {!loading && reason ? (
          <div role="alert" className="flex flex-col gap-3 rounded-md border border-danger-soft bg-danger-soft/40 p-4 text-caption text-danger">
            <span>{reason}</span>
            <Button variant="secondary" onClick={() => void reselect()} disabled={busy} aria-label="重新选择素材目录">
              <FolderSearch size={16} strokeWidth={1.75} aria-hidden="true" />
              重新选择素材目录
            </Button>
          </div>
        ) : null}

        {!loading && !reason && episodes.length === 0 ? (
          <p className="rounded-md border border-paper-muted bg-paper-soft px-4 py-6 text-center text-caption text-ink-muted">
            这部作品还没有可用的分集。重新选择素材目录后再扫描。
          </p>
        ) : null}

        {episodes.length > 0 ? (
          <>
            <ul className="flex max-h-80 flex-col divide-y divide-paper-muted overflow-y-auto" aria-label="分集列表">
              {episodes.map((ep) => (
                <li key={ep.episode} className="flex flex-wrap items-center justify-between gap-2 py-2" data-episode={ep.episode}>
                  <span className="text-body text-ink">{`第 ${ep.episode} 集`}</span>
                  <span className="lumen-numeric text-micro text-ink-muted">{formatDuration(ep.durationSec)}</span>
                  <span className="flex flex-wrap items-center gap-2 text-micro">
                    <Badge variant="neutral">{`高光 ${ep.highlightCount}`}</Badge>
                    <Badge variant="neutral">{`钩子 ${ep.hookCount}`}</Badge>
                    <Badge variant="info">{`标记 ${ep.pointCount}`}</Badge>
                  </span>
                </li>
              ))}
            </ul>
            <Button variant="secondary" onClick={() => void reselect()} disabled={busy} aria-label="重新选择素材目录">
              <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
              重新选择素材目录
            </Button>
          </>
        ) : null}
      </div>
    </Overlay>
  );
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}