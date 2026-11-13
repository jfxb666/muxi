/**
 * 左栏「工程结构」（PRD 5.5）：三阶段自适应列表，点击只切选中对象，不跳页。
 * 数据全部来自 store 的真实 tags / points / estimate；没有数据就显示空态。
 */
import { ChevronRight } from 'lucide-react';
import { useOneclickStore } from '../../stores/oneclick.store';
import { fmtMMSS } from '../../utils/cut-mapping';

const ROW =
  'group flex w-full items-center gap-snug rounded-md px-snug py-tight text-left transition-colors u-focus hover:bg-surface-elevated';

function EpisodeRows({ withCounts }: { withCounts: boolean }) {
  const tags = useOneclickStore((s) => s.tags);
  const points = useOneclickStore((s) => s.points);
  const activeEpisode = useOneclickStore((s) => s.activeEpisode);
  const setActiveEpisode = useOneclickStore((s) => s.setActiveEpisode);
  const setStage = useOneclickStore((s) => s.setStage);
  const episodes = tags?.episodes ?? [];

  if (episodes.length === 0) {
    return <p className="px-snug py-base text-caption text-text-muted">还没有分集。先在素材阶段导入目录。</p>;
  }

  return (
    <ul className="flex flex-col gap-micro">
      {episodes.map((episode) => {
        const active = episode.episode === activeEpisode;
        const pointCount = points.filter((p) => p.episode === episode.episode).length;
        const analyzed = pointCount > 0;
        const probed = episode.durationSec !== null;
        const dotClass = analyzed ? 'bg-status-success' : probed ? 'bg-status-warning' : 'bg-status-error/70';
        return (
          <li key={episode.episode}>
            <button
              type="button"
              onClick={() => setActiveEpisode(episode.episode)}
              className={`${ROW} ${active ? 'bg-surface-elevated' : ''}`}
              data-active={active ? 'true' : 'false'}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
              />
              <span className="shrink-0 text-caption font-medium text-text-primary u-num">
                E{String(episode.episode).padStart(2, '0')}
              </span>
              <span className="min-w-0 flex-1 truncate text-micro text-text-muted">
                {withCounts
                  ? `高光 ${episode.highlightCount} · 钩子 ${episode.hookCount}`
                  : fmtMMSS(episode.durationSec)}
              </span>
              <span className="shrink-0 text-micro text-text-muted u-num">{pointCount || ''}</span>
              {analyzed ? (
                <ChevronRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-text-muted opacity-0 transition-opacity group-hover:opacity-100"
                />
              ) : null}
            </button>
            {active && analyzed ? (
              <button
                type="button"
                onClick={() => setStage(2)}
                className="ml-base mt-micro text-micro font-medium text-brand-primary hover:underline"
              >
                去打点 →
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function ComboRows() {
  const estimate = useOneclickStore((s) => s.estimate);
  const selection = useOneclickStore((s) => s.selection);
  const setSelection = useOneclickStore((s) => s.setSelection);
  const combos = estimate?.combos ?? [];

  if (combos.length === 0) {
    return <p className="px-snug py-base text-caption text-text-muted">还没有组合。先在打点阶段保留至少 1 个点。</p>;
  }

  return (
    <ul className="flex flex-col gap-micro">
      {combos.map((combo) => {
        const active = selection.includes(combo.no);
        return (
          <li key={combo.no}>
            <button
              type="button"
              onClick={() => setSelection([combo.no])}
              className={`${ROW} ${active ? 'bg-surface-elevated' : ''}`}
              data-active={active ? 'true' : 'false'}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-brand-primary' : 'bg-text-muted/50'}`}
              />
              <span className="shrink-0 text-caption font-medium text-text-primary u-num">
                #{String(combo.no).padStart(2, '0')}
              </span>
              <span className="min-w-0 flex-1 truncate text-micro text-text-muted u-num">
                E{combo.startEpisode}–E{combo.endEpisode}
              </span>
              <span className="shrink-0 text-micro text-text-muted u-num">
                {((combo.endMs - combo.startMs) / 1000).toFixed(1)}s
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function WorkspaceRail() {
  const stage = useOneclickStore((s) => s.stage);
  const tags = useOneclickStore((s) => s.tags);
  const points = useOneclickStore((s) => s.points);
  const estimate = useOneclickStore((s) => s.estimate);

  const episodes = tags?.episodes ?? [];
  const analyzed = episodes.filter((e) => e.pointCount > 0).length;
  const totalPoints = points.length;
  const comboCount = estimate?.combos.length ?? 0;

  const stats =
    stage === 1
      ? `已分析 ${analyzed}/${episodes.length}`
      : stage === 2
        ? `本季 ${totalPoints} 点`
        : `${comboCount} 条 · ${estimate?.available ?? 0} 可用`;

  return (
    <>
      <div className="flex flex-col gap-micro rounded-md border border-border-subtle bg-surface-raised p-snug">
        <span className="text-caption font-semibold text-text-primary">工程结构</span>
        <span className="text-micro text-text-muted u-num">{stats}</span>
      </div>
      <div className="rounded-md border border-border-subtle bg-surface-raised p-snug">
        {stage === 1 ? <EpisodeRows withCounts={false} /> : null}
        {stage === 2 ? <EpisodeRows withCounts /> : null}
        {stage === 3 ? <ComboRows /> : null}
      </div>
    </>
  );
}
