import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { WorkflowHeader } from '@components/workflow-header';
import { SettingsDrawer } from '@components/settings-drawer';
import { DraftModal } from '@components/draft-modal';
import { navigateTo } from '../core/navigation';
import { confirmDialog, alertDialog } from '../core/native-dialog';
import { desktop } from '../desktop/bridge';
import { AiWorkbench } from '../components/ai-workbench';
import { ComposePreview } from '../components/compose-preview';
import { SnapshotPanel } from '../components/snapshot-panel';
import { CutPlayer } from '../components/cut-player';
import { fmtTime } from '../components/video-preview';
import { fmtMMSS } from '../utils/cut-mapping';
import { AnimatedNumber } from '@components/motion';
import { EmptyState } from '../components/ui/empty-state';
import { StatusDot } from '../components/ui/status-dot';
import { useUiMotionPresets } from '../components/ui/motion';
import { useAppStore } from '../stores/app.store';
import { useAiStore } from '../stores/ai.store';
import { useStartStore } from '../stores/start.store';
import {
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Copy,
  Sparkles,
  PlayCircle,
  Eye,
  History,
  X,
} from 'lucide-react';

export default function CutPage() {
  const store = useAppStore();
  const motionPresets = useUiMotionPresets();
  const aiRunning = useAiStore((s) => s.batchRunning);
  const appliedTemplateId = useStartStore((s) => s.appliedTemplateId);
  const templates = useStartStore((s) => s.templates);
  const appliedTemplate = templates.find((t) => t.id === appliedTemplateId) ?? null;
  const project = useStartStore((s) => s.projects[0]);
  const [composeOpen, setComposeOpen] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  // 三段式剪辑器：左列表点选 / 播放头进入时回写的当前条，以及每次点选 +1 的 seek 令牌
  const [playerRowId, setPlayerRowId] = useState<string | null>(null);
  const [seekToken, setSeekToken] = useState(0);
  // 1024–1279px 时右列收起为抽屉
  const [rightRailOpen, setRightRailOpen] = useState(false);

  // Demo-state bridge: entering the 确认弹窗 demo view must always surface the draft modal
  React.useEffect(() => {
    if (store.demoState === 'modal' && !store.isDraftModalOpen) {
      store.toggleDraftModal(true);
    }
  }, [store.demoState]);

  // 挂载即拉 M1 产线真数据(浏览器直开 / 未运行产线自动降级为空态)
  React.useEffect(() => {
    void store.loadFromArtifacts();
    void store.loadSettingsInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStepJump = (step: 1 | 2 | 3) => {
    store.setCurrentStep(step);
    if (step === 1) navigateTo('import');
    if (step === 2) navigateTo('understand');
    if (step === 3) navigateTo('cut');
  };

  // ---- 实时推导的验收指标(全部来源于产线真数据:timelineCuts / totals / offsetsFiles / specDraftRows)----
  const cuts = store.timelineCuts;
  const totalCuts = cuts.length;
  const totals = store.totals;
  const hasRange = totals.minSeconds != null && totals.maxSeconds != null;
  const totalRangeText = hasRange
    ? totals.minSeconds === totals.maxSeconds
      ? fmtMMSS(totals.minSeconds)
      : `${fmtMMSS(totals.minSeconds)} – ${fmtMMSS(totals.maxSeconds)}`
    : '—';

  const uniqueEnds = new Set(cuts.map((c) => c.endq).filter(Boolean)).size;
  // 复用率分母只算「真正被引用过的片尾段」:0 次引用的段不参与计算
  const referencedSegments = new Set(cuts.map((c) => c.tail).filter(Boolean)).size;
  const reuseRateNum = referencedSegments > 0 ? totalCuts / referencedSegments : 0;
  const reuseRate = referencedSegments > 0 ? reuseRateNum.toFixed(1) : '—';
  const isEndingUnique = uniqueEnds === totalCuts;
  const duplicateEnds = cuts.filter(
    (c, i) => c.endq && cuts.findIndex((x) => x.endq === c.endq) !== i,
  );

  // 时长区间校验数据来自 result.minSeconds/maxSeconds;缺失时无法判定
  const outOfRangeRows: (typeof cuts)[number][] | null = hasRange
    ? cuts.filter(
        (c) => c.seconds < (totals.minSeconds as number) || c.seconds > (totals.maxSeconds as number),
      )
    : null;
  const missingEndingRows = cuts.filter((c) => !c.tail);
  const missingEndingCount = missingEndingRows.length;

  // 相邻条绝对区间重叠(plan.tsv 真实起止,end 为排他边界)
  const overlapRows = cuts.filter((c, i) => i > 0 && c.absStart < cuts[i - 1].absEnd);

  // 已用集数(被任何切点引用到的集) / offsets 全部集数
  const usedFileNos = new Set<number>();
  cuts.forEach((c) => {
    for (let f = c.startFile; f <= c.endFile; f += 1) usedFileNos.add(f);
  });
  const totalFiles = store.offsetsFiles.length;

  // 切点行三态(全部实算,不造假):时长越界/区间重叠 → fail;片尾段未分配 → warn(待落点);其余 → pass
  const failedRowIds = new Set<string>([
    ...(outOfRangeRows ?? []).map((c) => c.id),
    ...overlapRows.map((c) => c.id),
  ]);
  const rowStatusOf = (cut: (typeof cuts)[number]): 'pass' | 'warn' | 'fail' =>
    failedRowIds.has(cut.id) ? 'fail' : cut.tail ? 'pass' : 'warn';

  /** 失败项定位串(真实数据):第 N 条 › 源片 F{n} @ mm:ss.t */
  const locateOf = (cut: (typeof cuts)[number]) =>
    `第 ${cut.no} 条 › 源片 F${cut.startFile} @ ${fmtTime(cut.startAt)}`;

  // 逐项验收清单:仅保留能由产线产物实算的项;数据缺失的演示诊断项已删除,不造假
  const validationChecks: {
    id: string;
    label: string;
    pass: boolean;
    detail: string;
    locate?: string;
  }[] = [
    {
      id: 'duration-range',
      label: '时长落在区间',
      pass: outOfRangeRows != null && outOfRangeRows.length === 0,
      detail:
        outOfRangeRows == null
          ? '—(未接 result 区间)'
          : outOfRangeRows.length === 0
            ? `全部 ${fmtMMSS(totals.minSeconds)}–${fmtMMSS(totals.maxSeconds)}`
            : `${outOfRangeRows.length} 条越界`,
      locate: outOfRangeRows && outOfRangeRows.length > 0 ? locateOf(outOfRangeRows[0]) : undefined,
    },
    {
      id: 'ending-assigned',
      label: '片尾段已分配',
      pass: missingEndingCount === 0,
      detail: missingEndingCount === 0 ? `${totalCuts} 条已分配` : `${missingEndingCount} 条空缺`,
      locate: missingEndingCount ? locateOf(missingEndingRows[0]) : undefined,
    },
    {
      id: 'no-overlap',
      label: '集合无重复素材',
      pass: overlapRows.length === 0,
      detail: `${overlapRows.length} 处重叠`,
      locate: overlapRows.length ? locateOf(overlapRows[0]) : undefined,
    },
    {
      id: 'canvas-size',
      label: '画布尺寸一致',
      pass: Boolean(store.draftInfo?.canvas),
      detail: store.draftInfo?.canvas
        ? `统一 ${store.draftInfo.canvas.width}×${store.draftInfo.canvas.height}`
        : '—(specDraft 缺画布)',
    },
    {
      id: 'ending-unique',
      label: '结尾唯一性',
      pass: isEndingUnique,
      detail: `${uniqueEnds}/${totalCuts}`,
      locate: isEndingUnique ? undefined : duplicateEnds.length ? locateOf(duplicateEnds[0]) : undefined,
    },
    {
      id: 'reuse-rate',
      label: '片尾复用率合理',
      pass: reuseRateNum <= 6,
      detail: referencedSegments > 0 ? `${reuseRate} 次/段(${referencedSegments} 段)` : '无片尾段',
      locate: reuseRateNum > 6 && cuts.length ? locateOf(cuts[0]) : undefined,
    },
    {
      id: 'copyright',
      label: '版权授权已确认',
      pass: store.copyrightConfirmed,
      detail: store.copyrightConfirmed ? '已勾选授权' : '未勾选',
      locate: store.copyrightConfirmed ? undefined : '项目级 › 导入页 第 4 步 › 素材版权确认',
    },
  ];

  const passedCount = validationChecks.filter((c) => c.pass).length;
  const failedCount = validationChecks.length - passedCount;
  const isAllPassed = failedCount === 0;

  // ---- 复用率超阈值判断 ----
  const reuseOverLimit = reuseRateNum > 6;

  // 复用率 span 一次性闪现（reuseOverLimit 首次为真时触发，用 key 变化驱动）
  const [reuseFlashKey, setReuseFlashKey] = React.useState(0);
  const prevReuseOverRef = React.useRef(reuseOverLimit);
  React.useEffect(() => {
    if (reuseOverLimit && !prevReuseOverRef.current) {
      setReuseFlashKey((k) => k + 1);
    }
    prevReuseOverRef.current = reuseOverLimit;
  }, [reuseOverLimit]);

  // ---- 验收失败项 → 切点行 2s 琥珀高亮 ----
  const [flashRowIds, setFlashRowIds] = React.useState<Set<string>>(new Set());
  const flashTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPulseRef = React.useRef(store.highlightPulseKey);

  React.useEffect(() => {
    if (store.highlightPulseKey === lastPulseRef.current) return;
    lastPulseRef.current = store.highlightPulseKey;
    const rowId = store.highlightRowId;
    if (!rowId) return;
    setFlashRowIds((prev) => {
      const next = new Set(prev);
      next.add(rowId);
      return next;
    });
    document.getElementById(`row-${rowId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => {
      setFlashRowIds((prev) => {
        const next = new Set(prev);
        next.delete(rowId);
        return next;
      });
    }, 2000);
  }, [store.highlightPulseKey, store.highlightRowId]);

  // 验收失败项点击 → 触发对应切点行高亮，同时把播放器跳到该条起点
  const handleCheckClick = (rowId: string | null) => {
    if (!rowId) return;
    store.flashRow(rowId);
    setPlayerRowId(rowId);
    setSeekToken((t) => t + 1);
  };

  // window.confirm 在 Electron 渲染进程不可用(抛异常会吞掉跳转),改走原生模态确认框
  const confirmLeave = async () => {
    if (store.isCutManualMode && !(await confirmDialog({ message: '离开当前页？未保存的改动会丢失。' }))) return;
    navigateTo('start');
  };

  // 验收失败项 → 切点行 id(真实字段定位,用于点击高亮 + 播放器跳转)
  const rowIdBy = (row: (typeof cuts)[number] | undefined) => row?.id ?? null;
  const checkRowMap: Record<string, string | null> = {
    'duration-range': rowIdBy(outOfRangeRows?.[0]),
    'ending-assigned': rowIdBy(missingEndingRows[0]),
    'no-overlap': rowIdBy(overlapRows[0]),
    'ending-unique': rowIdBy(duplicateEnds[0]),
    'reuse-rate': reuseRateNum > 6 ? rowIdBy(cuts[0]) : null,
  };

  // 「结尾唯一」定位：展开验收栏第 9 项 + 同步高亮重复结尾的切点行（两处同时开始，2 秒内收尾）
  const locateEndingUnique = () => {
    store.toggleDiagnostic(true);
    const ids = duplicateEnds.map((c) => c.id);
    if (ids.length > 0) {
      setFlashRowIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.add(id));
        return next;
      });
      document
        .getElementById(`row-${ids[0]}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => {
        setFlashRowIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        });
      }, 2000);
    }
    requestAnimationFrame(() => {
      setTimeout(() => {
        document.getElementById('check-ending-unique')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 200);
    });
  };

  // ---- 播放器 ↔ 左侧条目列表联动 ----
  /** 点选某条：回写当前条 + 触发播放器 seek（同一行重复点也要跳） */
  const selectRow = (id: string) => {
    setPlayerRowId(id);
    setSeekToken((t) => t + 1);
  };

  const activeCut = playerRowId ? cuts.find((c) => c.id === playerRowId) ?? null : null;
  // 片尾段只读展示:plan 行 tail 列 + specDraft 对应 ending 段的 expected_s(不再造分配算法)
  const expectedEndingSec = activeCut?.tail
    ? store.specDraftRows.find((r) => r.ending === activeCut.endingSeg)?.expected_s ?? null
    : null;

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans select-none lg:h-screen lg:overflow-hidden">
      {/* Universal Header */}
      <WorkflowHeader
        currentStep={store.currentStep}
        onStepChange={handleStepJump}
        onOpenSettings={() => store.toggleSettings(true)}
        onBackToStart={() => navigateTo('start')}
        confirmLeave={confirmLeave}
      />

      {/* Main Workspace Frame：≥1360 三列 / 1024–1359 两列+抽屉 / <1024 单列堆叠 */}
      <main className="layout-safe flex-1 flex flex-col p-base gap-base min-h-0 lg:grid lg:grid-cols-[260px_minmax(0,1fr)] min-[1360px]:grid-cols-[300px_minmax(0,1fr)_320px] lg:auto-rows-[minmax(0,1fr)] lg:items-stretch lg:overflow-hidden">
        {/* ---- 左列：切点条目列表（32px 单行规范：序号/集区间等宽、时长右对齐等宽、斑马纹、状态点） ---- */}
        <section className="order-2 lg:order-none min-w-0 flex flex-col bg-surface-raised border border-border-subtle rounded-md overflow-hidden shadow-sm max-h-[62vh] lg:max-h-none lg:min-h-0">
          {/* 表头（sticky） */}
          <div className="sticky top-0 z-20 shrink-0 flex items-center justify-between gap-snug px-snug py-tight bg-surface-raised border-b border-border-subtle">
            <span className="font-semibold text-caption text-text-primary truncate">
              切点表 · <span className="font-mono u-num">{totalCuts}</span> 条
            </span>
            <span className="text-micro font-mono text-text-muted shrink-0 u-num">总时长 {totalRangeText}</span>
          </div>

          {/* 单行 32px 切点表：开头句收进 title 与右侧详情,不造第二行;未接产线时空态说明 */}
          <motion.div
            variants={motionPresets.listStagger}
            initial="hidden"
            animate="visible"
            className="flex-1 min-h-0 overflow-y-auto divide-y divide-border-subtle/60"
          >
            {cuts.length === 0 ? (
              <div className="p-snug">
                <EmptyState
                  icon={<AlertCircle className="w-5 h-5 text-status-warning" />}
                  title={
                    store.cutsSource === 'artifacts'
                      ? '未接:上次分析未生成切点'
                      : `未接:${store.cutsNoneReason ?? '尚未运行分析'}`
                  }
                  description="切点表数据来自分析产物,浏览器直开无法读取"
                  action={
                    <button
                      type="button"
                      className="ui-btn ui-btn--primary ui-btn--md"
                      onClick={() => navigateTo('import')}
                    >
                      去导入页生成切点
                    </button>
                  }
                />
              </div>
            ) : (
            cuts.map((cut) => {
              const isActive = playerRowId === cut.id;
              const isFlashHighlight = flashRowIds.has(cut.id);
              const isStoreHighlight = store.highlightRowId === cut.id;
              const rowTone = isActive
                ? 'bg-brand-primary/10 border-brand-primary/50'
                : isFlashHighlight
                  ? 'bg-brand-primary/[0.08] border-transparent ring-1 ring-brand-primary/30'
                  : cut.locked
                    ? 'bg-surface-elevated/40 border-brand-accent'
                    : 'bg-transparent border-transparent hover:bg-surface-elevated odd:bg-surface-base/40';

              return (
                <motion.button
                  key={cut.id}
                  variants={motionPresets.pageVariants}
                  type="button"
                  id={`row-${cut.id}`}
                  onClick={() => selectRow(cut.id)}
                  title={`第 ${cut.index} 条 · ${cut.epRange} · ${cut.duration}(${cut.seconds.toFixed(1)}s) · 开头句:${cut.startLine}`}
                  className={`w-full h-8 px-snug flex items-center gap-micro text-left border-l-2 transition-colors ${rowTone} ${
                    isStoreHighlight ? 'ring-2 ring-brand-primary/40' : ''
                  }`}
                >
                  <span className="w-7 shrink-0 text-right font-mono text-micro text-text-muted u-num">
                    #{cut.index}
                  </span>
                  <span
                    className="w-12 shrink-0 font-mono text-micro text-text-secondary truncate u-num"
                    title="集区间(起点集–终点集)"
                  >
                    {cut.epRange}
                  </span>
                  <span className="flex-1 min-w-0" aria-hidden="true" />
                  <span className="shrink-0 font-mono text-micro font-medium text-text-primary text-right u-num">
                    {cut.duration}
                  </span>
                  <span className="w-10 shrink-0 text-right font-mono text-micro text-text-muted u-num">
                    {cut.seconds.toFixed(0)}s
                  </span>
                  <span
                    className="ml-auto flex items-center gap-micro shrink-0"
                    title={`片尾段(plan.tsv tail 列)· 状态:${failedRowIds.has(cut.id) ? '失败(越界/重叠)' : cut.tail ? '通过' : '待落点(片尾段未分配)'}`}
                  >
                    <StatusDot status={rowStatusOf(cut)} />
                    <span className="w-8 text-left font-mono text-micro text-text-muted truncate">
                      {cut.tail || '—'}
                    </span>
                  </span>
                  {cut.locked && <Lock className="w-3 h-3 text-brand-accent shrink-0" />}
                </motion.button>
              );
            })
            )}
          </motion.div>
        </section>

        {/* ---- 中列：模板横幅 + 播放器 ---- */}
        <section className="order-1 lg:order-none min-w-0 flex flex-col gap-base lg:min-h-0 lg:overflow-y-auto">
          {/* 模板已套用：正片全程带画面角标，片尾段不叠加（页内模块，不新增路由） */}
          {appliedTemplate && (
            <section className="bg-surface-elevated/60 border border-border-subtle rounded-md px-base py-tight flex flex-wrap items-center justify-between gap-snug shrink-0 u-expand-in">
              <span className="flex items-center gap-tight text-caption text-text-muted min-w-0">
                <Lock className="w-3.5 h-3.5 text-brand-primary u-lock-in shrink-0" />
                <span className="min-w-0">
                  模板已套用：《{appliedTemplate.name}》·{' '}
                  {appliedTemplate.mode === 'editable' ? '可编辑版' : '锁定版'} · 正片全程叠加{' '}
                  {appliedTemplate.elements.length} 个画面元素（角标 / 剧名 / 提醒语）
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-snug shrink-0">
                <button
                  type="button"
                  onClick={() => setComposeOpen(true)}
                  className="text-micro text-brand-primary hover:underline flex items-center gap-micro"
                  title="模板 × 成片抽样帧：检查字位、边缘裁切、字幕避让"
                >
                  <Eye className="w-3 h-3" />
                  合成预览
                </button>
                <span className="text-micro text-status-warning">
                  片尾段不叠加（片尾视频自带「下集更精彩」）
                </span>
              </span>
            </section>
          )}

          {/* 播放器工具条：lg 以下不需要抽屉按钮 */}
          <div className="flex items-center justify-between gap-snug min-w-0 shrink-0">
            <span className="flex items-center gap-tight min-w-0 text-caption text-text-muted">
              <PlayCircle className="w-4 h-4 text-brand-primary shrink-0" />
              <span className="truncate">预览与定位 · 点左侧条目跳到该条起点</span>
            </span>
            <button
              type="button"
              onClick={() => setRightRailOpen(true)}
              className="u-press hidden lg:inline-flex min-[1360px]:hidden items-center gap-micro px-snug py-micro rounded-sm border border-border-subtle bg-surface-elevated text-caption text-text-secondary hover:text-brand-primary transition-colors shrink-0"
              title="打开当前条详情 / 汇总 / 验收"
            >
              <Eye className="w-3.5 h-3.5" />
              详情 · 验收
              {failedCount > 0 && (
                <span className="text-micro font-mono text-status-error">{failedCount}</span>
              )}
            </button>
          </div>

          {/* 播放器区外框:卡片圆角阶梯 rounded-md(12);播放逻辑零改动 */}
          <section className="min-w-0 rounded-md border border-border-subtle bg-surface-raised/60 p-snug">
            <CutPlayer
              cuts={cuts}
              offsetsFiles={store.offsetsFiles}
              orientation={appliedTemplate?.orientation ?? 'portrait'}
              template={appliedTemplate ?? null}
              title={project?.title ?? '未命名项目'}
              activeRowId={playerRowId}
              seekToken={seekToken}
            />
          </section>
        </section>

        {/* ---- 抽屉遮罩（仅 1024–1359px） ---- */}
        {rightRailOpen && (
          <div
            className="hidden lg:block min-[1360px]:hidden fixed inset-0 z-30 bg-black/50 u-overlay-in"
            onClick={() => setRightRailOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* ---- 右列：详情 / 汇总 / 验收（lg–1359 抽屉，≥1360 第三列） ---- */}
        <aside
          className={`order-3 lg:order-none min-w-0 flex-col gap-base ${
            rightRailOpen ? 'flex' : 'flex lg:hidden min-[1360px]:flex'
          } lg:fixed lg:inset-y-0 lg:right-0 lg:z-40 lg:w-[320px] lg:max-w-[88vw] lg:overflow-y-auto lg:bg-surface-raised lg:border-l lg:border-border-subtle lg:p-base lg:shadow-xl ${
            rightRailOpen ? 'u-drawer-in' : ''
          } min-[1360px]:static min-[1360px]:inset-auto min-[1360px]:right-auto min-[1360px]:z-auto min-[1360px]:w-auto min-[1360px]:max-w-none min-[1360px]:overflow-y-auto min-[1360px]:bg-transparent min-[1360px]:border-0 min-[1360px]:shadow-none min-[1360px]:p-0 min-[1360px]:min-h-0`}
        >
          {/* 抽屉标题条（仅 1024–1359px 可见） */}
          <div className="hidden lg:flex min-[1360px]:hidden items-center justify-between gap-snug shrink-0">
            <span className="font-semibold text-caption text-text-primary truncate">
              当前条详情 · 汇总 · 验收
            </span>
            <button
              type="button"
              onClick={() => setRightRailOpen(false)}
              className="u-press w-7 h-7 rounded-sm border border-border-subtle bg-surface-elevated flex items-center justify-center text-text-muted hover:text-text-primary transition-colors shrink-0"
              title="关闭抽屉"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 1. 当前条详情（片尾卡只读 / 起止定位 / 行操作） */}
          <section className="shrink-0 bg-surface-raised border border-border-subtle rounded-md p-base flex flex-col gap-snug min-w-0">
            <div className="flex items-center justify-between gap-snug min-w-0">
              <span className="font-semibold text-caption text-text-primary">当前条详情</span>
              <span className="text-micro font-mono text-text-muted shrink-0">
                {activeCut ? `第 ${activeCut.index} 条 / 共 ${totalCuts} 条` : '未选中'}
              </span>
            </div>

            {activeCut ? (
              <>
                {/* 序号 / 集区间 / 时长 / 片尾段 / 锁定 */}
                <div className="flex flex-wrap items-center gap-x-snug gap-y-micro text-caption min-w-0">
                  <span className="font-mono font-semibold text-text-primary">#{activeCut.index}</span>
                  <span className="font-mono text-text-secondary">{activeCut.epRange}</span>
                  <span className="font-mono u-num text-text-primary">{activeCut.duration}</span>
                  <span className="flex items-center gap-micro text-micro text-text-muted" title="片尾段(plan.tsv tail 列)">
                    片尾段 {activeCut.tail || '—'}
                  </span>
                  {activeCut.locked && (
                    <span className="flex items-center gap-micro text-micro text-brand-accent">
                      <Lock className="w-3 h-3" />
                      已锁定
                    </span>
                  )}
                </div>

                {/* 开头句 / 结尾句 */}
                <div className="flex flex-col gap-micro min-w-0">
                  <span className="text-micro text-text-muted">开头句</span>
                  <p className="text-caption text-text-secondary leading-snug">“{activeCut.startLine}”</p>
                </div>
                <div className="flex flex-col gap-micro min-w-0">
                  <span className="text-micro text-text-muted">结尾句</span>
                  <p className="text-caption text-text-secondary leading-snug">“{activeCut.endLine}”</p>
                </div>

                {/* 片尾卡(只读):plan 行 tail 列 + specDraft 对应 ending 段的 expected_s;分配由产线完成,页面不再造轮换算法 */}
                <div className="flex items-center justify-between gap-snug rounded-md border border-border-subtle bg-surface-base px-snug py-micro min-w-0">
                  <div className="min-w-0 flex flex-col">
                    <span className="text-micro text-text-muted">片尾卡(分析已分配)</span>
                    <span className="font-mono text-micro text-text-primary truncate">
                      {activeCut.tail ? `片尾段 ${activeCut.tail}` : '—'}
                    </span>
                  </div>
                  <span
                    className="shrink-0 font-mono text-micro text-text-muted"
                    title="spec_draft.json 对应 ending 段的预计时长"
                  >
                    {expectedEndingSec != null ? `${expectedEndingSec}s` : '—'}
                  </span>
                </div>

                {/* 起止定位(真实片源:集号 @ 文件内秒,与播放器映射一致) */}
                <div className="flex flex-col gap-micro min-w-0">
                  <span className="text-micro text-text-muted flex items-center gap-micro shrink-0">
                    <PlayCircle className="w-3.5 h-3.5 text-brand-primary" />
                    起止定位(真实片源)
                  </span>
                  <div className="grid grid-cols-2 gap-micro">
                    <div
                      className="rounded-md border border-border-subtle bg-surface-base px-micro py-micro font-mono text-micro text-text-secondary truncate"
                      title="切点起点:集号 @ 文件内秒"
                    >
                      头 F{activeCut.startFile} @ {fmtTime(activeCut.startAt)}
                    </div>
                    <div
                      className="rounded-md border border-border-subtle bg-surface-base px-micro py-micro font-mono text-micro text-text-secondary truncate"
                      title="切点终点:集号 @ 文件内秒(end 为排他边界)"
                    >
                      尾 F{activeCut.endFile} @ {fmtTime(activeCut.endAt)}
                    </div>
                  </div>
                  <span className="text-micro text-text-muted truncate">
                    条长 {activeCut.duration}({activeCut.seconds.toFixed(1)}s) · 点左侧条目在播放器试听
                  </span>
                </div>

                {/* 行操作(换开头/换结尾依赖演示句池已删,仅保留锁定) */}
                <div className="flex flex-wrap items-center gap-micro pt-snug border-t border-border-subtle">
                  <button
                    type="button"
                    onClick={() => store.toggleLockRow(activeCut.id)}
                    className="u-press ml-auto px-snug py-micro rounded-sm border border-border-subtle bg-surface-base text-micro text-text-secondary hover:text-brand-primary transition-colors flex items-center gap-micro"
                    title={activeCut.locked ? '已锁定排片' : '点击锁定'}
                  >
                    {activeCut.locked ? (
                      <>
                        <Lock className="w-3.5 h-3.5 text-brand-primary" />
                        已锁定
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3.5 h-3.5" />
                        锁定本条
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-caption text-text-muted leading-relaxed">
                点选左侧任一切点条目，这里显示该条的集区间、开头句、结尾句、片尾卡与关键帧。
              </p>
            )}
          </section>

          {/* 2. 汇总（2×2 统计 + 自动 / 手动排片;数字大号等宽,标签 muted） */}
          <section className="shrink-0 bg-surface-raised border border-border-subtle rounded-md p-base flex flex-col gap-snug min-w-0">
            <div className="flex items-center justify-between gap-snug min-w-0">
              <span className="font-semibold text-caption text-text-primary truncate">
                <span className="font-mono u-num">{totalCuts}</span> 条短剧切片
              </span>
              <div className="flex items-center bg-surface-base rounded-sm p-micro border border-border-subtle shrink-0">
                <button
                  type="button"
                  onClick={() => store.toggleCutManualMode(false)}
                  className={`px-tight py-micro rounded-sm text-micro font-medium transition-colors flex items-center gap-micro ${
                    !store.isCutManualMode
                      ? 'bg-surface-elevated text-brand-primary font-semibold shadow-sm'
                      : 'text-text-muted hover:text-text-secondary'
                  }`}
                >
                  <span>自动</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-brand-primary inline-block"></span>
                </button>
                <button
                  type="button"
                  onClick={() => store.toggleCutManualMode(true)}
                  className={`px-tight py-micro rounded-sm text-micro font-medium transition-colors ${
                    store.isCutManualMode
                      ? 'bg-surface-elevated text-brand-primary font-semibold shadow-sm'
                      : 'text-text-muted hover:text-text-secondary'
                  }`}
                >
                  手动
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-snug min-w-0">
              <div className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex flex-col min-w-0">
                <span className="text-micro text-text-muted">条数</span>
                <span className="font-mono text-body-lg font-semibold text-text-primary u-num leading-tight">
                  <AnimatedNumber value={totalCuts} duration={300} className="font-mono" />
                  <span className="text-micro text-text-muted font-normal ml-micro">条</span>
                </span>
                <span className="text-micro text-text-muted truncate u-num">
                  总时长 <span className="font-mono">{totalRangeText}</span>
                </span>
              </div>

              <div className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex flex-col min-w-0">
                <span className="text-micro text-text-muted">片尾复用率</span>
                <span
                  key={`${reuseFlashKey}-${reuseOverLimit ? 'over' : 'ok'}`}
                  className={`font-mono text-body-lg font-semibold flex items-baseline gap-micro u-num leading-tight ${
                    reuseOverLimit ? 'u-flash-once text-status-warning' : 'text-brand-primary'
                  }`}
                  title={reuseOverLimit ? '同一片尾重复过多会被判重复，建议增加段数' : undefined}
                >
                  <AnimatedNumber
                    value={reuseRateNum}
                    decimals={1}
                    duration={300}
                    className={reuseOverLimit ? 'text-status-warning font-mono' : 'text-brand-primary font-mono'}
                  />
                  <span className="text-micro text-text-muted font-normal">次/段</span>
                </span>
                <span className="text-micro text-text-muted truncate u-num">
                  {referencedSegments > 0 ? `${referencedSegments} 段被引用` : '无引用段'}
                </span>
              </div>

              <button
                type="button"
                onClick={locateEndingUnique}
                className="u-card-hover u-press text-left rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex flex-col min-w-0"
                title="按结尾句去重，越接近 15/15 越好"
              >
                <span className="text-micro text-text-muted">结尾唯一</span>
                <span
                  className={`font-mono text-body-lg font-semibold u-num leading-tight ${
                    isEndingUnique ? 'text-status-success' : 'text-status-warning'
                  }`}
                >
                  {isEndingUnique ? '是' : '否'}
                </span>
                <span className="text-micro text-text-muted truncate u-num">
                  去重 <AnimatedNumber value={uniqueEnds} duration={300} className="font-mono" />/{totalCuts} · 点此定位
                </span>
              </button>

              <div className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex flex-col min-w-0">
                <span className="text-micro text-text-muted">缺片尾</span>
                <span
                  className={`font-mono text-body-lg font-semibold u-num leading-tight ${
                    missingEndingCount ? 'text-status-warning' : 'text-status-success'
                  }`}
                >
                  {missingEndingCount}
                  <span className="text-micro text-text-muted font-normal ml-micro">条</span>
                </span>
                <span className="text-micro text-text-muted truncate u-num">
                  已分配 {totalCuts - missingEndingCount} 条
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-micro text-micro text-text-muted min-w-0">
              <span className="truncate u-num">
                {totalFiles > 0
                  ? `已用 ${usedFileNos.size} / ${totalFiles} 集 · 复用率按实际被引用的片尾段平均`
                  : '—(未接 offsets 集表)'}
              </span>
              {/* 快照 / AI 入口:视觉降一级(幽灵文字钮),不打扰主表 */}
              <div className="flex flex-wrap items-center gap-snug">
                <button
                  type="button"
                  onClick={() => setSnapshotOpen(true)}
                  className="u-press flex items-center gap-micro px-micro py-micro rounded-sm text-micro text-text-muted hover:text-brand-primary transition-colors"
                  title="明文快照 / 切点表 / 建稿报告，基于版本整份重建（不覆盖旧草稿）"
                >
                  <History className="w-3.5 h-3.5 shrink-0" />
                  快照 · 重建
                  <span className="font-mono u-num">
                    {project?.cutTableVersion ?? 'v1'} · {project?.snapshotCount ?? 0}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => useAiStore.getState().setOpen(true)}
                  className="u-press flex items-center gap-micro px-micro py-micro rounded-sm text-micro text-text-muted hover:text-brand-primary transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  AI 工作台
                  {aiRunning && <span className="text-micro text-brand-primary font-mono">运行中</span>}
                </button>
              </div>
            </div>
          </section>

          {/* 3. 验收：实算清单常显(状态点 + 主/次文案层级) + 底部操作 */}
          <section className="shrink-0 lg:flex-1 lg:min-h-[220px] bg-surface-raised border border-border-subtle rounded-md flex flex-col overflow-hidden min-w-0">
            <div className="shrink-0 flex items-center justify-between gap-snug px-base py-tight border-b border-border-subtle min-w-0">
              <span className="font-semibold text-caption text-text-primary truncate">验收</span>
              {isAllPassed ? (
                <span className="flex items-center gap-micro text-micro text-status-success font-semibold shrink-0 u-num">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {passedCount}/{validationChecks.length} 全过
                </span>
              ) : (
                <span className="flex items-center gap-micro text-micro text-status-error font-semibold shrink-0 u-num">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {failedCount} 项未通过
                </span>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-snug space-y-micro">
              {validationChecks.map((check) => {
                const rowId = checkRowMap[check.id] ?? null;
                const clickable = !check.pass && rowId != null;

                const tone = check.pass
                  ? 'border-status-success/20 bg-status-success/5'
                  : 'border-status-error/30 bg-status-error/5';

                const Row = (
                  <>
                    <span className="flex items-center gap-micro min-w-0">
                      <StatusDot status={check.pass ? 'pass' : 'fail'} />
                      <span className="text-caption text-text-primary truncate">{check.label}</span>
                    </span>
                    <span className="font-mono text-micro text-text-muted text-right shrink-0 u-num">
                      {check.detail}
                    </span>
                  </>
                );

                return (
                  <div key={check.id} id={`check-${check.id}`}>
                    <div
                      className={`rounded-md border text-caption border-l-2 ${tone} ${
                        clickable ? 'hover:brightness-110 transition-[filter] duration-[80ms]' : ''
                      }`}
                    >
                      {clickable ? (
                        <button
                          type="button"
                          onClick={() => handleCheckClick(rowId)}
                          className="w-full flex items-center justify-between gap-base px-snug py-micro text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-md"
                        >
                          {Row}
                        </button>
                      ) : (
                        <div className="flex items-center justify-between gap-base px-snug py-micro">
                          {Row}
                        </div>
                      )}

                      {!check.pass && check.locate && (
                        <div className="px-snug pb-micro flex items-center justify-between gap-base text-micro font-mono text-status-error/85 border-t border-status-error/15 pt-micro">
                          <span className="truncate">{check.locate}</span>
                          <button
                            type="button"
                            onClick={() => {
                              store.copyDiagnosticCode(check.locate ?? '');
                              // 复制定位的同时把播放器跳到该条起点并高亮左列对应行
                              handleCheckClick(rowId);
                            }}
                            className="text-brand-primary hover:underline flex items-center gap-micro shrink-0"
                          >
                            <Copy className="w-3 h-3" />
                            复制定位
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 底部操作：原 fixed footer 右侧按钮移到这里 */}
            <div className="shrink-0 border-t border-border-subtle p-snug flex flex-col gap-tight bg-surface-raised">
              {store.copiedNotice && (
                <span className="text-micro text-status-success font-mono u-rise-in">
                  {store.copiedNotice}
                </span>
              )}
              {!isAllPassed && (
                <span className="text-micro text-status-error">
                  还有 {failedCount} 项未通过，先处理异常再生成草稿
                </span>
              )}
              <div className="flex items-center gap-micro">
                <button
                  type="button"
                  disabled={!isAllPassed}
                  onClick={() => store.toggleDraftModal(true)}
                  className="ui-btn ui-btn--primary ui-btn--md flex-1"
                  title={!isAllPassed ? `还有 ${failedCount} 项未通过` : '生成剪映草稿'}
                >
                  <span>生成剪映草稿</span>
                </button>
              </div>
            </div>
          </section>
        </aside>
      </main>

      {/* AI 工作台抽屉（页内模块，不新开路由） */}
      <AiWorkbench />

      {/* 建稿前合成预览：模板 × 抽样帧 */}
      {composeOpen && (
        <ComposePreview
          from="cut"
          orientation={appliedTemplate?.orientation ?? project?.orientation ?? 'landscape'}
          onClose={() => setComposeOpen(false)}
        />
      )}

      {/* 快照 · 切点表 · 重建（页内弹层） */}
      {snapshotOpen && (
        <SnapshotPanel
          projectId={project?.id ?? ''}
          projectTitle={project?.title ?? ''}
          onClose={() => setSnapshotOpen(false)}
        />
      )}

      {/* Settings Drawer Overlay */}
      <SettingsDrawer
        isOpen={store.isSettingsOpen}
        onClose={() => store.toggleSettings(false)}
        materialPath={store.settingsMaterialPath}
        draftPath={store.settingsDraftPath}
        jianyingVersion={store.settingsJianyingVersion}
        logRetentionDays={store.settingsLogRetentionDays}
        aiTestStatus={store.aiTestStatus}
        aiTestMessage={store.aiTestMessage}
        aiModelListOpen={store.aiModelListOpen}
        rolePickModel={store.rolePickModel}
        roleCopyModel={store.roleCopyModel}
        roleSubtitleModel={store.roleSubtitleModel}
        onTestConnection={store.testAiConnection}
        onFetchModels={store.fetchAiModels}
        onSetRoleModel={store.setRoleModel}
      />

      {/* Draft Modal Confirmation Overlay */}
      <DraftModal
        isOpen={store.isDraftModalOpen}
        cuts={store.timelineCuts.map((c) => ({
          idx: c.no,
          epRange: c.epRange,
          duration: c.duration,
          tail: c.tail,
          endingExpected:
            store.specDraftRows.find((r) => r.ending === c.endingSeg)?.expected_s ?? null,
        }))}
        draftName={store.draftInfo?.draftName ?? ''}
        canvasText={
          store.draftInfo?.canvas
            ? `${store.draftInfo.canvas.width}×${store.draftInfo.canvas.height}`
            : ''
        }
        onClose={() => store.toggleDraftModal(false)}
        onConfirm={() => {
          store.toggleDraftModal(false);
          // 草稿由导入页产线生成;此处按真实状态处置:有草稿 → 打开草稿目录,无 → 如实提示
          void desktop?.getConfig().then((config) => {
            const draftPath = config.pipeline?.lastResult?.draftPath;
            if (draftPath) {
              void desktop?.openPath(draftPath);
            } else {
              void alertDialog({ message: '尚未生成草稿:先在导入页运行分析(生成切点 → 建稿)' });
            }
          });
        }}
      />
    </div>
  );
}
