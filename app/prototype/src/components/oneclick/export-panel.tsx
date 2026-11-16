import { useEffect, useMemo, useState } from 'react';
import type { JSX } from 'react';
import { ChevronDown, CircleCheck, CircleAlert, TriangleAlert } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { pushToast } from '../ui/toast';
import { namingPreviews } from '../../utils/oneclick-compose';
import { clampExportName, EXPORT_NAME_MAX } from '../../utils/oneclick-clamp';
import { batchDigest } from '../../utils/combo-table';
import {
  PACK_PLATFORMS,
  packResultSummary,
  toPackCombos,
  type PackPlatformKey,
} from '../../utils/platform-pack-view';
import type { PlatformPackResult, SampleFrame } from '../../desktop/bridge';
import { CoverPicker, type CoverPickResult } from './cover-picker';
import { PathText } from '../ui/path-text';
import { DraftPreview } from './draft-preview';
import { useProjectConfig } from '../settings/project-config';

/** 导出方式三选:剪映草稿(默认)/ MP4 直出 / 两者都要;写入工程配置 renderMp4 */
type ExportMode = 'draft' | 'mp4' | 'both';

const NAMING_TOKENS = ['序号', '日期', '时分秒', '素材名称', '漫剧名'] as const;

/** W8.1 导出右栏收敛:区块组手风琴。默认只展开「方式与命名」;出包/摘要折叠,计数可见。
 *  <details> 原生可折叠,交互语义与 ParamPanel 分层手风琴一致。 */
function ExportGroup({
  id,
  title,
  badge,
  children,
  defaultOpen = false,
}: {
  id: string;
  title: string;
  badge?: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details
      data-testid={`export-group-${id}`}
      open={defaultOpen}
      className="group/export rounded-md border border-border-subtle bg-surface-base"
    >
      <summary className="flex cursor-pointer select-none list-none items-center justify-between gap-micro px-snug py-tight u-t-hover hover:text-text-primary [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-micro text-caption font-semibold text-text-primary">
          <ChevronDown
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-text-muted transition-transform group-open/export:rotate-180"
          />
          {title}
        </span>
        {badge ? (
          <span className="rounded-sm border border-border-subtle bg-surface-raised px-micro py-[1px] text-micro text-text-muted">
            {badge}
          </span>
        ) : null}
      </summary>
      <div className="flex flex-col gap-micro border-t border-border-subtle/60 p-snug">{children}</div>
    </details>
  );
}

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
  const setParamOverrides = useOneclickStore((s) => s.setParamOverrides);
  const api = useProjectConfig();
  const [draftOutput, setDraftOutput] = useState('');
  // W3.4:导出区梯队摘要与组合表同一 batchDigest 口径(只统计勾选集)
  const digest = useMemo(
    () => batchDigest(estimate?.combos ?? [], selection),
    [estimate, selection],
  );
  // 导出方式:工程配置 renderMp4 是唯一事实源;未保存的改动先进 paramOverrides 喂预估
  const renderMp4 = api.data?.config?.renderMp4 === true;
  const [exportMode, setExportMode] = useState<ExportMode>(renderMp4 ? 'mp4' : 'draft');
  // W2.6 黄金 3 秒重剪:工程配置 goldenCut(默认开);切真开关直接落盘并触发重预估
  const goldenCut = api.data?.config?.goldenCut !== false;

  // W4.1 平台出包:平台选择 + 出包结果(勾选组合 → 规格校验 + 标题话题模板 + 目录落盘)
  const points = useOneclickStore((s) => s.points);
  const [packPlatform, setPackPlatform] = useState<PackPlatformKey>('douyin');
  const [packBusy, setPackBusy] = useState(false);
  const [packResult, setPackResult] = useState<PlatformPackResult | null>(null);
  // W4.2 封面:组合序号 → 选中的帧+模板(随出包请求落 covers/)
  const [coverPicks, setCoverPicks] = useState<Record<number, CoverPickResult>>({});
  const [coverPickerNo, setCoverPickerNo] = useState<number | null>(null);
  const packSummary = packResultSummary(packResult);
  const packBlocked = Boolean(demoId) || selection.length === 0 || !desktop?.platformPack;
  const pickerCombo = (estimate?.combos ?? []).find((combo) => combo.no === coverPickerNo) ?? null;

  const runPlatformPack = () => {
    if (packBlocked || !desktop?.platformPack) return;
    setPackBusy(true);
    setPackResult(null);
    desktop
      .platformPack({
        platform: packPlatform,
        projectName,
        combos: toPackCombos(estimate?.combos ?? [], selection, points).map((combo) => {
          const pick = coverPicks[combo.no];
          if (!pick) return combo;
          return {
            ...combo,
            coverFrame: { ok: pick.frame.ok, url: pick.frame.url, episode: pick.frame.episode },
            coverTemplate: pick.templateId,
          };
        }),
      })
      .then((result) => {
        setPackResult(result);
        if (result.ok) {
          pushToast(`${result.platformLabel ?? packPlatform} 出包完成:写入 ${result.items.filter((item) => item.written).length} 条`, 'success');
        } else {
          pushToast(result.reason || '平台出包失败', 'error');
        }
      })
      .catch((error: unknown) => {
        pushToast(`平台出包失败:${String((error as Error)?.message ?? error)}`, 'error');
      })
      .finally(() => setPackBusy(false));
  };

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

  // 已用草稿名从主进程草稿库扫描获取,命名去重预览才有真实依据(换工程/素材目录后重扫)
  useEffect(() => {
    if (demoId || !desktop?.draftInspect) return;
    let alive = true;
    void desktop
      .draftInspect()
      .then((report) => {
        if (alive && report?.ok) {
          useOneclickStore.getState().setUsedDraftNames(report.drafts.map((draft) => draft.name));
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [demoId, materialDir]);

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

  /** 导出方式切换:草稿恒出;选 MP4/两者都要 → renderMp4=true,立即落盘工程配置 */
  const pickExportMode = (mode: ExportMode) => {
    setExportMode(mode);
    const renderMp4Next = mode !== 'draft';
    // 只覆盖 renderMp4,保留既有 overrides(整体替换会把数量/片头等未保存参数清掉)
    setParamOverrides({ ...useOneclickStore.getState().paramOverrides, renderMp4: renderMp4Next });
    void api.commit({ renderMp4: renderMp4Next }, '导出方式');
  };

  /** W2.6 黄金 3 秒重剪开关:直接落盘工程配置(commit 内部会触发组合重预估) */
  const toggleGoldenCut = () => {
    if (demoId) {
      pushToast('演示数据不参与参数保存');
      return;
    }
    void api.commit({ goldenCut: !goldenCut }, '黄金3秒重剪');
  };

  return (
    <section data-testid="export-panel" className="flex flex-col gap-base u-glass rounded-xl p-base">
      <div className="flex items-center justify-between gap-micro">
        <h3 className="text-body-lg font-semibold text-text-primary">导出</h3>
        <span className="rounded-sm bg-status-success/10 px-micro py-micro text-micro font-medium text-status-success">
          本地 · 零云成本
        </span>
      </div>

      {/* W8.1 组一「方式与命名」:导出方式/黄金3秒/保存至/命名,常开(决策主路径) */}
      <ExportGroup id="mode" title="方式与命名" defaultOpen>
        <div className="flex flex-col gap-micro">
          <span className="text-caption text-text-secondary">导出方式</span>
          <div className="ui-segment" role="group" aria-label="导出方式">
            <button
              type="button"
              data-testid="export-mode-draft"
              aria-pressed={exportMode === 'draft'}
              onClick={() => pickExportMode('draft')}
            >
              剪映草稿
            </button>
            <button
              type="button"
              data-testid="export-mode-mp4"
              aria-pressed={exportMode === 'mp4'}
              onClick={() => pickExportMode('mp4')}
            >
              MP4 直出
            </button>
            <button
              type="button"
              data-testid="export-mode-both"
              aria-pressed={exportMode === 'both'}
              onClick={() => pickExportMode('both')}
            >
              两者都要
            </button>
          </div>
          <p className="text-micro text-text-muted">
            {exportMode === 'draft'
              ? '明文草稿落本地草稿库,打开剪映继续精剪;不经过任何云服务器,零额度消耗。'
              : exportMode === 'mp4'
                ? '本地 ffmpeg 逐条渲染 MP4(无字幕干净画面);渲染失败不影响草稿,零额度消耗。'
                : '草稿 + MP4 双产出:草稿进剪映精剪,MP4 直接分发;全部本地完成。'}
          </p>
        </div>

        <div className="flex items-center justify-between gap-micro">
          <div className="flex flex-col">
            <span className="text-caption font-medium text-text-primary">黄金3秒重剪</span>
            <span className="text-micro text-text-muted">前 3 秒改用钩子画面+剧名/悬念标题,提升完播</span>
          </div>
          <div className="ui-segment" role="group" aria-label="黄金3秒重剪">
            <button
              type="button"
              data-testid="export-golden-on"
              aria-pressed={goldenCut}
              onClick={() => { if (!goldenCut) toggleGoldenCut(); }}
            >
              开
            </button>
            <button
              type="button"
              data-testid="export-golden-off"
              aria-pressed={!goldenCut}
              onClick={() => { if (goldenCut) toggleGoldenCut(); }}
            >
              关
            </button>
          </div>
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
              className="shrink-0 rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary u-t-hover hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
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
            className="min-w-0 rounded-md border border-border-control bg-surface-base px-snug py-tight text-body-sm text-text-primary focus:border-brand-primary focus:shadow-[0_0_0_3px_hsl(var(--color-brand-primary)/0.14)] focus:outline-none"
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
      </ExportGroup>

      {/* W4.1 平台出包(折叠组二):按平台生成出包目录 + 每条标题/话题文案(规格校验给修正建议) */}
      <ExportGroup
        id="pack"
        title="平台出包"
        badge={packResult ? `${packSummary.written}/${packSummary.total} 已写入` : `${selection.length} 条待出包`}
      >
        <div data-testid="platform-pack-section" className="flex flex-col gap-micro">
          <div className="ui-segment" role="group" aria-label="出包平台">
            {PACK_PLATFORMS.map((platform) => (
              <button
                key={platform.key}
                type="button"
                data-testid={`pack-platform-${platform.key}`}
                aria-pressed={packPlatform === platform.key}
                onClick={() => setPackPlatform(platform.key)}
              >
                {platform.label}
              </button>
            ))}
          </div>
          <p className="text-micro text-text-muted">
            {PACK_PLATFORMS.find((platform) => platform.key === packPlatform)?.label} 上限
            {' '}{PACK_PLATFORMS.find((platform) => platform.key === packPlatform)?.maxDurationSec}s,
            超限/比例不符会给修正建议;每条附标题与话题文案。9:16 竖屏规格 · 校验+文案+目录。
          </p>
          <div className="flex items-center gap-micro">
            <button
              type="button"
              data-testid="export-platform-pack"
              onClick={runPlatformPack}
              disabled={packBlocked || packBusy}
              className="flex-1 rounded-md border border-brand-primary/40 bg-brand-primary/10 px-snug py-tight text-body-sm font-semibold text-brand-primary u-t-hover hover:border-brand-primary hover:bg-brand-primary/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {packBusy ? '出包中…' : `按${PACK_PLATFORMS.find((platform) => platform.key === packPlatform)?.label}规格出包(${selection.length} 条)`}
            </button>
            <button
              type="button"
              data-testid="export-cover-picker"
              onClick={() => {
                // 优先打开还没选封面的下一条;全选完再点则回到第一条(可重选)
                const pending = selection.find((no) => !coverPicks[no]);
                setCoverPickerNo(pending ?? selection[0] ?? null);
              }}
              disabled={demoId !== '' || selection.length === 0}
              className="shrink-0 rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary u-t-hover hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-50"
              title={Object.keys(coverPicks).length ? `已选 ${Object.keys(coverPicks).length} 张封面` : '为组合选封面帧(随出包落 covers/)'}
            >
              选封面{Object.keys(coverPicks).length ? `(${Object.keys(coverPicks).length})` : ''}
            </button>
          </div>
          {Object.keys(coverPicks).length > 0 ? (
            <p className="text-micro text-text-muted">
              已选封面:{selection.filter((no) => coverPicks[no]).map((no) => `#${no}`).join('、')}
              {selection.some((no) => !coverPicks[no]) ? '(未选的条目出包不带封面)' : ' · 全部已选'}
            </p>
          ) : null}
          {demoId ? (
            <p className="text-micro text-text-muted">演示数据不参与真实出包。</p>
          ) : null}
          {packResult ? (
            <div data-testid="platform-pack-result" className="flex flex-col gap-micro">
              <div className="flex flex-wrap items-center gap-x-snug gap-y-micro text-micro text-text-secondary">
                <span>
                  {packResult.platformLabel ?? packPlatform}:{packSummary.written}/{packSummary.total} 条已写入
                  {packSummary.invalid > 0 ? ` · ${packSummary.invalid} 条待修正` : ' · 全部合规'}
                </span>
                {packResult.packRoot ? <PathText path={packResult.packRoot} /> : null}
              </div>
              {packResult.reason ? (
                <p className="text-micro text-status-warning">{packResult.reason}</p>
              ) : null}
              <ul className="flex flex-col gap-micro">
                {packResult.items.map((item) => (
                  <li
                    key={item.comboNo}
                    data-testid={`pack-item-${item.comboNo}`}
                    className={`flex flex-col gap-micro rounded-sm border px-snug py-tight ${
                      item.valid
                        ? 'border-border-subtle bg-surface-raised'
                        : 'border-status-warning/40 bg-status-warning/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-micro">
                      <span className="text-caption font-medium text-text-primary">
                        #{item.comboNo} {item.dir.split(/[\\/]/).pop() ?? item.dir}
                      </span>
                      <span
                        className={`rounded-sm px-micro py-[1px] text-micro font-semibold ${
                          item.written
                            ? item.valid
                              ? 'bg-status-success/10 text-status-success'
                              : 'bg-status-warning/10 text-status-warning'
                            : 'bg-status-error/10 text-status-error'
                        }`}
                      >
                        {item.written ? (item.valid ? '已写入' : '已写入·待修正') : '写入失败'}
                      </span>
                    </div>
                    <p className="text-caption text-text-primary">{item.title}</p>
                    {item.topics.length > 0 ? (
                      <p className="text-micro text-brand-primary">
                        {item.topics.map((topic) => `#${topic.replace(/^#/, '')}`).join(' ')}
                      </p>
                    ) : null}
                    {item.cover ? (
                      <p className="text-micro text-text-muted">
                        封面 <PathText path={item.cover} />
                      </p>
                    ) : null}
                    {item.suggestions.length > 0 ? (
                      <ul className="flex flex-col gap-micro">
                        {item.suggestions.map((suggestion, index) => (
                          <li key={`${index}`} className="flex items-start gap-micro text-micro text-status-warning">
                            <TriangleAlert aria-hidden="true" className="mt-[1px] h-3.5 w-3.5 shrink-0" />
                            <span>{suggestion}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {item.error ? (
                      <p className="text-micro text-status-error">{item.error}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </ExportGroup>

      {/* W8.1 组三「合成摘要」:本次合成/梯队摘要/结构摘要/警告,折叠(查询型信息) */}
      <ExportGroup
        id="digest"
        title="合成摘要"
        badge={`${selection.length} 条${estimate ? ` · 预估 ${estimate.total}` : ''}`}
      >
        <div className="flex items-center justify-between gap-micro">
          <span className="text-caption text-text-secondary">本次合成</span>
          <span className="text-caption font-medium text-text-primary u-num">
            {selection.length} 条{estimate ? ` · 预估 ${estimate.total} 条` : ''}
          </span>
        </div>

        {/* W3.4 导出区梯队摘要:冲量/稳健/测试分布与组合表同源,导出前一眼看配比 */}
        <div
          data-testid="export-tier-digest"
          className="flex flex-wrap items-center gap-x-snug gap-y-micro rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-micro text-text-secondary"
        >
          <span>总时长 {Math.round(digest.totalMin)} 分钟 · 预计转码约 {digest.encodeMin} 分钟</span>
          <span className="inline-flex items-center gap-micro">
            <span className="rounded-sm border border-brand-primary/30 bg-brand-primary/10 px-micro py-[1px] font-semibold text-brand-primary">
              冲量 {digest.counts.surge}
            </span>
            <span className="rounded-sm border border-type-hook/30 bg-type-hook/10 px-micro py-[1px] font-semibold text-type-hook">
              稳健 {digest.counts.steady}
            </span>
            <span className="rounded-sm border border-status-warning/30 bg-status-warning/10 px-micro py-[1px] font-semibold text-status-warning">
              测试 {digest.counts.probe}
            </span>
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
      </ExportGroup>

      {coverPickerNo !== null && pickerCombo ? (
        <CoverPicker
          combo={pickerCombo}
          onClose={() => setCoverPickerNo(null)}
          onConfirm={(result) => {
            setCoverPicks((prev) => ({ ...prev, [result.comboNo]: result }));
            setCoverPickerNo(null);
            pushToast(`组合 #${result.comboNo} 封面已选(帧 #${result.frame.no},模板 ${result.templateId})`, 'success');
          }}
        />
      ) : null}
    </section>
  );
}
