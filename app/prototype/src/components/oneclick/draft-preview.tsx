import { Fragment, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { ENUM_LABEL } from '../settings/plain-copy';
import { useProjectConfig } from '../settings/project-config';

interface DraftPreviewProps {
  /** 本工程是否带片尾(片尾接主轨正片之后);导入未配置片尾时为 false */
  hasEnding?: boolean;
}

/**
 * 草稿结构预览(§5.7):主轨 = 片头模板? + 正片 + 片尾? + 片尾模板?,
 * 模板走 +1 条 Overlay 轨仅叠正片,止点 = 片尾起点。
 * 模板/画幅与实时预估同一口径:右栏未保存的改动优先生效。
 * 结尾定格(endFreeze)是效果而非段,开启时仅在摘要行追加「结尾定格」标注,不计入段数。
 */
export function DraftPreview({ hasEnding = false }: DraftPreviewProps): JSX.Element {
  const selection = useOneclickStore((s) => s.selection);
  const paramOverrides = useOneclickStore((s) => s.paramOverrides);
  const api = useProjectConfig();
  const [hasOverlayTemplate, setHasOverlayTemplate] = useState(false);

  useEffect(() => {
    if (!desktop?.getConfig) return;
    let alive = true;
    void desktop
      .getConfig()
      .then((config) => {
        if (alive) setHasOverlayTemplate(Boolean(config.template?.video));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const config = api.data?.config ?? {};
  const valueOf = (key: string): string => {
    const raw = key in paramOverrides ? paramOverrides[key] : config[key];
    return raw === undefined || raw === null ? '' : String(raw);
  };

  const headTemplate = valueOf('headTemplate').trim();
  const tailTemplate = valueOf('tailTemplate').trim();
  const orientationRaw = valueOf('orientation') || 'follow';
  const orientationLabel = ENUM_LABEL.orientation?.[orientationRaw] ?? orientationRaw;
  const endFreezeOn = valueOf('endFreeze') === 'true';
  const count = selection.length;

  const segments = [
    headTemplate !== '' ? '片头模板' : null,
    `正片 ${count} 条`,
    hasEnding ? '片尾' : null,
    tailTemplate !== '' ? '片尾模板' : null,
  ].filter((label): label is string => label !== null);

  return (
    <div data-testid="draft-preview" className="flex flex-col gap-micro">
      <div className="flex flex-wrap items-center gap-micro">
        {segments.map((label, index) => (
          <Fragment key={label}>
            {index > 0 ? <span className="text-micro text-text-muted">+</span> : null}
            <span
              className={
                label.startsWith('正片')
                  ? 'rounded-sm border border-border-subtle bg-surface-elevated px-micro py-micro text-micro font-medium text-text-primary'
                  : 'rounded-sm border border-border-subtle bg-surface-base px-micro py-micro text-micro text-text-secondary'
              }
            >
              {label}
            </span>
          </Fragment>
        ))}
      </div>
      <p className="text-caption text-text-secondary">
        主轨 {segments.length} 段 · 画幅{orientationLabel}
        {hasEnding ? '' : ' · 未配片尾'}
        {endFreezeOn ? <span data-testid="draft-freeze-annotation"> · 结尾定格</span> : null}
      </p>
      <p className="text-micro text-text-muted">
        {hasOverlayTemplate
          ? `模板走 Overlay 轨,仅叠正片,止点 = 片尾起点${hasEnding ? '' : '(无片尾时覆盖正片全程)'}`
          : '无 Overlay 轨'}
      </p>
      {count === 0 ? (
        <p className="text-micro text-text-muted">还未勾选成片,先在左侧网格勾选要合成的组合。</p>
      ) : null}
    </div>
  );
}
