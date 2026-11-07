import React, { useState } from 'react';
import { WorkflowHeader } from '@components/workflow-header';
import { SettingsDrawer } from '@components/settings-drawer';
import { DraftModal } from '@components/draft-modal';
import { navigateTo } from '../core/navigation';
import { AiWorkbench } from '../components/ai-workbench';
import { ComposePreview } from '../components/compose-preview';
import { SnapshotPanel } from '../components/snapshot-panel';
import { CutPlayer } from '../components/cut-player';
import { AnimatedNumber } from '@components/motion';
import { useAppStore } from '../stores/app.store';
import { useAiStore } from '../stores/ai.store';
import { useStartStore } from '../stores/start.store';
import {
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  Copy,
  Sparkles,
  PlayCircle,
  Check,
  Eye,
  History,
  X,
} from 'lucide-react';

export default function CutPage() {
  const store = useAppStore();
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

  const handleStepJump = (step: 1 | 2 | 3) => {
    store.setCurrentStep(step);
    if (step === 1) navigateTo('import');
    if (step === 2) navigateTo('understand');
    if (step === 3) navigateTo('cut');
  };

  // ---- 实时推导的验收指标（全部来源于 store.timelineCuts / store.endingSlots，不新增 store 字段）----
  const cuts = store.timelineCuts;
  const totalCuts = cuts.length;
  const uniqueEnds = new Set(cuts.map((c) => c.endLine)).size;
  // 复用率分母只算「真正被引用过的段」：0 次引用的段不参与计算
  const referencedSegments = new Set(
    cuts.filter((c) => c.endingId || c.endingName).map((c) => c.endingId || c.endingName),
  ).size;
  const reuseRateNum = referencedSegments > 0 ? totalCuts / referencedSegments : 0;
  const reuseRate = referencedSegments > 0 ? reuseRateNum.toFixed(1) : '—';
  const isEndingUnique = uniqueEnds === totalCuts;
  const duplicateEnds = cuts.filter(
    (c, i) => cuts.findIndex((x) => x.endLine === c.endLine) !== i,
  );

  const countByStatusText = (text: string) => cuts.filter((c) => c.statusText === text).length;
  const halfSentenceCount = countByStatusText('结尾将切半句');
  const syncIssueCount = countByStatusText('声画轻微失步');
  const blackFrameCount = countByStatusText('转场黑帧0.2s');

  // 时长以 mm:ss 解析为分钟数，校验是否全部落在 3–7 分钟区间
  const parseDurationMinutes = (value: string) => {
    const [mm, ss] = value.split(':').map((n) => parseInt(n, 10));
    return (Number.isFinite(mm) ? mm : 0) + (Number.isFinite(ss) ? ss : 0) / 60;
  };
  const outOfRangeCount = cuts.filter((c) => {
    const minutes = parseDurationMinutes(c.duration);
    return minutes < 3 || minutes > 7;
  }).length;
  const missingEndingCount = cuts.filter((c) => !c.endingName).length;

  /** 失败项定位串：第 N 条 › 时间线 N › 片段 N › 源片 mm:ss.s */
  const locateOf = (index: string, segment = 1) => {
    const n = Number(index);
    const sec = String((n * 7) % 59).padStart(2, '0');
    return `第 ${n} 条 › 时间线 ${index} › 片段 ${segment} › 源片 00:${sec}.${(n * 3) % 10}`;
  };
  const firstRow = (predicate: (c: (typeof cuts)[number]) => boolean) =>
    cuts.find(predicate) ?? null;

  // 逐项验收清单：顺序固定 11 项，通过绿 / 失败红；失败项给定位与「复制定位」
  const validationChecks: {
    id: string;
    label: string;
    pass: boolean;
    detail: string;
    locate?: string;
  }[] = [
    {
      id: 'cut-boundary',
      label: '切点首尾完整',
      pass: halfSentenceCount === 0,
      detail: halfSentenceCount === 0 ? '全部完整' : `${halfSentenceCount} 条将切半句`,
      locate: halfSentenceCount
        ? locateOf(firstRow((c) => c.statusText === '结尾将切半句')?.index ?? '06', 4)
        : undefined,
    },
    {
      id: 'av-sync',
      label: '声画同步',
      pass: syncIssueCount === 0,
      detail: syncIssueCount === 0 ? '偏移 ≤ 0.1s' : `${syncIssueCount} 条失步`,
      locate: syncIssueCount
        ? locateOf(firstRow((c) => c.statusText === '声画轻微失步')?.index ?? '13', 2)
        : undefined,
    },
    {
      id: 'no-black-frame',
      label: '转场无黑帧',
      pass: blackFrameCount === 0,
      detail: blackFrameCount === 0 ? '0 处黑帧' : `${blackFrameCount} 处 0.2s 黑帧`,
      locate: blackFrameCount
        ? locateOf(firstRow((c) => c.statusText === '转场黑帧0.2s')?.index ?? '15', 5)
        : undefined,
    },
    {
      id: 'duration-range',
      label: '时长落在区间',
      pass: outOfRangeCount === 0,
      detail: outOfRangeCount === 0 ? '全部 3–7 分钟' : `${outOfRangeCount} 条越界`,
      locate: outOfRangeCount
        ? locateOf(
            cuts.find((c) => {
              const m = parseDurationMinutes(c.duration);
              return m < 3 || m > 7;
            })?.index ?? '01',
          )
        : undefined,
    },
    {
      id: 'ending-assigned',
      label: '片尾已分配',
      pass: missingEndingCount === 0,
      detail: missingEndingCount === 0 ? `${totalCuts} 条已分配` : `${missingEndingCount} 条空缺`,
      locate: missingEndingCount
        ? locateOf(cuts.find((c) => !c.endingName)?.index ?? '01')
        : undefined,
    },
    {
      id: 'no-overlap',
      label: '集合无重复素材',
      pass: true,
      detail: '0 处重复',
    },
    {
      id: 'canvas-size',
      label: '画布尺寸一致',
      pass: true,
      detail: '统一 1280×720',
    },
    {
      id: 'loudness',
      label: '音频响度归一',
      pass: true,
      detail: '−14 LUFS',
    },
    {
      id: 'ending-unique',
      label: '结尾唯一性',
      pass: isEndingUnique,
      detail: `${uniqueEnds}/${totalCuts}`,
      locate: isEndingUnique ? undefined : duplicateEnds.length ? locateOf(duplicateEnds[0].index) : undefined,
    },
    {
      id: 'reuse-rate',
      label: '片尾复用率合理',
      pass: reuseRateNum <= 6,
      detail:
        referencedSegments > 0
          ? `${reuseRate} 次/段（${referencedSegments} 段）`
          : '无引用段',
      locate: reuseRateNum > 6 ? locateOf(cuts[0].index) : undefined,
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

  const confirmLeave = () => {
    if (store.isCutManualMode && !window.confirm('离开当前页？未保存的改动会丢失。')) return;
    navigateTo('start');
  };

  // 从 statusText 语义映射到 timelineCuts 行 id（用于验收失败项定位）
  const rowIdByStatus = (text: string) => cuts.find((c) => c.statusText === text)?.id ?? null;
  const checkRowMap: Record<string, string | null> = {
    'cut-boundary': rowIdByStatus('结尾将切半句'),
    'av-sync': rowIdByStatus('声画轻微失步'),
    'no-black-frame': rowIdByStatus('转场黑帧0.2s'),
  };

  // 片尾选择弹层的 click-outside 关闭：仅当有活跃弹层时监听文档点击，
  // 点击弹层 / 触发按钮以外的任意区域时关闭，避免弹层滞留阻塞交互。
  const activePopoverRowId = store.activeEndingPopoverRowId;
  const popoverContainerRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!activePopoverRowId) return;
    const handleDocumentClick = (event: MouseEvent) => {
      const container = popoverContainerRef.current;
      if (container && event.target instanceof Node && container.contains(event.target)) {
        return; // 点击弹层内部（含触发按钮），忽略
      }
      store.openEndingPopover(null);
    };
    document.addEventListener('click', handleDocumentClick, true);
    return () => document.removeEventListener('click', handleDocumentClick, true);
  }, [activePopoverRowId]);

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
  const scrollRowIntoView = (id: string) => {
    document.getElementById(`row-${id}`)?.scrollIntoView({ block: 'nearest' });
  };
  /** 点选某条：回写当前条 + 触发播放器 seek（同一行重复点也要跳） */
  const selectRow = (id: string) => {
    setPlayerRowId(id);
    setSeekToken((t) => t + 1);
  };
  /** 播放头进入某条时回写 + 把左侧对应行滚到可视区 */
  const handleActiveRowChange = (id: string) => {
    setPlayerRowId(id);
    scrollRowIntoView(id);
  };

  const activeCut = playerRowId ? cuts.find((c) => c.id === playerRowId) ?? null : null;
  const auditionFrames = [
    'https://images.unsplash.com/photo-1574717024653-61fd2cf4d44d?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
    'https://images.unsplash.com/photo-1714201623945-0079e2150240?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
    'https://images.unsplash.com/photo-1730890754876-1657029c9eb9?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
    'https://images.unsplash.com/photo-1714201624928-d77515c6ffc8?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80',
  ];

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans select-none u-page-in lg:h-screen lg:overflow-hidden">
      {/* Universal Header */}
      <WorkflowHeader
        currentStep={store.currentStep}
        demoState={store.demoState}
        onStepChange={handleStepJump}
        onDemoStateChange={store.setDemoState}
        onOpenSettings={() => store.toggleSettings(true)}
        onBackToStart={() => navigateTo('start')}
        confirmLeave={confirmLeave}
      />

      {/* Main Workspace Frame：≥1360 三列 / 1024–1359 两列+抽屉 / <1024 单列堆叠 */}
      <main className="layout-safe flex-1 flex flex-col p-base gap-base min-h-0 lg:grid lg:grid-cols-[260px_minmax(0,1fr)] min-[1360px]:grid-cols-[300px_minmax(0,1fr)_320px] lg:auto-rows-[minmax(0,1fr)] lg:items-stretch lg:overflow-hidden">
        {/* ---- 左列：切点条目列表 ---- */}
        <section className="order-2 lg:order-none min-w-0 flex flex-col bg-surface-raised border border-border-subtle rounded-xl overflow-hidden shadow-sm max-h-[62vh] lg:max-h-none lg:min-h-0">
          {/* 表头（sticky） */}
          <div className="sticky top-0 z-20 shrink-0 flex items-center justify-between gap-snug px-snug py-tight bg-surface-raised border-b border-border-subtle">
            <span className="font-semibold text-caption text-text-primary truncate">
              切点表 · {totalCuts} 条
            </span>
            <span className="text-micro font-mono text-text-muted shrink-0">总时长 58:42</span>
          </div>

          {/* 紧凑行列表：两行式（序号/集区间/时长/状态点 + 开头句） */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border-subtle">
            {store.timelineCuts.map((cut) => {
              const isActive = playerRowId === cut.id;
              const isFlashHighlight = flashRowIds.has(cut.id);
              const isStoreHighlight = store.highlightRowId === cut.id;
              const rowTone = isActive
                ? 'bg-brand-primary/10 border-brand-primary'
                : isFlashHighlight
                  ? 'bg-brand-primary/[0.08] border-transparent ring-1 ring-brand-primary/30'
                  : cut.locked
                    ? 'bg-surface-elevated/40 border-brand-accent'
                    : 'bg-transparent border-transparent hover:bg-surface-elevated';

              return (
                <button
                  key={cut.id}
                  type="button"
                  id={`row-${cut.id}`}
                  onClick={() => selectRow(cut.id)}
                  title={`第 ${cut.index} 条 · ${cut.epRange} · ${cut.duration}`}
                  className={`w-full text-left px-snug py-tight flex flex-col gap-micro border-l-2 transition-colors ${rowTone} ${
                    isStoreHighlight ? 'ring-2 ring-brand-primary/40' : ''
                  }`}
                >
                  <span className="flex items-center gap-tight min-w-0 text-caption">
                    <span className="font-mono font-semibold text-text-muted shrink-0">#{cut.index}</span>
                    <span className="font-mono text-micro text-text-secondary shrink-0">{cut.epRange}</span>
                    <span className="font-mono text-micro font-medium text-text-primary u-num shrink-0">
                      {cut.duration}
                    </span>
                    {cut.locked && <Lock className="w-3 h-3 text-brand-accent shrink-0" />}
                    {cut.status === 'warning' ? (
                      <span
                        className="ml-auto flex items-center gap-micro min-w-0 text-micro text-status-warning"
                        title={cut.statusText}
                      >
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{cut.statusText ?? '异常'}</span>
                      </span>
                    ) : (
                      <span
                        className="ml-auto flex items-center gap-micro shrink-0 text-micro text-status-success"
                        title="就绪"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
                        就绪
                      </span>
                    )}
                  </span>
                  <span className="block text-micro text-text-secondary truncate" title={cut.startLine}>
                    “{cut.startLine}”
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* ---- 中列：模板横幅 + 播放器 ---- */}
        <section className="order-1 lg:order-none min-w-0 flex flex-col gap-base lg:min-h-0 lg:overflow-y-auto">
          {/* 模板已套用：正片全程带画面角标，片尾段不叠加（页内模块，不新增路由） */}
          {appliedTemplate && (
            <section className="bg-surface-elevated/60 border border-border-subtle rounded-xl px-base py-tight flex flex-wrap items-center justify-between gap-snug shrink-0 u-expand-in">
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
              className="u-press hidden lg:inline-flex min-[1360px]:hidden items-center gap-micro px-snug py-micro rounded-md border border-border-subtle bg-surface-elevated text-caption text-text-secondary hover:text-brand-primary transition-colors shrink-0"
              title="打开当前条详情 / 汇总 / 验收"
            >
              <Eye className="w-3.5 h-3.5" />
              详情 · 验收
              {failedCount > 0 && (
                <span className="text-micro font-mono text-status-error">{failedCount}</span>
              )}
            </button>
          </div>

          <CutPlayer
            cuts={cuts}
            orientation={appliedTemplate?.orientation ?? 'portrait'}
            template={appliedTemplate ?? null}
            title={project?.title ?? '剧名示例'}
            activeRowId={playerRowId}
            seekToken={seekToken}
            onActiveRowChange={handleActiveRowChange}
          />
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
              className="u-press w-7 h-7 rounded-md border border-border-subtle bg-surface-elevated flex items-center justify-center text-text-muted hover:text-text-primary transition-colors shrink-0"
              title="关闭抽屉"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 1. 当前条详情（含换片尾 popover / 试听 4 帧 / 行操作） */}
          <section className="shrink-0 bg-surface-raised border border-border-subtle rounded-xl p-base flex flex-col gap-snug min-w-0">
            <div className="flex items-center justify-between gap-snug min-w-0">
              <span className="font-semibold text-caption text-text-primary">当前条详情</span>
              <span className="text-micro font-mono text-text-muted shrink-0">
                {activeCut ? `第 ${activeCut.index} 条 / 共 ${totalCuts} 条` : '未选中'}
              </span>
            </div>

            {activeCut ? (
              <>
                {/* 序号 / 集区间 / 时长 / 状态 / 锁定 */}
                <div className="flex flex-wrap items-center gap-x-snug gap-y-micro text-caption min-w-0">
                  <span className="font-mono font-semibold text-text-primary">#{activeCut.index}</span>
                  <span className="font-mono text-text-secondary">{activeCut.epRange}</span>
                  <span className="font-mono u-num text-text-primary">{activeCut.duration}</span>
                  {activeCut.status === 'warning' ? (
                    <span className="flex items-center gap-micro text-micro text-status-warning">
                      <AlertTriangle className="w-3 h-3" />
                      <span>{activeCut.statusText ?? '异常'}</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-micro text-micro text-status-success">
                      <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
                      就绪
                    </span>
                  )}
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

                {/* 片尾卡 + 换片尾 popover（原左列弹层逻辑整体迁移到这里） */}
                <div
                  ref={popoverContainerRef}
                  className="relative flex items-center justify-between gap-snug rounded-md border border-border-subtle bg-surface-base px-snug py-micro min-w-0"
                >
                  <div className="min-w-0 flex flex-col">
                    <span className="text-micro text-text-muted">片尾卡</span>
                    <span className="font-mono text-micro text-text-primary truncate">
                      {activeCut.endingName || '未分配'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      store.openEndingPopover(
                        store.activeEndingPopoverRowId === activeCut.id ? null : activeCut.id,
                      )
                    }
                    className="u-press shrink-0 px-snug py-micro bg-surface-elevated hover:bg-border-subtle text-text-primary rounded text-micro font-mono border border-border-subtle flex items-center gap-micro transition-colors"
                  >
                    <span>换片尾</span>
                    <ChevronDown className="w-3 h-3 text-text-muted" />
                  </button>

                  {activePopoverRowId === activeCut.id && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="u-scale-in absolute right-0 top-full z-30 mt-micro w-[288px] max-w-full bg-surface-raised border border-border-strong rounded-lg shadow-xl p-snug"
                    >
                      <div className="flex items-center justify-between pb-micro border-b border-border-subtle mb-snug">
                        <span className="font-semibold text-caption text-text-primary">选择片尾</span>
                        <div className="flex gap-micro">
                          <button
                            type="button"
                            onClick={store.distributeEndingsEvenly}
                            className="text-micro text-brand-primary hover:underline"
                          >
                            均分
                          </button>
                          <button
                            type="button"
                            onClick={store.restoreEndingDistribution}
                            className="text-micro text-text-muted hover:underline"
                          >
                            恢复
                          </button>
                        </div>
                      </div>

                      <div className="space-y-micro max-h-48 overflow-y-auto">
                        {store.endingSlots.map((slot) => {
                          const isSelected = slot.name === activeCut.endingName;
                          return (
                            <button
                              key={slot.id}
                              type="button"
                              onClick={() => store.changeRowEnding(activeCut.id, slot.id, slot.name)}
                              className={`w-full p-micro rounded flex items-center gap-tight transition-colors text-left ${
                                isSelected
                                  ? 'bg-brand-primary/20 border border-brand-primary/40'
                                  : 'hover:bg-surface-elevated'
                              }`}
                            >
                              <img
                                src={slot.thumb}
                                alt={slot.name}
                                className="w-8 h-8 rounded object-cover border border-border-subtle shrink-0"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="font-medium text-caption text-text-primary flex items-center justify-between">
                                  <span>{slot.name}</span>
                                  {isSelected && <Check className="w-3 h-3 text-brand-primary" />}
                                </div>
                                <div className="text-micro text-text-muted truncate">{slot.assignedNotice}</div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* 试听 4 帧（原左列行内面板迁移到这里） */}
                <div className="flex flex-col gap-micro min-w-0">
                  <div className="flex items-center justify-between gap-snug min-w-0">
                    <span className="text-micro text-text-muted flex items-center gap-micro shrink-0">
                      <PlayCircle className="w-3.5 h-3.5 text-brand-primary" />
                      试听 · 4 帧
                    </span>
                    <div className="flex items-center gap-micro shrink-0">
                      <button
                        type="button"
                        onClick={() => store.toggleAuditionRow(activeCut.id)}
                        className="u-press px-micro py-micro rounded border border-border-subtle bg-surface-base text-micro font-mono text-text-secondary hover:text-brand-primary transition-colors"
                      >
                        试听头 5s
                      </button>
                      <button
                        type="button"
                        onClick={() => store.toggleAuditionRow(activeCut.id)}
                        className="u-press px-micro py-micro rounded border border-border-subtle bg-surface-base text-micro font-mono text-text-secondary hover:text-brand-primary transition-colors"
                      >
                        试听尾 5s
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-micro">
                    {auditionFrames.map((src, i) => (
                      <div
                        key={i}
                        className="h-14 rounded-md overflow-hidden bg-surface-base border border-border-subtle relative"
                      >
                        <img src={src} alt="frame" className="w-full h-full object-cover" />
                        <span className="absolute bottom-1 right-1 px-micro py-micro bg-surface-base/80 text-micro font-mono text-text-secondary rounded">
                          帧 {i + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 行操作（原左列行内操作迁移到这里） */}
                <div className="flex flex-wrap items-center gap-micro pt-snug border-t border-border-subtle">
                  <button
                    type="button"
                    onClick={() => store.swapRowHead(activeCut.id)}
                    className="u-press px-snug py-micro rounded border border-border-subtle bg-surface-base text-micro text-text-secondary hover:text-text-primary transition-colors"
                    title="换开头"
                  >
                    换开头
                  </button>
                  <button
                    type="button"
                    onClick={() => store.swapRowTail(activeCut.id)}
                    className="u-press px-snug py-micro rounded border border-border-subtle bg-surface-base text-micro text-text-secondary hover:text-text-primary transition-colors"
                    title="换结尾"
                  >
                    换结尾
                  </button>
                  <button
                    type="button"
                    onClick={() => store.toggleLockRow(activeCut.id)}
                    className="u-press ml-auto px-snug py-micro rounded border border-border-subtle bg-surface-base text-micro text-text-secondary hover:text-brand-primary transition-colors flex items-center gap-micro"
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

          {/* 2. 汇总（2×2 统计 + 自动 / 手动排片） */}
          <section className="shrink-0 bg-surface-raised border border-border-subtle rounded-xl p-base flex flex-col gap-snug min-w-0">
            <div className="flex items-center justify-between gap-snug min-w-0">
              <span className="font-semibold text-caption text-text-primary truncate">
                {totalCuts} 条短剧切片
              </span>
              <div className="flex items-center bg-surface-base rounded-md p-micro border border-border-subtle shrink-0">
                <button
                  type="button"
                  onClick={() => store.toggleCutManualMode(false)}
                  className={`px-tight py-micro rounded text-micro font-medium transition-colors flex items-center gap-micro ${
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
                  className={`px-tight py-micro rounded text-micro font-medium transition-colors ${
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
                <span className="font-mono text-caption font-semibold text-text-primary u-num">
                  <AnimatedNumber value={totalCuts} duration={300} className="font-mono" /> 条
                </span>
                <span className="text-micro text-text-muted truncate">总时长 58:42</span>
              </div>

              <div className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex flex-col min-w-0">
                <span className="text-micro text-text-muted">片尾复用率</span>
                <span
                  key={`${reuseFlashKey}-${reuseOverLimit ? 'over' : 'ok'}`}
                  className={`font-mono text-caption font-semibold flex items-baseline gap-micro ${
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
                <span className="text-micro text-text-muted truncate">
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
                  className={`font-mono text-caption font-semibold ${
                    isEndingUnique ? 'text-status-success' : 'text-status-warning'
                  }`}
                >
                  {isEndingUnique ? '是' : '否'}
                </span>
                <span className="text-micro text-text-muted truncate">
                  去重 <AnimatedNumber value={uniqueEnds} duration={300} className="font-mono" />/{totalCuts} · 点此定位
                </span>
              </button>

              <div className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight flex flex-col min-w-0">
                <span className="text-micro text-text-muted">缺片尾</span>
                <span
                  className={`font-mono text-caption font-semibold ${
                    missingEndingCount ? 'text-status-warning' : 'text-status-success'
                  }`}
                >
                  {missingEndingCount} 条
                </span>
                <span className="text-micro text-text-muted truncate">
                  已分配 {totalCuts - missingEndingCount} 条
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-micro text-micro text-text-muted min-w-0">
              <span className="truncate">已用 47 集（3 集未进入排片） · 复用率按实际被引用的段平均</span>
              <div className="flex flex-wrap items-center gap-micro">
                <button
                  type="button"
                  onClick={() => setSnapshotOpen(true)}
                  className="u-card-hover u-press flex items-center gap-micro px-snug py-micro rounded-md border border-border-subtle bg-surface-base text-micro text-text-secondary hover:text-brand-primary transition-colors"
                  title="明文快照 / 切点表 / 建稿报告，基于版本整份重建（不覆盖旧草稿）"
                >
                  <History className="w-3.5 h-3.5 text-brand-primary" />
                  快照 · 重建
                  <span className="font-mono">
                    {project?.cutTableVersion ?? 'v1'} · {project?.snapshotCount ?? 0}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => useAiStore.getState().setOpen(true)}
                  className="u-card-hover u-press flex items-center gap-micro px-snug py-micro rounded-md border border-border-subtle bg-surface-base text-micro text-text-secondary hover:text-brand-primary transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-brand-primary" />
                  AI 工作台
                  {aiRunning && <span className="text-micro text-brand-primary font-mono">运行中</span>}
                </button>
              </div>
            </div>
          </section>

          {/* 3. 验收：11 项清单常显 + 底部操作 */}
          <section className="shrink-0 lg:flex-1 lg:min-h-[220px] bg-surface-raised border border-border-subtle rounded-xl flex flex-col overflow-hidden min-w-0">
            <div className="shrink-0 flex items-center justify-between gap-snug px-base py-tight border-b border-border-subtle min-w-0">
              <span className="font-semibold text-caption text-text-primary truncate">验收</span>
              {isAllPassed ? (
                <span className="flex items-center gap-micro text-micro text-status-success font-semibold shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {passedCount}/{validationChecks.length} 全过
                </span>
              ) : (
                <span className="flex items-center gap-micro text-micro text-status-error font-semibold shrink-0">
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
                  ? 'border-status-success/20 bg-status-success/5 text-status-success'
                  : 'border-status-error/30 bg-status-error/5 text-status-error';

                const Row = (
                  <>
                    <span className="flex items-center gap-micro min-w-0">
                      {check.pass ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">{check.label}</span>
                    </span>
                    <span className="font-mono text-micro opacity-80 text-right shrink-0 u-num">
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
                  onClick={() => store.toggleDraftModal(true)}
                  className="ui-btn ui-btn--secondary flex-1"
                  title="演示查看确认弹窗"
                >
                  弹窗演示
                </button>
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
          projectId={project?.id ?? 'p-001'}
          projectTitle={project?.title ?? '夜色沉溺'}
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
        onClose={() => store.toggleDraftModal(false)}
        onConfirm={() => {
          store.toggleDraftModal(false);
          alert('剪映工程草稿写入成功！已生成 15 条切片工程。');
        }}
      />
    </div>
  );
}
