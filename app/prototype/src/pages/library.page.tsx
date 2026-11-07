import React, { useState } from 'react';
import { AppTopbar } from '@components/app-topbar';
import { navigateTo } from '../core/navigation';
import { useLibraryStore, type LibraryEndingSlot } from '../stores/library.store';
import { shallow } from 'zustand/shallow';
import {
  AlertTriangle,
  ImageOff,
  Pencil,
  PlayCircle,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { Toast } from '../components/ui/toast';

const fileNameOf = (slot: LibraryEndingSlot) =>
  `${slot.name
    .replace(/\s+/g, '_')
    .replace(/[（）()]/g, '')}_${slot.id.replace(/[^a-zA-Z0-9]/g, '').slice(-4) || 'clip'}.mp4`;

export default function LibraryPage() {
  const slots = useLibraryStore((s) => s.slots, shallow);
  const toastMessage = useLibraryStore((s) => s.toastMessage);
  const renameTargetId = useLibraryStore((s) => s.renameTargetId);
  const renameDraft = useLibraryStore((s) => s.renameDraft);
  const deleteTargetId = useLibraryStore((s) => s.deleteTargetId);
  const uploadPanelOpen = useLibraryStore((s) => s.uploadPanelOpen);

  const importProgress = useLibraryStore((s) => s.importProgress);
  const importSkippedCount = useLibraryStore((s) => s.importSkippedCount);
  const startImport = useLibraryStore((s) => s.startImport);
  const finishImport = useLibraryStore((s) => s.finishImport);
  const advanceImport = useLibraryStore((s) => s.advanceImport);

  const showToast = useLibraryStore((s) => s.showToast);
  const startRename = useLibraryStore((s) => s.startRename);
  const setRenameDraft = useLibraryStore((s) => s.setRenameDraft);
  const commitRename = useLibraryStore((s) => s.commitRename);
  const cancelRename = useLibraryStore((s) => s.cancelRename);
  const requestDelete = useLibraryStore((s) => s.requestDelete);
  const cancelDelete = useLibraryStore((s) => s.cancelDelete);
  const confirmDelete = useLibraryStore((s) => s.confirmDelete);
  const openUploadPanel = useLibraryStore((s) => s.openUploadPanel);
  const closeUploadPanel = useLibraryStore((s) => s.closeUploadPanel);
  const uploadFiles = useLibraryStore((s) => s.uploadFiles);

  // 拖拽上传交互
  const [dragActive, setDragActive] = useState(false);
  const [dashPulseKey, setDashPulseKey] = useState(0);
  // 上传完成后新行高亮 2 秒
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const highlightTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const importTimers = React.useRef<ReturnType<typeof setTimeout>[]>([]);

  const backToStart = () => {
    navigateTo('start');
  };

  // 「按目录导入」演示：进度 0 → 3 → 6 → 8 平滑推进，再落定完成态
  const runImport = () => {
    importTimers.current.forEach((timer) => clearTimeout(timer));
    importTimers.current = [];
    startImport();
    [3, 6, 8].forEach((done, index) => {
      importTimers.current.push(
        setTimeout(() => advanceImport(done), 240 * (index + 1)),
      );
    });
    importTimers.current.push(setTimeout(() => finishImport(), 240 * 4));
  };

  const handleUpload = () => {
    const beforeIds = new Set(useLibraryStore.getState().slots.map((slot) => slot.id));
    uploadFiles();
    const next = useLibraryStore.getState().slots;
    const added = next.find((slot) => !beforeIds.has(slot.id));
    if (added) {
      setHighlightId(added.id);
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
      highlightTimer.current = setTimeout(() => setHighlightId(null), 2000);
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
        subtitle="上传一次，各项目直接选，不重复上传"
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
              <button type="button" onClick={openUploadPanel} className={primaryBtn}>
                <UploadCloud className="w-3.5 h-3.5" />
                上传片尾素材
              </button>
              <button type="button" onClick={runImport} className={secondaryBtn}>
                按目录导入
              </button>
            </div>
            <span className="text-caption text-text-muted">
              素材上传一次，各项目直接引用，无需重复上传
            </span>
          </section>

          {/* 上传面板（支持拖拽 MP4 / MOV） */}
          {uploadPanelOpen && (
            <section className="bg-surface-raised border border-border-subtle rounded-xl p-snug flex flex-col gap-snug shadow-sm u-expand-in">
              <div
                key={dashPulseKey}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!dragActive) {
                    setDragActive(true);
                    setDashPulseKey((key) => key + 1);
                  }
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                  handleUpload();
                }}
                className={`rounded-lg border-2 border-dashed p-comfortable flex flex-col items-center gap-tight transition-colors duration-[80ms] ${
                  dragActive
                    ? 'border-brand-primary bg-brand-primary/5 u-dash-once'
                    : 'border-border-strong'
                }`}
              >
                <UploadCloud className={`w-6 h-6 ${dragActive ? 'text-brand-primary' : 'text-text-muted'}`} />
                <span className="text-body text-text-primary">拖拽 MP4 / MOV 到此处</span>
                <span className="text-caption text-text-muted">
                  单个文件 ≤ 200 MB；单条解析失败不中断其余文件
                </span>
              </div>
              <div className="flex items-center gap-snug">
                <button type="button" onClick={handleUpload} className={primaryBtn}>
                  选择文件
                </button>
                <button type="button" onClick={runImport} className={secondaryBtn}>
                  按目录导入
                </button>
                <button type="button" onClick={closeUploadPanel} className={secondaryBtn}>
                  取消
                </button>
              </div>
            </section>
          )}

          {/* 目录导入进度块 */}
          {importProgress && (
            <section className="bg-surface-raised border border-border-subtle rounded-xl p-snug shadow-sm flex flex-col gap-tight u-expand-in">
              <div className="flex items-center justify-between gap-base">
                <span className="text-caption font-medium text-text-primary">正在按目录导入</span>
                <span className="text-caption text-text-muted u-num font-mono tabular-nums">
                  已导入 {importProgress.done}/{importProgress.total}
                </span>
              </div>
              <div className="h-1 rounded-full bg-surface-base overflow-hidden">
                <div
                  className="h-full rounded-full bg-brand-primary"
                  style={{
                    width: `${(importProgress.done / Math.max(importProgress.total, 1)) * 100}%`,
                    transition: 'width 240ms ease-out',
                  }}
                />
              </div>
              {importSkippedCount > 0 && (
                <span className="text-caption text-text-muted u-num font-mono">
                  {importSkippedCount} 条已存在，已跳过
                </span>
              )}
            </section>
          )}

          {/* 素材列表（表格） */}
          {slots.length === 0 ? (
            <div className="ui-empty">
              <ImageOff className="w-6 h-6" />
              <span className="ui-text-caption">
                素材库为空，请先上传片尾素材后才能被各项目共用
              </span>
              <button type="button" onClick={openUploadPanel} className={primaryBtn}>
                <UploadCloud className="w-3.5 h-3.5" />
                上传片尾素材
              </button>
            </div>
          ) : (
            <div className="bg-surface-raised border border-border-subtle rounded-xl overflow-hidden shadow-sm">
              <div className="sticky top-0 z-10 grid grid-cols-12 bg-surface-base border-b border-border-subtle px-base py-tight text-caption font-semibold text-text-muted">
                <span className="col-span-1">缩略图</span>
                <span className="col-span-4">名称 / 文件名</span>
                <span className="col-span-2">时长</span>
                <span className="col-span-2">分辨率</span>
                <span className="col-span-3 text-right">操作</span>
              </div>

              {slots.map((slot, index) => {
                const isRenaming = renameTargetId === slot.id;
                const isDupeOrFailed = !!(slot.isDuplicate || slot.uploadFailed);
                return (
                  <div
                    key={slot.id}
                    data-active={highlightId === slot.id ? 'true' : undefined}
                    className={`u-rowbar grid grid-cols-12 px-base py-snug items-center text-caption border-b border-border-subtle transition-colors duration-[80ms] hover:bg-surface-elevated ${
                      index % 2 === 0 ? 'bg-surface-base' : 'bg-surface-raised'
                    } ${isDupeOrFailed ? 'opacity-60' : 'u-row-in'} ${
                      highlightId === slot.id ? 'u-amber-fade' : ''
                    }`}
                  >
                    {/* 缩略图 */}
                    <div className="col-span-1">
                      <img
                        src={slot.thumb}
                        alt={slot.name}
                        className="w-14 h-9 rounded object-cover border border-border-subtle"
                      />
                    </div>

                    {/* 名称 + 文件名 / 大小 */}
                    <div className="col-span-4 flex flex-col gap-micro min-w-0 pr-snug">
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
                        <span className="flex items-center gap-micro min-w-0">
                          <span className="text-body font-medium text-text-primary truncate">
                            {slot.name}
                          </span>
                          {slot.isDuplicate && (
                            <span className="u-fade-in px-micro py-micro rounded bg-surface-elevated text-text-muted border border-border-subtle text-micro shrink-0">
                              已存在，跳过
                            </span>
                          )}
                        </span>
                      )}
                      <span className="text-micro text-text-muted font-mono truncate" title={fileNameOf(slot)}>
                        {fileNameOf(slot)} · {slot.fileSize}
                      </span>
                      {slot.uploadFailed && (
                        <div className="mt-micro flex items-center gap-micro text-micro text-status-warning u-slide-in-left">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-warning shrink-0" />
                          解析失败：无视频流
                        </div>
                      )}
                    </div>

                    {/* 时长 */}
                    <span className="col-span-2 font-mono text-text-secondary">{slot.duration}</span>

                    {/* 分辨率 */}
                    <span className="col-span-2 font-mono text-text-secondary">{slot.resolution}</span>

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
                            onClick={() => showToast(`正在预览「${slot.name}」：${slot.subtitle}`)}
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
