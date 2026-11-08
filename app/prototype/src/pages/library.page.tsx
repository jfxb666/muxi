import React from 'react';
import { motion } from 'framer-motion';
import { AlertDialog } from 'radix-ui';
import { AppTopbar } from '@components/app-topbar';
import { navigateTo } from '../core/navigation';
import { useLibraryStore, type LibraryEndingSlot } from '../stores/library.store';
import { shallow } from 'zustand/shallow';
import { desktop } from '../desktop/bridge';
import { EmptyState } from '../components/ui/empty-state';
import { PathText } from '../components/ui/path-text';
import { StatusDot } from '../components/ui/status-dot';
import { useUiMotionPresets } from '../components/ui/motion';
import {
  AlertTriangle,
  FolderOpen,
  ImageOff,
  Pencil,
  PlayCircle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Toast } from '../components/ui/toast';

/**
 * 片尾时长参考区间(PRD):<1s 多半是截断/坏文件,>15s 会明显吃掉正片时长。
 * 越界只在表格里标黄提醒,不阻断导入。
 */
const DURATION_MIN_MS = 1_000;
const DURATION_MAX_MS = 15_000;

const formatDuration = (durationMs: number | null) => {
  if (durationMs === null) return '—';
  const totalSeconds = Math.round(durationMs / 1000);
  const mm = Math.floor(totalSeconds / 60);
  const ss = totalSeconds % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};

const isDurationAbnormal = (durationMs: number | null) =>
  durationMs !== null && (durationMs < DURATION_MIN_MS || durationMs > DURATION_MAX_MS);

const formatResolution = (width: number | null, height: number | null) =>
  width && height ? `${width}×${height}` : '—';

export default function LibraryPage() {
  const motionPresets = useUiMotionPresets();
  const slots = useLibraryStore((s) => s.slots, shallow);
  const toastMessage = useLibraryStore((s) => s.toastMessage);
  const renameTargetId = useLibraryStore((s) => s.renameTargetId);
  const renameDraft = useLibraryStore((s) => s.renameDraft);
  const deleteTargetId = useLibraryStore((s) => s.deleteTargetId);

  const importProgress = useLibraryStore((s) => s.importProgress);
  const lastImport = useLibraryStore((s) => s.lastImport);
  const importFromDirectory = useLibraryStore((s) => s.importFromDirectory);

  const showToast = useLibraryStore((s) => s.showToast);
  const startRename = useLibraryStore((s) => s.startRename);
  const setRenameDraft = useLibraryStore((s) => s.setRenameDraft);
  const commitRename = useLibraryStore((s) => s.commitRename);
  const cancelRename = useLibraryStore((s) => s.cancelRename);
  const requestDelete = useLibraryStore((s) => s.requestDelete);
  const cancelDelete = useLibraryStore((s) => s.cancelDelete);
  const confirmDelete = useLibraryStore((s) => s.confirmDelete);

  const backToStart = () => {
    navigateTo('start');
  };

  // 「按目录导入」:选目录 → 列文件 → 逐文件 ffprobe 探测,进度由 store 的 importProgress 真驱动
  const runImport = () => {
    void importFromDirectory();
  };

  // 预览 = 调系统默认播放器打开源文件;没有桌面壳就明说,不假装在播
  const previewSlot = async (slot: LibraryEndingSlot) => {
    if (!desktop?.openPath) {
      showToast('未接桌面壳：预览需在桌面端（Electron）里使用');
      return;
    }
    const result = await desktop.openPath(slot.path);
    if (result && typeof result === 'object' && !result.ok) {
      showToast(`预览失败：${result.error ?? '系统拒绝打开该文件'}`);
    }
  };

  const deleteTarget = slots.find((slot) => slot.id === deleteTargetId) ?? null;

  // 引用规则：只描述推导方式，不写死任何比例
  const referenceRuleText =
    '按当前段数自动均分，除不尽余数从第 1 条起依次多分一条，同片尾不相邻，也可在设置里改手动。';

  const primaryBtn = 'ui-btn ui-btn--primary';
  const secondaryBtn = 'ui-btn ui-btn--secondary';

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans select-none antialiased ">
      <AppTopbar
        title="片尾素材库"
        subtitle="选一个片尾目录，逐文件探测后直接被各项目引用"
        onBack={backToStart}
        right={
          <span className="text-caption font-mono text-brand-primary px-snug py-micro bg-brand-primary/10 rounded-sm border border-brand-primary/20 u-num">
            共 {slots.length} 段素材
          </span>
        }
      />

      <main className="layout-safe flex-1 flex flex-col p-base gap-base">
        <div className="layout-content flex flex-col gap-base">
          {/* 顶部操作条 */}
          <section className="bg-surface-raised border border-border-subtle rounded-md px-base py-snug flex items-center justify-between gap-base shadow-sm">
            <div className="flex items-center gap-snug">
              <button type="button" onClick={runImport} className={primaryBtn}>
                <FolderOpen className="w-3.5 h-3.5" />
                按目录导入
              </button>
            </div>
            <span className="text-caption text-text-muted">
              片尾目录即 N 个编号视频文件，一次导入覆盖旧列表
            </span>
          </section>

          {/* 目录导入进度 / 结果块（状态变化时才出现：motion 页面变体 ≤200ms；reduced-motion 只剩 opacity） */}
          {importProgress && (
            <motion.section
              variants={motionPresets.pageVariants}
              initial="hidden"
              animate="visible"
              className="bg-surface-raised border border-border-subtle rounded-md p-snug shadow-sm flex flex-col gap-tight"
            >
              <div className="flex items-center justify-between gap-base">
                <span className="text-caption font-medium text-text-primary">
                  {importProgress.phase === 'done'
                    ? '目录导入完成'
                    : importProgress.phase === 'error'
                      ? '目录导入失败'
                      : '正在按目录导入'}
                </span>
                {importProgress.total > 0 && (
                  <span className="text-caption text-text-muted u-num font-mono tabular-nums">
                    {importProgress.current}/{importProgress.total}
                  </span>
                )}
              </div>
              {/* 自绘进度条：进度逻辑不动，视觉对齐 PipelineProgress 语言（3px 轨道 surface-elevated + 品牌色填充，插值 ≤250ms） */}
              {importProgress.total > 0 && importProgress.phase !== 'error' && (
                <div className="h-[3px] rounded-full bg-surface-elevated overflow-hidden">
                  <div
                    className="h-full rounded-full bg-brand-primary"
                    style={{
                      width: `${Math.min(100, (importProgress.current / Math.max(importProgress.total, 1)) * 100)}%`,
                      transition: 'width 240ms ease-out',
                    }}
                  />
                </div>
              )}
              <div className="flex items-center justify-between gap-base min-w-0">
                {importProgress.phase === 'done' ? (
                  /* done 阶段 message = 真实结果目录，走 PathText 中置省略 */
                  <PathText path={importProgress.message} maxChars={64} />
                ) : (
                  <span
                    className={`text-caption font-mono truncate ${
                      importProgress.phase === 'error' ? 'text-status-error' : 'text-text-muted'
                    }`}
                    title={importProgress.message}
                  >
                    {importProgress.message}
                  </span>
                )}
                {importProgress.phase === 'done' && lastImport && (
                  <motion.span
                    variants={motionPresets.pageVariants}
                    initial="hidden"
                    animate="visible"
                    className={`text-caption u-num font-mono shrink-0 ${
                      lastImport.failed > 0 ? 'text-status-warning' : 'text-status-success'
                    }`}
                  >
                    成功 {lastImport.imported} 段
                    {lastImport.failed > 0 ? ` · 失败 ${lastImport.failed} 段` : ''}
                  </motion.span>
                )}
              </div>
            </motion.section>
          )}

          {/* 素材列表（表格） */}
          {slots.length === 0 ? (
            <EmptyState
              icon={<ImageOff className="w-5 h-5" />}
              title="未导入片尾"
              description="片尾目录即一组编号视频文件：选目录后逐文件 ffprobe 探测，探测完成的素材供各项目共用引用。"
              action={
                <button type="button" onClick={runImport} className={primaryBtn}>
                  <FolderOpen className="w-3.5 h-3.5" />
                  按目录导入
                </button>
              }
            />
          ) : (
            <div className="bg-surface-raised border border-border-subtle rounded-md shadow-sm">
              {/* 表头：sticky(top-0) + bg-surface-base + 32px 行高；数字列右对齐 */}
              <div className="sticky top-0 z-10 grid grid-cols-12 bg-surface-base rounded-t-md border-b border-border-subtle px-base h-8 items-center text-caption font-semibold text-text-muted">
                <span className="col-span-1">缩略图</span>
                <span className="col-span-3">名称 / 路径</span>
                <span className="col-span-1 text-right">时长</span>
                <span className="col-span-2 text-right">分辨率</span>
                <span className="col-span-1">状态</span>
                <span className="col-span-1">引用</span>
                <span className="col-span-3 text-right">操作</span>
              </div>

              {slots.map((slot, index) => {
                const isRenaming = renameTargetId === slot.id;
                const isFailed = slot.status === 'error';
                return (
                  <div
                    key={slot.id}
                    className={`u-rowbar grid grid-cols-12 px-base py-tight items-center text-caption border-b border-border-subtle last:border-b-0 last:rounded-b-md transition-colors duration-[80ms] hover:bg-surface-elevated ${
                      index % 2 === 0 ? 'bg-surface-base' : 'bg-surface-raised'
                    } ${isFailed ? 'opacity-80' : 'u-row-in'}`}
                  >
                    {/* 缩略图位：没有抽帧能力 → 序号占位块，不造图 */}
                    <div className="col-span-1">
                      <div
                        className="w-12 h-8 rounded-sm border border-border-subtle bg-surface-base flex items-center justify-center font-mono text-micro text-text-muted"
                        title={`片尾序号 ${slot.order}`}
                      >
                        #{slot.order}
                      </div>
                    </div>

                    {/* 名称 + 路径 / 体积 */}
                    <div className="col-span-3 flex flex-col gap-micro min-w-0 pr-snug">
                      {isRenaming ? (
                        <input
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') cancelRename();
                          }}
                          className="u-expand-in bg-surface-base border border-brand-primary rounded-sm px-snug py-micro text-caption text-text-primary font-mono focus:outline-none w-full"
                          aria-label="重命名片尾素材"
                        />
                      ) : (
                        <span className="text-body font-medium text-text-primary truncate">
                          {slot.name}
                        </span>
                      )}
                      {/* 产线引用的定位凭据 = 真实绝对路径，PathText 中置省略、全文进 title */}
                      <PathText path={slot.path} maxChars={36} />
                      {isFailed && (
                        <div className="mt-micro flex items-center gap-micro text-micro text-status-warning u-slide-in-left">
                          <StatusDot status="warn" />
                          <span className="truncate" title={slot.error}>
                            {slot.error ?? '探测失败'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 时长：<1s / >15s 越界用 StatusDot warn + 语义色标黄（阈值见 DURATION_MIN_MS / DURATION_MAX_MS） */}
                    <span
                      className={`col-span-1 inline-flex items-center justify-end gap-micro font-mono u-num ${
                        isDurationAbnormal(slot.durationMs)
                          ? 'text-status-warning'
                          : 'text-text-secondary'
                      }`}
                      title={
                        isDurationAbnormal(slot.durationMs)
                          ? `片尾时长超出 ${DURATION_MIN_MS / 1000}–${DURATION_MAX_MS / 1000}s 参考区间`
                          : undefined
                      }
                    >
                      {isDurationAbnormal(slot.durationMs) && <StatusDot status="warn" />}
                      {formatDuration(slot.durationMs)}
                    </span>

                    {/* 分辨率 */}
                    <span className="col-span-2 font-mono u-num text-right text-text-secondary">
                      {formatResolution(slot.width, slot.height)}
                    </span>

                    {/* 状态：StatusDot 三态语义点，色值走 status-* token */}
                    <span className="col-span-1">
                      {isFailed ? (
                        <span title={slot.error}>
                          <StatusDot status="warn" label="失败" />
                        </span>
                      ) : (
                        <StatusDot status="pass" label="就绪" />
                      )}
                    </span>

                    {/* 引用：M2 产线无回写来源，显示「—」不造假 */}
                    <span className="col-span-1 font-mono text-text-muted">—</span>

                    {/* 操作 */}
                    <div className="col-span-3 flex items-center justify-end gap-micro">
                      {isRenaming ? (
                        <>
                          <button
                            type="button"
                            onClick={commitRename}
                            className="u-press u-focus px-snug py-micro bg-brand-primary text-text-inverse rounded-sm text-caption font-semibold hover:brightness-110 transition-all duration-[80ms]"
                          >
                            保存
                          </button>
                          <button
                            type="button"
                            onClick={cancelRename}
                            className="u-press u-focus px-snug py-micro bg-surface-raised text-text-primary border border-border-subtle rounded-sm text-caption font-medium hover:bg-surface-elevated transition-all duration-[80ms]"
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => previewSlot(slot)}
                            className="u-focus flex items-center gap-micro px-snug py-micro rounded-sm text-caption text-text-secondary border border-transparent hover:text-text-primary hover:bg-surface-elevated hover:border-border-subtle transition-colors duration-[80ms]"
                          >
                            <PlayCircle className="w-3.5 h-3.5" />
                            预览
                          </button>
                          <button
                            type="button"
                            onClick={() => startRename(slot.id)}
                            className="u-focus flex items-center gap-micro px-snug py-micro rounded-sm text-caption text-text-secondary border border-transparent hover:text-text-primary hover:bg-surface-elevated hover:border-border-subtle transition-colors duration-[80ms]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            重命名
                          </button>
                          <button
                            type="button"
                            onClick={() => requestDelete(slot.id)}
                            className="u-focus flex items-center gap-micro px-snug py-micro rounded-sm text-caption text-text-secondary border border-transparent hover:text-status-error hover:bg-status-error/10 hover:border-status-error/20 transition-colors duration-[80ms]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            删除
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 底部引用规则卡（不写死比例）：说明性内容，视觉降一级——虚线描边 + muted，不占面板层级 */}
          {slots.length > 0 && (
            <section className="border border-dashed border-border-subtle rounded-md p-base flex items-start gap-snug">
              <Sparkles className="w-4 h-4 text-text-muted shrink-0 mt-micro" />
              <div className="flex flex-col gap-micro">
                <span className="text-caption font-semibold text-text-secondary">引用规则</span>
                <span className="text-caption text-text-muted leading-relaxed">
                  {referenceRuleText}
                  当前载入 {slots.length} 段，实际分配按段数推导，不出现固定比例。素材库中的片尾由剪辑屏引用，库内增删会同步到所有项目的分配预览。
                </span>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* 删除二次确认弹窗（Radix AlertDialog:Esc / 遮罩点击 = 取消,焦点圈定与 role/aria 由 Radix 承担） */}
      {deleteTarget && (
        <AlertDialog.Root
          open
          onOpenChange={(open) => {
            if (!open) cancelDelete();
          }}
        >
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="u-overlay-in fixed inset-0 z-50 bg-surface-base/55" />
            <AlertDialog.Content
              aria-describedby={undefined}
              className="ui-dlg-panel fixed inset-0 z-50 flex items-center justify-center p-base pointer-events-none"
            >
              <div className="u-modal-in pointer-events-auto w-[420px] bg-surface-raised border border-border-strong rounded-lg shadow-2xl p-base flex flex-col gap-base">
                <div className="flex items-center gap-snug">
                  <AlertTriangle className="w-4 h-4 text-status-error shrink-0" />
                  <AlertDialog.Title asChild>
                    <span className="text-body font-semibold text-text-primary">
                      确认删除该片尾素材？
                    </span>
                  </AlertDialog.Title>
                </div>
                <div className="flex flex-col gap-micro">
                  <span className="text-body font-medium text-text-primary">{deleteTarget.name}</span>
                  <span className="text-caption text-text-muted leading-relaxed">
                    删除后相关项目的片尾分配会回到「自动均分」重新推导，需重新指定；此操作不可撤销。
                  </span>
                </div>
                <div className="flex items-center justify-end gap-snug">
                  <AlertDialog.Cancel asChild>
                    <button
                      type="button"
                      className="u-press u-focus px-base py-tight bg-surface-raised text-text-primary border border-border-subtle rounded-sm text-caption font-medium hover:bg-surface-elevated transition-all duration-[80ms]"
                    >
                      取消
                    </button>
                  </AlertDialog.Cancel>
                  <AlertDialog.Action asChild>
                    <button
                      type="button"
                      onClick={confirmDelete}
                      className="u-press u-focus px-base py-tight bg-status-error text-text-inverse rounded-sm text-caption font-semibold hover:brightness-110 transition-all duration-[80ms]"
                    >
                      确认删除
                    </button>
                  </AlertDialog.Action>
                </div>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      )}

      {/* toast：与开始页 / 导入页同一套 */}
      <Toast message={toastMessage ?? ''} />
    </div>
  );
}
