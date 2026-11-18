/**
 * 交付页(v3.1 Task 9):先体检,再选出口,只出勾选且排序后的真实组合。
 *
 * 三条不能破的线:
 * 1. 体检没跑/有失败 → 主按钮禁用并写清卡在哪;
 * 2. 结果只展示产线回来的 drafts/mp4Files,失败不显示"已导出";
 * 3. 路径可复制/定位,失败项点一下就跳到对应体检行。
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Select,
  cx,
} from '../lumen/ui.tsx';
import { ComboPlayer } from '../compose/combo-player.tsx';
import {
  DELIVERY_MODES,
  deliveryGate,
  deliveryRows,
  orderedChecks,
  summarizeDelivery,
  type DeliveryArtifact,
  type DeliveryCheck,
  type DeliveryMode,
  type DeliveryOutcome,
  type DeliveryReport,
} from '../../utils/selection-delivery.ts';
import type { AiPoint, ComboEstimateResult, ComboItem } from '../../desktop/bridge.ts';

export interface DeliveryPanelProps {
  points: AiPoint[];
  estimate: ComboEstimateResult | null;
  selection: number[];
  order: number[];
  /** 体检报告:null = 还没跑过 */
  report: DeliveryReport | null;
  reportLoading: boolean;
  reportError: string | null;
  onRunPreflight: () => void;
  /** 点击失败项时把用户带到组合网格/参数的入口 */
  onLocateCheck: (check: DeliveryCheck) => void;
  projectName: string;
  exporting: boolean;
  onExport: (mode: DeliveryMode) => void;
  outcome: DeliveryOutcome | null;
  /** 同工程上一次成功交付的草稿名(没有则不显示) */
  previousDraftName: string | null;
  /** 打开产线目录/文件 */
  onOpenPath: (path: string) => void;
  onCopyPath: (path: string) => void;
  copyNote: string | null;
}

function statusVariant(status: DeliveryCheck['status']): 'success' | 'warning' | 'danger' {
  if (status === 'pass') return 'success';
  if (status === 'warn') return 'warning';
  return 'danger';
}

function statusText(item: DeliveryCheck): string {
  if (item.status === 'pass') return '通过';
  if (item.status === 'fail') return '失败';
  return item.unrun ? '未判定' : '警告';
}

/** 体检项:失败项可点,直接定位 */
function CheckRow({
  item,
  onLocate,
}: {
  item: DeliveryCheck;
  onLocate: (item: DeliveryCheck) => void;
}) {
  const clickable = item.status === 'fail';
  return (
    <li
      data-check-id={item.id}
      data-status={item.status}
      className={cx(
        'flex items-start gap-3 rounded-md border px-3 py-2',
        item.status === 'fail' ? 'border-danger/40 bg-danger-soft' : 'border-paper-border bg-paper',
      )}
    >
      <Badge variant={statusVariant(item.status)}>{statusText(item)}</Badge>
      <div className="min-w-0 flex-1">
        <p className="text-body text-ink">{item.label}</p>
        <p className="mt-1 text-caption text-ink-secondary">{item.detail || '—'}</p>
      </div>
      {clickable ? (
        <Button variant="ghost" min-h-11 onClick={() => onLocate(item)}>
          去处理
        </Button>
      ) : null}
    </li>
  );
}

/** 真实产物一行:路径可复制、可打开 */
function ArtifactRow({
  item,
  onOpenPath,
  onCopyPath,
}: {
  item: DeliveryArtifact;
  onOpenPath: (path: string) => void;
  onCopyPath: (path: string) => void;
}) {
  return (
    <li className="flex items-start gap-3 rounded-md border border-paper-border bg-paper px-3 py-2">
      <Badge variant={item.kind === 'draft' ? 'info' : 'success'}>
        {item.kind === 'draft' ? '草稿' : 'MP4'}
      </Badge>
      <p className="min-w-0 flex-1 break-all text-caption text-ink-secondary" title={item.path}>
        {item.path}
      </p>
      <div className="flex shrink-0 gap-1">
        <Button variant="ghost" min-h-11 onClick={() => onCopyPath(item.path)}>
          复制
        </Button>
        <Button variant="ghost" min-h-11 onClick={() => onOpenPath(item.path)}>
          打开
        </Button>
      </div>
    </li>
  );
}

export function DeliveryPanel(props: DeliveryPanelProps) {
  const {
    estimate,
    selection,
    order,
    report,
    reportLoading,
    reportError,
    onRunPreflight,
    onLocateCheck,
    exporting,
    onExport,
    outcome,
    previousDraftName,
    onOpenPath,
    onCopyPath,
    copyNote,
  } = props;

  const [mode, setMode] = useState<DeliveryMode>('draft');
  const [previewNo, setPreviewNo] = useState<number | null>(null);
  const modeId = useId();
  const reportHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const rows = useMemo(
    () =>
      deliveryRows({
        combos: estimate?.combos ?? [],
        selection,
        order,
      }),
    [estimate, selection, order],
  );

  const gate = useMemo(() => deliveryGate(report), [report]);
  const checks = useMemo(() => (report ? orderedChecks(report.items) : []), [report]);
  const failCount = checks.filter((item) => item.status === 'fail').length;

  // 体检一跑完就把视线落到体检结果上(失败在最上面)
  useEffect(() => {
    if (!reportLoading && report) reportHeadingRef.current?.focus();
  }, [reportLoading, report]);

  const canExport = gate.blocked === false && rows.length > 0 && !exporting;
  const previewCombo = previewNo === null ? null : (rows.find((row) => row.no === previewNo) ?? null);

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-title-sm text-ink">交付体检</h2>
          <Button variant="secondary" min-h-11 onClick={onRunPreflight} disabled={reportLoading}>
            {reportLoading ? '体检中…' : '重新体检'}
          </Button>
        </div>

        {reportError ? (
          <p role="alert" className="mt-3 rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-caption text-danger">
            {reportError}
          </p>
        ) : null}

        {!report && !reportLoading ? (
          <p className="mt-3 text-body text-ink-secondary">
            还没做交付体检。体检会实算素材、编排和目录是否就绪,全部通过才允许导出。
          </p>
        ) : null}

        {report ? (
          <>
            <h3
              ref={reportHeadingRef}
              tabIndex={-1}
              className="mt-4 text-body-lg text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-seal"
            >
              {report.runState === 'not-run'
                ? '产线还没跑过,体检项还无法判定'
                : gate.blocked
                  ? `${failCount > 0 ? `${failCount} 项失败,` : ''}还不能导出`
                  : '体检全部通过,可以导出'}
            </h3>
            {gate.blocked ? (
              <ul className="mt-2 list-disc pl-5 text-caption text-ink-secondary">
                {gate.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            ) : null}
            <ul className="mt-3 flex flex-col gap-2">
              {checks.map((item) => (
                <CheckRow key={item.id} item={item} onLocate={onLocateCheck} />
              ))}
            </ul>
          </>
        ) : null}
      </Card>

      <Card>
        <h2 className="text-title-sm text-ink">这次要交付什么</h2>
        <p className="mt-1 text-caption text-ink-secondary">
          只导出你勾选并排序后的组合,顺序与组合网格一致。
        </p>
        {rows.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              title="还没有勾选组合"
              description="去「组合编排」勾选要出的片,至少一条才能交付。"
            />
          </div>
        ) : (
          <>
            <p className="mt-3 text-body text-ink">
              共 <span className="lumen-numeric">{rows.length}</span> 条,按网格顺序出片
            </p>
            <ol className="mt-2 flex flex-col gap-2">
              {rows.map((row, index) => (
                <li
                  key={row.no}
                  className="flex items-center gap-2 rounded-md border border-paper-border bg-paper px-3 py-2"
                >
                  <span className="lumen-numeric text-caption text-ink-secondary">{index + 1}</span>
                  <span className="text-body text-ink">组合 #{row.no}</span>
                  <span className="lumen-numeric text-caption text-ink-secondary">
                    第 {row.startEpisode ?? '—'} → {row.endEpisode ?? '—'} 集 ·{' '}
                    {Math.round((row.endMs - row.startMs) / 1000)} 秒
                  </span>
                  <Button variant="ghost" min-h-11 onClick={() => setPreviewNo(row.no)}>
                    预览
                  </Button>
                </li>
              ))}
            </ol>

            <div className="mt-4">
              <Field label="交付出口" htmlFor={modeId} hint="剪映草稿可继续精修;MP4 是无字幕干净画面">
                <Select
                  id={modeId}
                  value={mode}
                  onChange={(event) => setMode(event.target.value as DeliveryMode)}
                >
                  {DELIVERY_MODES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label} · {item.hint}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            {previewCombo ? (
              <ComboPlayer combo={previewCombo} onClose={() => setPreviewNo(null)} />
            ) : null}
          </>
        )}
      </Card>

      <Card>
        <h2 className="text-title-sm text-ink">导出</h2>
        {previousDraftName ? (
          <p className="mt-1 text-caption text-ink-secondary">
            本工程上次成功交付:{previousDraftName}
          </p>
        ) : null}
        {!canExport && !exporting ? (
          <ul className="mt-2 list-disc pl-5 text-caption text-ink-secondary" aria-live="polite">
            {rows.length === 0 ? <li>还没勾选要交付的组合</li> : null}
            {gate.blocked ? <li>{gate.reasons[0] ?? '交付体检未通过'}</li> : null}
          </ul>
        ) : null}
        <div className="mt-3">
          <Button
            variant="primary"
            min-h-11
            disabled={!canExport}
            onClick={() => onExport(mode)}
            aria-describedby={canExport ? undefined : `${modeId}-block`}
          >
            {exporting ? '导出中…' : `开始导出(${DELIVERY_MODES.find((item) => item.value === mode)?.label ?? ''})`}
          </Button>
        </div>
        {copyNote ? (
          <p role="status" className="mt-2 text-caption text-ink-secondary">
            {copyNote}
          </p>
        ) : null}

        {outcome ? <OutcomeBlock outcome={outcome} onOpenPath={onOpenPath} onCopyPath={onCopyPath} /> : null}
      </Card>
    </div>
  );
}

/** 结果条:真实条数、真实路径、真实原因;部分成功/失败分开说 */
function OutcomeBlock({
  outcome,
  onOpenPath,
  onCopyPath,
}: {
  outcome: DeliveryOutcome;
  onOpenPath: (path: string) => void;
  onCopyPath: (path: string) => void;
}) {
  const heading = outcome.canceled ? '已取消' : outcome.ok ? '导出成功' : outcome.artifacts.length > 0 ? '部分成功' : '导出失败';
  const variant = outcome.ok ? 'success' : outcome.artifacts.length > 0 ? 'warning' : 'danger';
  return (
    <div
      role={outcome.ok ? 'status' : 'alert'}
      data-outcome={outcome.ok ? 'success' : outcome.artifacts.length > 0 ? 'partial' : 'failed'}
      className={cx(
        'mt-4 rounded-md border px-3 py-3',
        variant === 'success'
          ? 'border-success/40 bg-success-soft'
          : variant === 'warning'
            ? 'border-warning/40 bg-warning-soft'
            : 'border-danger/40 bg-danger-soft',
      )}
    >
      <div className="flex items-center gap-2">
        <Badge variant={variant}>{heading}</Badge>
        <span className="text-caption text-ink-secondary">
          草稿 <span className="lumen-numeric">{outcome.counts.drafts}</span> 个 · MP4{' '}
          <span className="lumen-numeric">{outcome.counts.mp4}</span> 个
        </span>
      </div>
      {outcome.error ? (
        <p className="mt-2 text-body text-ink">{outcome.error}</p>
      ) : null}
      {outcome.warnings.length > 0 ? (
        <ul className="mt-2 list-disc pl-5 text-caption text-ink-secondary">
          {outcome.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      {outcome.artifacts.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-2">
          {outcome.artifacts.map((item) => (
            <ArtifactRow
              key={item.path}
              item={item}
              onOpenPath={onOpenPath}
              onCopyPath={onCopyPath}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}