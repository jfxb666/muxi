import React from 'react';
import { AppTopbar } from '@components/app-topbar';
import { navigateTo } from '../core/navigation';
import { useLibraryStore, type LibraryEndingSlot } from '../stores/library.store';
import { shallow } from 'zustand/shallow';
import { desktop } from '../desktop/bridge';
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
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans select-none antialiased u-page-in">
      <AppTopbar
        title="片尾素材库"
        subtitle="选一个片尾目录，逐文件探测后直接被各项目引用"
        onBack={backToStart}
        right={
          <span className="text-caption font-mono text-brand-primary px-snug py-micro bg-brand-primary/10 rounded-md border border-brand-primary/20 u-num">
            共 {slots.length} 段素材
          </span>
        }
      />

      <main className="layout-safe flex-1 flex flex-col p-base gap-base">
        <div className="layout-content flex flex-col gap-base">
          {/* 顶部操作条 */}
          <section className="bg-surface-raised border border-border-subtle rounded-xl px-base py-snug flex items-center justify-between gap-base shadow-sm">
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

          {/* 目录导入进度 / 结果块 */}
          {importProgress && (
            <section className="bg-surface-raised border border-border-subtle rounded-xl p-snug shadow-sm flex flex-col gap-tight u-expand-in">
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
              {importProgress.total > 0 && importProgress.phase !== 'error' && (
                <div className="h-1 rounded-full bg-surface-base overflow-hidden">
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
                <span
                  className={`text-caption font-mono truncate ${
                    importProgress.phase === 'error' ? 'text-status-error' : 'text-text-muted'
                  }`}
                  title={importProgress.message}
                >
                  {importProgress.message}
                </span>
                {importProgress.phase === 'done' && lastImport && (
                  <span
                    className={`text-caption u-num font-mono shrink-0 ${
                      lastImport.failed > 0 ? 'text-status-warning' : 'text-status-success'
                    }`}
                  >
                    成功 {lastImport.imported} 段
                    {lastImport.failed > 0 ? ` · 失败 ${lastImport.failed} 段` : ''}
                  </span>
                )}
              </div>
            </section>
          )}

          {/* 素材列表（表格） */}
          {slots.length === 0 ? (
            <div className="ui-empty">
              <ImageOff className="w-6 h-6" />
              <span className="ui-text-caption">未导入片尾，点击按目录导入</span>
              <button type="button" onClick={runImport} className={primaryBtn}>
                <FolderOpen className="w-3.5 h-3.5" />
                按目录导入
              </button>
            </div>
          ) : (
            <div className="bg-surface-raised border border-border-subtle rounded-xl overflow-hidden shadow-sm">
              <div className="sticky top-0 z-10 grid grid-cols-12 bg-surface-base border-b border-border-subtle px-base py-tight text-caption font-semibold text-text-muted">
                <span className="col-span-1">缩略图</span>
                <span className="col-span-3">名称 / 路径</span>
                <span className="col-span-1">时长</span>
                <span className="col-span-2">分辨率</span>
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
                    className={`u-rowbar grid grid-cols-12 px-base py-snug items-center text-caption border-b border-border-subtle transition-colors duration-[80ms] hover:bg-surface-elevated ${
                      index % 2 === 0 ? 'bg-surface-base' : 'bg-surface-raised'
                    } ${isFailed ? 'opacity-80' : 'u-row-in'}`}
                  >
                    {/* 缩略图位：没有抽帧能力 → 序号占位块，不造图 */}
                    <div className="col-span-1">
                      <div
                        className="w-14 h-9 rounded border border-border-subtle bg-surface-base flex items-center justify-center font-mono text-micro text-text-muted"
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
                          className="u-expand-in bg-surface-base border border-brand-primary rounded px-snug py-micro text-caption text-text-primary font-mono focus:outline-none w-full"
                          aria-label="重命名片尾素材"
                        />
                      ) : (
                        <span className="text-body font-medium text-text-primary truncate">
                          {slot.name}
                        </span>
                      )}
                      <span className="text-micro text-text-muted font-mono truncate" title={slot.path}>
                        {slot.path}
                      </span>
                      {isFailed && (
                        <div className="mt-micro flex items-center gap-micro text-micro text-status-warning u-slide-in-left">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-warning shrink-0" />
                          <span className="truncate" title={slot.error}>
                            {slot.error ?? '探测失败'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 时长：<1s / >15s 越界标黄（阈值见 DURATION_MIN_MS / DURATION_MAX_MS） */}
                    <span
                      className={`col-span-1 font-mono ${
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
                      {formatDuration(slot.durationMs)}
                    </span>

                    {/* 分辨率 */}
                    <span className="col-span-2 font-mono text-text-secondary">
                      {formatResolution(slot.width, slot.height)}
                    </span>

                    {/* 状态 */}
                    <span className="col-span-1">
                      {isFailed ? (
                        <span
                          className="inline-flex items-center gap-micro text-status-warning"
                          title={slot.error}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-status-warning shrink-0" />
                          失败
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-micro text-status-success">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-success shrink-0" />
                          就绪
                        </span>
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
                            className="u-press u-focus px-snug py-micro bg-brand-primary text-text-inverse rounded-md text-caption font-semibold hover:brightness-110 transition-all duration-[80ms]"
                          >
                            保存
                          </button>
                          <button
                            type="button"
                            onClick={cancelRename}
                            className="u-press u-focus px-snug py-micro bg-surface-raised text-text-primary border border-border-subtle rounded-md text-caption font-medium hover:bg-surface-elevated transition-all duration-[80ms]"
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => previewSlot(slot)}
                            className="u-focus flex items-center gap-micro px-snug py-micro rounded-md text-caption text-text-secondary border border-transparent hover:text-text-primary hover:bg-surface-elevated hover:border-border-subtle transition-colors duration-[80ms]"
                          >
                            <PlayCircle className="w-3.5 h-3.5" />
                            预览
                          </button>
                          <button
                            type="button"
                            onClick={() => startRename(slot.id)}
                            className="u-focus flex items-center gap-micro px-snug py-micro rounded-md text-caption text-text-secondary border border-transparent hover:text-text-primary hover:bg-surface-elevated hover:border-border-subtle transition-colors duration-[80ms]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            重命名
                          </button>
                          <button
                            type="button"
                            onClick={() => requestDelete(slot.id)}
                            className="u-focus flex items-center gap-micro px-snug py-micro rounded-md text-caption text-text-secondary border border-transparent hover:text-status-error hover:bg-status-error/10 hover:border-status-error/20 transition-colors duration-[80ms]"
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

          {/* 底部引用规则卡（不写死比例） */}
          {slots.length > 0 && (
            <section className="bg-surface-raised border border-border-subtle rounded-xl p-base flex items-start gap-snug shadow-sm">
              <Sparkles className="w-4 h-4 text-brand-primary shrink-0 mt-micro" />
              <div className="flex flex-col gap-micro">
                <span className="text-caption font-semibold text-text-primary">引用规则</span>
                <span className="text-caption text-text-muted leading-relaxed">
                  {referenceRuleText}
                  当前载入 {slots.length} 段，实际分配按段数推导，不出现固定比例。素材库中的片尾由剪辑屏引用，库内增删会同步到所有项目的分配预览。
                </span>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* 删除二次确认弹窗 */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-surface-base/55 u-overlay-in">
          <div className="w-[420px] bg-surface-raised border border-border-strong rounded-xl shadow-2xl p-base flex flex-col gap-base u-modal-in">
            <div className="flex items-center gap-snug">
              <AlertTriangle className="w-4 h-4 text-status-error shrink-0" />
              <span className="text-body font-semibold text-text-primary">
                确认删除该片尾素材？
              </span>
            </div>
            <div className="flex flex-col gap-micro">
              <span className="text-body font-medium text-text-primary">{deleteTarget.name}</span>
              <span className="text-caption text-text-muted leading-relaxed">
                删除后相关项目的片尾分配会回到「自动均分」重新推导，需重新指定；此操作不可撤销。
              </span>
            </div>
            <div className="flex items-center justify-end gap-snug">
              <button
                type="button"
                onClick={cancelDelete}
                className="u-press u-focus px-base py-tight bg-surface-raised text-text-primary border border-border-subtle rounded-md text-caption font-medium hover:bg-surface-elevated transition-all duration-[80ms]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="u-press u-focus px-base py-tight bg-status-error text-text-inverse rounded-md text-caption font-semibold hover:brightness-110 transition-all duration-[80ms]"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* toast：与开始页 / 导入页同一套 */}
      <Toast message={toastMessage ?? ''} />
    </div>
  );
}
