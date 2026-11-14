import { useEffect, useState } from 'react';
import type { JSX } from 'react';
import { TriangleAlert } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { namingPreviews } from '../../utils/oneclick-compose';
import { clampExportName, EXPORT_NAME_MAX } from '../../utils/oneclick-clamp';
import { PathText } from '../ui/path-text';
import { DraftPreview } from './draft-preview';

/** MP4 直出固定答疑(本轮铁律:不启用) */
const MP4_ANSWER =
  'MP4 直出答疑:本地 ffmpeg 渲染即可,不需要云服务器,成本是本地渲染时间;云渲染才需服务器与服务方额度。本轮按铁律不启用。';

const NAMING_TOKENS = ['序号', '日期', '时分秒', '素材名称', '漫剧名'] as const;

/** 导出区(§12,常驻右栏):导出方式 / 保存至 / 命名 / 数量 / 结构摘要 / 警告清单 */
export function ExportPanel(): JSX.Element {
  const estimate = useOneclickStore((s) => s.estimate);
  const demoId = useOneclickStore((s) => s.demoId);
  const endingFiles = useOneclickStore((s) => s.endingFiles);
  const projectName = useOneclickStore((s) => s.projectName);
  const materialDir = useOneclickStore((s) => s.materialDir);
  const selection = useOneclickStore((s) => s.selection);
  const exportName = useOneclickStore((s) => s.exportName);
  const setExportName = useOneclickStore((s) => s.setExportName);
  const nameDedupe = useOneclickStore((s) => s.nameDedupe);
  const setNameDedupe = useOneclickStore((s) => s.setNameDedupe);
  const usedDraftNames = useOneclickStore((s) => s.usedDraftNames);
  const [draftOutput, setDraftOutput] = useState('');

  useEffect(() => {
    if (!desktop?.getConfig) return;
    let alive = true;
    void desktop
      .getConfig()
      .then((config) => {
        if (alive) setDraftOutput(config.paths?.draftOutput ?? '');
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // 命名预览与 spec.draftName 同一推导(namingPreviews),落地名与预览一致
  const previews = namingPreviews({
    materialDir,
    projectName,
    exportName,
    nameDedupe,
    usedDraftNames,
    selection,
  });
  const duplicate = new Set(previews).size !== previews.length;

  const openDraftDir = () => {
    if (!desktop || !draftOutput) return;
    void desktop.openPath(draftOutput);
  };

  return (
    <section data-testid="export-panel" className="flex flex-col gap-base rounded-md border border-border-subtle bg-surface-raised p-base">
      <div className="flex items-center justify-between gap-micro">
        <h3 className="text-body-lg font-semibold text-text-primary">导出</h3>
        <span className="rounded-sm bg-status-success/10 px-micro py-micro text-micro font-medium text-status-success">
          本地 · 零云成本
        </span>
      </div>

      <div className="flex flex-col gap-micro">
        <span className="text-caption text-text-secondary">导出方式</span>
        <div className="ui-segment" role="group" aria-label="导出方式">
          <button type="button" aria-pressed="true">
            剪映草稿
          </button>
          <button type="button" data-testid="export-mode-mp4" disabled title={MP4_ANSWER}>
            MP4 直出 · 未启用
          </button>
        </div>
        <p className="text-micro text-text-muted">
          明文草稿落本地草稿库,打开剪映继续精剪;不经过任何云服务器,零额度消耗。
        </p>
      </div>

      <div className="flex flex-col gap-micro">
        <span className="text-caption text-text-secondary">保存至</span>
        <div className="flex items-center justify-between gap-micro">
          {draftOutput ? (
            <PathText path={draftOutput} />
          ) : (
            <span className="text-caption text-text-muted">默认草稿库(由系统设置决定)</span>
          )}
          <button
            type="button"
            data-testid="export-open-draft-dir"
            onClick={openDraftDir}
            disabled={!draftOutput || !desktop}
            className="shrink-0 rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            打开目录
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-micro">
        <label className="text-caption text-text-secondary" htmlFor="oneclick-export-name">
          作品名称
        </label>
        <input
          id="oneclick-export-name"
          data-testid="export-name-input"
          type="text"
          value={exportName}
          maxLength={EXPORT_NAME_MAX}
          placeholder={projectName || '未命名作品'}
          onChange={(event) => setExportName(event.target.value)}
          className="min-w-0 rounded-md border border-border-control bg-surface-base px-snug py-tight text-body-sm text-text-primary focus:border-brand-primary focus:outline-none"
        />
        <div className="flex flex-wrap items-center gap-micro">
          {NAMING_TOKENS.map((token) => (
            <button
              key={token}
              type="button"
              data-testid={`naming-token-${token}`}
              onClick={() => setExportName(clampExportName(`${exportName}{${token}}`))}
              className="rounded-sm border border-border-subtle bg-surface-base px-micro py-micro text-micro text-text-secondary hover:border-border-strong hover:text-text-primary"
            >
              {token}
            </button>
          ))}
          <span className="ml-auto text-micro text-text-muted u-num">
            {exportName.length}/{EXPORT_NAME_MAX}
          </span>
        </div>
        <label className="flex items-center gap-micro text-caption text-text-secondary">
          <input
            type="checkbox"
            data-testid="export-name-dedupe"
            checked={nameDedupe}
            onChange={(event) => setNameDedupe(event.target.checked)}
            className="accent-brand-primary"
          />
          自动解决命名重复
        </label>
        <div
          data-testid="naming-previews"
          className="flex flex-col gap-micro rounded-md border border-border-subtle bg-surface-base p-tight"
        >
          {previews.map((name, index) => (
            <span key={`${name}-${index}`} className="font-mono text-caption text-text-primary">
              {name}.draft
            </span>
          ))}
        </div>
        {!nameDedupe && duplicate ? (
          <p className="flex items-start gap-micro text-micro text-status-warning">
            <TriangleAlert aria-hidden="true" className="mt-[1px] h-3.5 w-3.5 shrink-0" />
            <span>未开启自动去重,样例同名,实际出片可能相互覆盖。</span>
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-micro">
        <span className="text-caption text-text-secondary">本次合成</span>
        <span className="text-caption font-medium text-text-primary u-num">
          {selection.length} 条{estimate ? ` · 预估 ${estimate.total} 条` : ''}
        </span>
      </div>

      <div className="flex flex-col gap-micro">
        <span className="text-caption text-text-secondary">结构摘要</span>
        <DraftPreview hasEnding={demoId ? false : endingFiles.length > 0} />
      </div>

      {estimate && estimate.warnings.length > 0 ? (
        <div data-testid="export-warnings" className="flex flex-col gap-micro">
          <span className="text-caption text-text-secondary">警告</span>
          {estimate.warnings.map((warning, index) => (
            <p key={`${index}`} className="flex items-start gap-micro text-micro text-status-warning">
              <TriangleAlert aria-hidden="true" className="mt-[1px] h-3.5 w-3.5 shrink-0" />
              <span>{warning}</span>
            </p>
          ))}
        </div>
      ) : null}

      {demoId ? (
        <p className="text-micro text-text-muted">演示数据:导出配置仅作交互预览,不写入真实草稿。</p>
      ) : null}
    </section>
  );
}
