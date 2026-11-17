/**
 * 打点质量面板（W1.4 E4）：打点工位（stage 2）右栏常驻。
 * - 本集点数 / 全剧聚合覆盖率环 / 密度条 / 低密度预警建议；
 * - 数据全部来自 store 真实切片（points + tags 的 probe 实测时长），不伪造；
 * - 无桌面桥或无数据时给出如实的空态，不显示假 0%。
 */
import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useOneclickStore } from '../../stores/oneclick.store';
import { deriveMarkerQuality } from '../../utils/marker-quality';
import { SectionCard } from '../settings/help';

/** 覆盖率环：SVG 描边圆环，0-100%；无数据显示灰环 + 「待探测」 */
function CoverageRing({ pct }: { pct: number | null }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const clamped = pct === null ? 0 : Math.max(0, Math.min(100, pct));
  const dash = (clamped / 100) * circumference;
  return (
    <div className="relative flex h-[72px] w-[72px] shrink-0 items-center justify-center">
      <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="32" cy="32" r={radius} fill="none" stroke="hsl(var(--color-border-subtle))" strokeWidth="6" />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="hsl(var(--color-brand-primary))"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
          className="transition-[stroke-dasharray] duration-300"
        />
      </svg>
      <span className="absolute text-center leading-none">
        <span className="block text-body-sm font-bold text-text-primary" data-testid="coverage-value">
          {pct === null ? '—' : `${Math.round(pct)}%`}
        </span>
        <span className="mt-micro block text-micro text-text-muted">{pct === null ? '待探测' : '覆盖率'}</span>
      </span>
    </div>
  );
}

export function MarkerQualityPanel() {
  const points = useOneclickStore((s) => s.points);
  const tags = useOneclickStore((s) => s.tags);
  const activeEpisode = useOneclickStore((s) => s.activeEpisode);

  const episodes = React.useMemo(
    () =>
      (tags?.episodes ?? []).map((episodeTag) => ({
        episode: episodeTag.episode,
        durationSec: episodeTag.durationSec,
      })),
    [tags],
  );

  const quality = React.useMemo(() => deriveMarkerQuality({ points, episodes }), [points, episodes]);
  const current = quality.episodes.find((row) => row.episode === activeEpisode) ?? null;
  const probedCount = episodes.filter((e) => e.durationSec).length;

  return (
    <SectionCard
      title="打点质量"
      desc="覆盖率 = 打点覆盖秒数 ÷ 实测总时长；密度 = 每 10 分钟点数。"
    >
      <div className="flex flex-col gap-snug" data-testid="marker-quality-panel">
        <div className="flex items-center gap-base">
          <CoverageRing pct={quality.coveragePct} />
          <div className="flex min-w-0 flex-1 flex-col gap-micro">
            <div className="flex items-baseline justify-between gap-snug">
              <span className="text-caption text-text-secondary">本集（第 {activeEpisode || '—'} 集）</span>
              <span className="text-caption font-semibold text-text-primary" data-testid="episode-point-count">
                {current ? `${current.pointCount} 点` : '—'}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-snug">
              <span className="text-caption text-text-secondary">高光 / 钩子</span>
              <span className="text-caption text-text-primary">
                {current ? `${current.highlightCount} / ${current.hookCount}` : '—'}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-snug">
              <span className="text-caption text-text-secondary">全剧点数</span>
              <span className="text-caption text-text-primary u-num">{quality.totalPoints}</span>
            </div>
          </div>
        </div>

        {/* 密度条：相对 4 个/10分钟拉满；无时长数据时如实显示待探测 */}
        <div className="flex flex-col gap-micro">
          <div className="flex items-baseline justify-between gap-snug">
            <span className="text-caption text-text-secondary">全剧密度</span>
            <span className="text-caption font-medium text-text-primary" data-testid="density-value">
              {quality.densityPer10Min === null
                ? '待探测'
                : `${quality.densityPer10Min.toFixed(1)} 点/10分钟`}
            </span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full border border-border-subtle bg-surface-base"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={4}
            aria-valuenow={quality.densityPer10Min === null ? undefined : Math.min(4, quality.densityPer10Min)}
            aria-label="打点密度"
          >
            <div
              className="h-full bg-type-hook transition-[width] duration-300"
              style={{
                width:
                  quality.densityPer10Min === null
                    ? '0%'
                    : `${Math.min(100, (quality.densityPer10Min / 4) * 100)}%`,
              }}
            />
          </div>
          {probedCount === 0 ? (
            <p className="text-micro text-text-muted">还没有分集时长数据（先完成 AI 识别即可探测）。</p>
          ) : (
            <p className="text-micro text-text-muted">已探测 {probedCount} 集时长；密度低于 2 点/10分钟会提醒复看。</p>
          )}
        </div>

        {quality.warnings.length > 0 ? (
          <ul className="flex flex-col gap-micro" data-testid="quality-warnings">
            {quality.warnings.map((warning) => (
              <li
                key={warning}
                className="flex items-start gap-micro rounded-md border border-status-warning/40 bg-status-warning/10 px-snug py-micro text-caption text-status-warning"
              >
                <AlertTriangle aria-hidden="true" className="mt-[2px] h-3.5 w-3.5 shrink-0" />
                <span>{warning}</span>
              </li>
            ))}
          </ul>
        ) : probedCount > 0 ? (
          <p className="text-caption text-status-success">各集密度达标，可以进入组合预览。</p>
        ) : null}
      </div>
    </SectionCard>
  );
}
