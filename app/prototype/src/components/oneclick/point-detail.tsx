/**
 * 点详情卡(Task 4,ui-upgrade-plan §5.2 + v6 原型 U2 点详情):
 * - 显示 类型·第N集·时间·来源 + description + 断点理由 + 钩子类型
 * - 「换一句 N/M」循环 narration_candidates 写 assigned_narration(无候选禁用)
 * - textarea:有候选改 assigned_narration,无候选改 description(失焦提交)
 * - 本集内 ‹ › 遍历、删除打点;全部经 createPointSync 乐观提交(失败回滚 + toast)
 */
import { Trash2, Undo2 } from 'lucide-react';
import React from 'react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import {
  createPointSync,
  cycleNarration,
  pointEditGuardMessage,
  type PointSync,
} from '../../utils/oneclick-points';
import { fmtTime } from '../video-preview';

const NAV_BTN =
  'rounded-sm border border-border-subtle bg-surface-base p-micro text-text-secondary u-t-hover hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40';

export function PointDetail() {
  const points = useOneclickStore((s) => s.points);
  const selectedPointId = useOneclickStore((s) => s.selectedPointId);
  const pointUndo = useOneclickStore((s) => s.pointUndo);
  const [toast, setToast] = React.useState('');
  const [draft, setDraft] = React.useState('');

  const sync = React.useMemo<PointSync | null>(() => {
    const bridge = desktop;
    if (!bridge?.aiPointsUpsert || !bridge.aiPointsDelete) return null;
    return createPointSync(bridge, {
      getPoints: () => useOneclickStore.getState().points,
      setPoints: (next) => useOneclickStore.getState().setPoints(next),
      toast: setToast,
      pushUndo: (entry) => useOneclickStore.getState().pushPointUndo(entry),
    });
  }, []);

  React.useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const selected = points.find((p) => p.point_id === selectedPointId) ?? null;
  const siblings = selected
    ? points.filter((p) => p.episode === selected.episode)
    : [];
  const indexInSiblings = selected
    ? siblings.findIndex((p) => p.point_id === selected.point_id)
    : -1;
  const candidates = selected?.narration_candidates ?? [];
  // 自定义旁白不在候选里时 indexOf 得 -1,标签显示 0/M(与 v6 一致)
  const candidateIndex = selected
    ? candidates.indexOf(selected.assigned_narration ?? '')
    : -1;
  // 有候选 = 编辑 assigned_narration;无候选 = 退化为编辑 description
  const narrMode = candidates.length > 0;

  // 选中点或其可编辑文本被外部改动(换一句/乐观回滚)时,textarea 跟随
  React.useEffect(() => {
    if (!selected) return;
    setDraft(narrMode ? selected.assigned_narration ?? '' : selected.description ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedPointId,
    narrMode,
    selected?.assigned_narration,
    selected?.description,
  ]);

  // P1-1 生成锁:演示集/识别或合成进行中冻结点级编辑(评审 round1)
  const guardPointEdit = (): PointSync | null => {
    const blocked = pointEditGuardMessage(useOneclickStore.getState());
    if (blocked) {
      setToast(blocked);
      return null;
    }
    if (!sync) {
      setToast('桌面端不可用,打点需在应用内操作');
      return null;
    }
    return sync;
  };

  const commitDraft = () => {
    if (!selected) return;
    const current = narrMode
      ? selected.assigned_narration ?? ''
      : selected.description ?? '';
    if (draft === current) return;
    const syncNow = guardPointEdit();
    if (!syncNow) return;
    void syncNow.update(
      selected.point_id,
      narrMode ? { assigned_narration: draft } : { description: draft },
    );
  };

  const cycleOne = (dir: 1 | -1) => {
    if (!selected || candidates.length === 0) return;
    const syncNow = guardPointEdit();
    if (!syncNow) return;
    const next = cycleNarration(selected, dir);
    void syncNow.update(selected.point_id, { assigned_narration: next.text });
  };

  const stepSibling = (dir: 1 | -1) => {
    if (!selected) return;
    const nextIndex = indexInSiblings + dir;
    const next = siblings[nextIndex];
    if (!next) return;
    useOneclickStore.getState().setSelectedPoint(next.point_id);
  };

  const removeSelected = () => {
    if (!selected) return;
    const syncNow = guardPointEdit();
    if (!syncNow) return;
    void (async () => {
      const ok = await syncNow.remove(selected.point_id);
      if (ok) useOneclickStore.getState().setSelectedPoint('');
    })();
  };

  const toastNode = toast ? (
    <div className="fixed bottom-loose left-1/2 z-50 -translate-x-1/2 rounded-md border border-border-subtle bg-surface-elevated px-snug py-tight text-caption text-text-primary shadow-[var(--shadow-overlay)] u-toast-in">
      {toast}
    </div>
  ) : null;

  if (!selected) {
    return (
      <div
        className="flex flex-col gap-snug u-glass rounded-xl p-base"
        data-testid="point-detail-empty"
      >
        <p className="text-caption text-text-muted">
          在时间轴上选择一个打点,这里显示并编辑它的旁白与详情。
        </p>
        {toastNode}
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-snug u-glass rounded-xl p-base"
      data-testid="point-detail"
    >
      <div className="flex items-center justify-between gap-snug">
        <div className="flex min-w-0 flex-wrap items-center gap-micro">
          <span
            className={`rounded-sm px-micro py-[1px] text-micro font-semibold ${
              selected.type === 'highlight'
                ? 'bg-brand-primary/15 text-brand-primary'
                : 'bg-type-hook/15 text-type-hook'
            }`}
          >
            {selected.type === 'highlight' ? '高光' : '钩子'}
          </span>
          <span className="text-body-sm font-medium text-text-primary">
            第 {selected.episode} 集
          </span>
          <span className="font-mono text-micro text-text-muted u-num">
            {fmtTime(selected.start_ms / 1000)} – {fmtTime(selected.end_ms / 1000)}
          </span>
          <span className="rounded-sm bg-surface-base px-micro text-micro text-text-muted">
            {selected.source === 'manual' ? '手动' : 'AI'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-micro">
          <button
            type="button"
            data-testid="point-detail-undo"
            onClick={() => useOneclickStore.getState().undoPointEdit()}
            disabled={pointUndo.length === 0 || Boolean(pointEditGuardMessage(useOneclickStore.getState()))}
            title={pointUndo.length > 0 ? '撤销最近一次打点改动(Ctrl+Z)' : '没有可撤销的打点操作'}
            className="rounded-sm border border-border-subtle bg-surface-base p-micro text-text-muted u-t-hover hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={removeSelected}
            aria-label="删除该打点"
            title="删除该打点(右键时间轴上的点同效)"
            className="rounded-sm border border-border-subtle bg-surface-base p-micro text-text-muted u-t-hover hover:border-status-error hover:text-status-error"
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </div>

      {siblings.length > 1 ? (
        <div className="flex items-center gap-micro text-micro text-text-muted">
          <button
            type="button"
            aria-label="上一个点"
            disabled={indexInSiblings <= 0}
            onClick={() => stepSibling(-1)}
            className={NAV_BTN}
          >
            ‹
          </button>
          <span>
            点 {indexInSiblings + 1}/{siblings.length}
          </span>
          <button
            type="button"
            aria-label="下一个点"
            disabled={indexInSiblings >= siblings.length - 1}
            onClick={() => stepSibling(1)}
            className={NAV_BTN}
          >
            ›
          </button>
        </div>
      ) : null}

      {selected.description ? (
        <p className="text-caption leading-relaxed text-text-secondary">
          {selected.description}
        </p>
      ) : null}

      <div className="flex items-start gap-snug">
        <button
          type="button"
          data-testid="cycle-narration"
          onClick={() => cycleOne(1)}
          disabled={candidates.length === 0}
          className="shrink-0 rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-body-sm font-medium text-text-primary u-t-hover hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          换一句
          {candidates.length === 0 ? '' : ` ${candidateIndex + 1}/${candidates.length}`}
        </button>
        <p className="min-w-0 flex-1 text-caption leading-relaxed text-text-secondary">
          {selected.assigned_narration || '未指定旁白'}
        </p>
      </div>

      <textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commitDraft}
        rows={3}
        placeholder={narrMode ? '改写本句旁白(失焦提交)' : '补充描述(失焦提交)'}
        className="w-full resize-y rounded-md border border-border-control bg-surface-base px-snug py-tight text-body-sm text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:shadow-[0_0_0_3px_hsl(var(--color-brand-primary)/0.14)] focus:outline-none"
      />

      {selected.end_point_reason ? (
        <p className="text-caption text-text-secondary">
          <span className="text-text-muted">断点理由 · </span>
          {selected.end_point_reason}
        </p>
      ) : null}
      {selected.hook_type ? (
        <p className="text-caption text-text-secondary">
          <span className="text-text-muted">钩子类型 · </span>
          {selected.hook_type}
        </p>
      ) : null}
      {toastNode}
    </div>
  );
}
