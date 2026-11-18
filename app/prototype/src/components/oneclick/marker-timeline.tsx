/**
 * oneclick 阶段 2 中栏(Task 4):视频播放器 + 时间轴打点轨 + 点详情。
 * 交互(ui-upgrade-plan §5.1/§5.2 + v6 原型 U2 中栏):
 * - 工具栏切「添加高光 / 添加钩子」;时间轴空白点击 = 点击位置加默认 span 点(高光 4s / 钩子 3s)
 * - 拖已有点 = 改 start_ms/end_ms(主体移动保 span,左右边缘调端);原地点击 = 选中并跳播
 * - 右键点 = 删;点详情卡见 point-detail
 * 全部点级改动经 createPointSync 乐观提交(失败回滚 + toast),不碰整份覆盖接口。
 * 演示集只读:交互一律 toast 提示,不写点。
 */
import { ChevronLeft, ChevronRight, Diamond, Star } from 'lucide-react';
import React from 'react';
import { desktop } from '../../desktop/bridge';
import type { AiPoint } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { pushToast } from '../ui/toast';
import {
  createPointSync,
  DEFAULT_MANUAL_SPAN_MS,
  msFromRatio,
  pointEditGuardMessage,
  type PointSync,
} from '../../utils/oneclick-points';
import { clampManualPoint } from '../../utils/oneclick-clamp';
import { markerHeatBuckets } from '../../utils/marker-visual';
import { EmptyState } from '../ui/empty-state';
import { PointDetail } from './point-detail';
import { fmtTime, VideoPreview, type VideoPreviewState } from '../video-preview';

/** 拖拽改端时的最小 span,防止把点压成 0 长度 */
const MIN_SPAN_MS = 200;

type DragMode = 'move' | 'start' | 'end';

interface DragState {
  id: string;
  mode: DragMode;
  startMs: number;
  endMs: number;
  grabOffset: number;
  origStart: number;
  origEnd: number;
}

interface TrackEpisode {
  episode: number;
  name: string;
  path: string;
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const NAV_BTN =
  'rounded-sm border border-border-subtle bg-surface-base p-micro text-text-secondary u-t-hover hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40';

export function MarkerTimeline({ showPointDetail = true }: { showPointDetail?: boolean } = {}) {
  const materialDir = useOneclickStore((s) => s.materialDir);
  const projectName = useOneclickStore((s) => s.projectName);
  const demoId = useOneclickStore((s) => s.demoId);
  const points = useOneclickStore((s) => s.points);
  const activeEpisode = useOneclickStore((s) => s.activeEpisode);
  const markType = useOneclickStore((s) => s.markType);
  const selectedPointId = useOneclickStore((s) => s.selectedPointId);
  const previewHue = useOneclickStore((s) => s.previewHue);
  const setPreviewHue = useOneclickStore((s) => s.setPreviewHue);
  const tags = useOneclickStore((s) => s.tags);
  const shortcutCmd = useOneclickStore((s) => s.shortcutCmd);

  const [episodes, setEpisodes] = React.useState<TrackEpisode[]>([]);
  const [srcUrl, setSrcUrl] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<{ id: string; startMs: number; endMs: number } | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const pointUndo = useOneclickStore((s) => s.pointUndo);

  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const dragRef = React.useRef<DragState | null>(null);
  const movedRef = React.useRef(false);
  const durationRef = React.useRef(0);
  const currentTimeRef = React.useRef(0);
  const seekRef = React.useRef<((sec: number) => void) | null>(null);
  const urlCacheRef = React.useRef(new Map<string, string>());

  // 点级乐观同步器:port 直连 store,toast 走全局 toast;成功改动进 store 撤销栈(单一事实源)
  const sync = React.useMemo<PointSync | null>(() => {
    const bridge = desktop;
    if (!bridge?.aiPointsUpsert || !bridge.aiPointsDelete) return null;
    return createPointSync(bridge, {
      getPoints: () => useOneclickStore.getState().points,
      setPoints: (next) => useOneclickStore.getState().setPoints(next),
      toast: (message) => pushToast(message),
      pushUndo: (entry) => useOneclickStore.getState().pushPointUndo(entry),
    });
  }, []);

  // 分集列表:materialDir 下自然序列文件(演示集指向示例素材,同样可播)
  React.useEffect(() => {
    const bridge = desktop;
    if (!materialDir || !bridge?.listEpisodes) return undefined;
    let alive = true;
    void (async () => {
      try {
        const listed = await bridge.listEpisodes(materialDir);
        if (!alive) return;
        if (!listed.ok) {
          setEpisodes([]);
          pushToast(listed.error || '分集目录不可访问', 'error');
          return;
        }
        setEpisodes(listed.episodes.map((entry, index) => ({
          episode: index + 1,
          name: entry.name,
          path: entry.path,
        })));
      } catch (error) {
        if (alive) pushToast(`读取分集失败:${errorText(error)}`, 'error');
      }
    })();
    return () => {
      alive = false;
    };
  }, [materialDir]);

  // 点级工作集:真实工程拉全量 getAiPoints(演示集跳过,恒空不落盘)
  React.useEffect(() => {
    const bridge = desktop;
    if (!materialDir || demoId || !bridge?.getAiPoints) return undefined;
    let alive = true;
    void (async () => {
      try {
        const list = await bridge.getAiPoints();
        if (alive && Array.isArray(list)) useOneclickStore.getState().setPoints(list);
      } catch (error) {
        if (alive) pushToast(`读取打点失败:${errorText(error)}`, 'error');
      }
    })();
    return () => {
      alive = false;
    };
  }, [materialDir, demoId]);

  // 首次拿到分集后自动选第 1 集
  React.useEffect(() => {
    if (episodes.length === 0) return;
    if (useOneclickStore.getState().activeEpisode === 0) {
      useOneclickStore.getState().setActiveEpisode(episodes[0].episode);
    }
  }, [episodes]);

  // 当前集片源 media:// 解析(带缓存;拒绝给 reason)
  const currentEpisode = episodes.find((e) => e.episode === activeEpisode) ?? null;
  React.useEffect(() => {
    const bridge = desktop;
    const path = currentEpisode?.path;
    if (!bridge?.mediaUrl || !path) {
      setSrcUrl(null);
      return undefined;
    }
    const cached = urlCacheRef.current.get(path);
    if (cached) {
      setSrcUrl(cached);
      return undefined;
    }
    let alive = true;
    void (async () => {
      try {
        const res = await bridge.mediaUrl(path);
        if (!alive) return;
        if (res.ok && res.url) {
          urlCacheRef.current.set(path, res.url);
          setSrcUrl(res.url);
        } else {
          setSrcUrl(null);
          pushToast(res.reason || '片源加载失败,该集无法预览', 'error');
        }
      } catch (error) {
        if (alive) {
          setSrcUrl(null);
          pushToast(`片源加载失败:${errorText(error)}`, 'error');
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [currentEpisode]);

  // 播放状态只写 ref(onTimeChange 必须稳定,否则 VideoPreview 的上报 effect 每帧重跑)
  const onMediaTime = React.useCallback((current: number, duration: number) => {
    durationRef.current = duration;
    currentTimeRef.current = current;
  }, []);

  const ratioFromClientX = (clientX: number): number | null => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return null;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const guardPointEdit = (): PointSync | null => {
    // P1-1 生成锁:演示集/识别或合成进行中冻结打点面(共用纯函数,评审 round1)
    const blocked = pointEditGuardMessage(useOneclickStore.getState());
    if (blocked) {
      pushToast(blocked);
      return null;
    }
    if (!sync) {
      pushToast('桌面端不可用,打点需在应用内操作', 'error');
      return null;
    }
    return sync;
  };

  // 加默认类型点(高光 4s / 钩子 3s),加成后选中新点;轨道点击与快捷键(H/K 播放头)共用
  const addManualPoint = (startMs: number, type: AiPoint['type'] = markType) => {
    const syncNow = guardPointEdit();
    if (!syncNow) return;
    const durationMs = Math.round(durationRef.current * 1000);
    if (durationMs <= 0) {
      pushToast('片源时长未知,等视频就绪后再打点');
      return;
    }
    // M6:右缘/贴边点击用 MIN_SPAN_MS 钳制,跨度不足贴住边界,不产生零长点
    const span = clampManualPoint(startMs, durationMs, DEFAULT_MANUAL_SPAN_MS[type], MIN_SPAN_MS);
    if (!span) {
      pushToast('片源时长不足,无法打点');
      return;
    }
    void (async () => {
      const id = await syncNow.add({
        episode: activeEpisode,
        sub_index: 0,
        start_ms: span.startMs,
        end_ms: span.endMs,
        type,
        score: 0,
        description: '',
        tag: type === 'highlight' ? '手动高光' : '手动钩子',
        source: 'manual',
      });
      if (id) useOneclickStore.getState().setSelectedPoint(id);
    })();
  };

  const onTrackPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const ratio = ratioFromClientX(event.clientX);
    if (ratio === null) return;
    addManualPoint(msFromRatio(ratio, Math.round(durationRef.current * 1000)));
  };

  const removePoint = (pointId: string) => {
    const syncNow = guardPointEdit();
    if (!syncNow) return;
    void (async () => {
      const ok = await syncNow.remove(pointId);
      if (!ok) return;
      if (useOneclickStore.getState().selectedPointId === pointId) {
        useOneclickStore.getState().setSelectedPoint('');
      }
      pushToast('已删除 1 个打点');
    })();
  };

  // v5 快捷键命令消费:页面捕获层 emit → 这里执行(H/K 在播放头加点,Del 删选中点)
  React.useEffect(() => {
    if (shortcutCmd.kind === 'none') return;
    if (shortcutCmd.kind === 'delete-point') {
      const target = useOneclickStore.getState().selectedPointId;
      if (target) removePoint(target);
      return;
    }
    const headMs = Math.round((currentTimeRef.current || 0) * 1000);
    if (shortcutCmd.kind === 'add-highlight') addManualPoint(headMs, 'highlight');
    else if (shortcutCmd.kind === 'add-hook') addManualPoint(headMs, 'hook');
    // eslint 未启用;effect 只随 shortcutCmd 变化重放,闭包内函数取当帧状态
  }, [shortcutCmd]);

  // 拖拽:主体移动保 span,左右边缘调端;松手才提交一次 IPC,原地点击 = 选中并跳播
  const beginDrag = (point: AiPoint, mode: DragMode, event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!guardPointEdit()) return;
    useOneclickStore.getState().setSelectedPoint(point.point_id);
    movedRef.current = false;
    const durationMs = Math.round(durationRef.current * 1000);
    const ratio = ratioFromClientX(event.clientX);
    dragRef.current = {
      id: point.point_id,
      mode,
      startMs: point.start_ms,
      endMs: point.end_ms,
      grabOffset: ratio === null ? 0 : msFromRatio(ratio, durationMs) - point.start_ms,
      origStart: point.start_ms,
      origEnd: point.end_ms,
    };
    setPreview({ id: point.point_id, startMs: point.start_ms, endMs: point.end_ms });
    setDragging(true);
  };

  React.useEffect(() => {
    if (!dragging) return undefined;
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const ratio = ratioFromClientX(event.clientX);
      if (ratio === null) return;
      movedRef.current = true;
      const durationMs = Math.round(durationRef.current * 1000);
      const ms = msFromRatio(ratio, durationMs);
      let startMs = drag.startMs;
      let endMs = drag.endMs;
      if (drag.mode === 'move') {
        const span = drag.endMs - drag.startMs;
        startMs = Math.max(0, Math.min(ms - drag.grabOffset, Math.max(0, durationMs - span)));
        endMs = startMs + span;
      } else if (drag.mode === 'start') {
        startMs = Math.max(0, Math.min(ms, drag.endMs - MIN_SPAN_MS));
      } else {
        endMs = Math.min(durationMs, Math.max(ms, drag.startMs + MIN_SPAN_MS));
      }
      dragRef.current = { ...drag, startMs, endMs };
      setPreview({ id: drag.id, startMs, endMs });
    };
    const onUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      setDragging(false);
      setPreview(null);
      if (!drag) return;
      const changed = drag.startMs !== drag.origStart || drag.endMs !== drag.origEnd;
      if (!movedRef.current || !changed) {
        // 原地点击:播放头跳到点起点(选中已在 pointerdown 落库)
        seekRef.current?.(drag.origStart / 1000);
        return;
      }
      const syncNow = sync;
      if (!syncNow) {
        pushToast('桌面端不可用,打点需在应用内操作', 'error');
        return;
      }
      void syncNow.update(drag.id, { start_ms: drag.startMs, end_ms: drag.endMs });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);

  const stepEpisode = (dir: 1 | -1) => {
    if (episodes.length === 0) return;
    const next = Math.max(1, Math.min(activeEpisode + dir, episodes.length));
    useOneclickStore.getState().setActiveEpisode(next);
  };

  const renderMarker = (point: AiPoint, total: number) => {
    const isActive = preview?.id === point.point_id;
    const startMs = isActive && preview ? preview.startMs : point.start_ms;
    const endMs = isActive && preview ? preview.endMs : point.end_ms;
    const selectedNow = selectedPointId === point.point_id;
    const leftPct = (Math.min(Math.max(startMs, 0), total) / total) * 100;
    const widthPct = Math.max(((Math.max(endMs, startMs) - Math.max(startMs, 0)) / total) * 100, 0.6);
    return (
      <div
        key={point.point_id}
        data-testid={`marker-${point.type}`}
        title={`${point.type === 'highlight' ? '高光' : '钩子'} · ${fmtTime(startMs / 1000)} – ${fmtTime(endMs / 1000)}`}
        onPointerDown={(event) => beginDrag(point, 'move', event)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          removePoint(point.point_id);
        }}
        className={`absolute bottom-1 top-1 cursor-grab rounded-sm border ${point.type === 'highlight' ? 'border-black/25 bg-brand-primary' : 'border-black/25 bg-type-hook'} ${selectedNow ? 'ring-2 ring-focus-ring ring-offset-1 ring-offset-surface-base' : 'opacity-90'} ${isActive ? 'cursor-grabbing' : ''} ${point.type === 'highlight' ? 'shadow-[inset_0_1px_0_hsl(0_0%_100%/0.3)]' : ''}`}
        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
      >
        <span
          aria-hidden="true"
          className="absolute left-0 top-0 h-full w-2 cursor-ew-resize"
          onPointerDown={(event) => beginDrag(point, 'start', event)}
        />
        <span
          aria-hidden="true"
          className="absolute right-0 top-0 h-full w-2 cursor-ew-resize"
          onPointerDown={(event) => beginDrag(point, 'end', event)}
        />
      </div>
    );
  };

  const renderTrack = ({
    current,
    duration,
    seekTo,
  }: VideoPreviewState & { seekTo: (sec: number) => void }) => {
    seekRef.current = seekTo;
    const visible = points.filter((p) => p.episode === activeEpisode);
    // 视频元数据未就绪时(duration=0)退回本集已知时长,避免 total=1 产生百万%宽度的标记
    const episodeDurationSec =
      tags?.episodes.find((episodeTag) => episodeTag.episode === activeEpisode)?.durationSec ?? null;
    const fallbackMs =
      episodeDurationSec && episodeDurationSec > 0
        ? episodeDurationSec * 1000
        : Math.max(visible.reduce((maxEnd, p) => Math.max(maxEnd, p.end_ms), 0), 60_000);
    const total = Math.max(1, Math.round(duration > 0 ? duration * 1000 : fallbackMs));
    const playPct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
    // W2.3 双轨热度:10s 桶高光/钩子计数,一眼读出哪段钩子密
    const heat = markerHeatBuckets(visible, total);
    const heatMax = Math.max(1, ...heat.highlight, ...heat.hook);
    return (
      <div className="flex flex-col gap-micro" data-testid="marker-timeline">
        <div className="flex items-center justify-between gap-snug text-micro text-text-muted">
          <span className="font-mono">{fmtTime(current)} / {fmtTime(duration)}</span>
          <span>空白点击加点 · 拖动改点 · 右键删</span>
        </div>
        {/* W2.3 双轨图例 */}
        <div className="flex items-center gap-snug text-micro text-text-muted" data-testid="marker-legend">
          <span className="inline-flex items-center gap-micro">
            <span aria-hidden="true" className="h-2 w-4 rounded-sm bg-brand-primary" />
            高光轨
          </span>
          <span className="inline-flex items-center gap-micro">
            <span aria-hidden="true" className="h-2 w-4 rounded-sm bg-type-hook" />
            钩子轨
          </span>
          <span className="ml-auto u-num">热度条每格 10 秒</span>
        </div>
        <div
          ref={trackRef}
          data-testid="marker-track"
          onPointerDown={onTrackPointerDown}
          className="relative h-9 cursor-crosshair select-none rounded-sm border border-border-subtle bg-surface-base shadow-[inset_0_1px_2px_hsl(0_0%_0%/0.35)]"
        >
          {/* 秒刻度：每 10% 一根细线，读得出行进位置 */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex">
            {Array.from({ length: 9 }, (_, i) => (
              <span key={i} className="h-full w-px bg-border-subtle/40" style={{ marginLeft: 'calc(10% - 1px)' }} />
            ))}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 top-0 z-[1] w-0.5 bg-text-primary shadow-[0_0_6px_hsl(0_0%_100%/0.4)]"
            style={{ left: `${playPct}%` }}
          />
          {visible.map((point) => renderMarker(point, total))}
          {visible.length === 0 ? (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-micro text-text-muted">
              {demoId ? '演示集暂无打点数据(不参与真实识别)' : '在空白处点击,添加第一个打点'}
            </span>
          ) : null}
        </div>
        {/* W2.3 密度热度条:高光(上)/钩子(下)两条 10s 桶热度,高度按桶内点数归一 */}
        <div className="flex flex-col gap-micro" data-testid="marker-heat">
          {([
            ['highlight', '高光', heat.highlight],
            ['hook', '钩子', heat.hook],
          ] as const).map(([key, label, row]) => (
            <div key={key} className="flex items-center gap-micro">
              <span className="w-8 shrink-0 text-right text-micro text-text-muted">{label}</span>
              <div className="flex h-4 flex-1 items-end gap-px" role="img" aria-label={`${label}密度热度(每格10秒)`}>
                {row.map((n, i) => (
                  <span
                    key={i}
                    aria-hidden="true"
                    title={`第 ${i + 1} 格(${i * 10}-{(i + 1) * 10}s):${n} 个${label}点`}
                    className={`min-h-[2px] flex-1 rounded-[1px] ${
                      key === 'highlight' ? 'bg-brand-primary/35' : 'bg-type-hook/35'
                    } ${n > 0 ? (key === 'highlight' ? '!bg-brand-primary' : '!bg-type-hook') : ''}`}
                    style={{ height: n > 0 ? `${Math.max(25, (n / heatMax) * 100)}%` : '12%' }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (!materialDir) {
    return (
      <EmptyState
        icon={<Star className="h-8 w-8 text-brand-primary" />}
        title="先导入素材，才能高光预览"
        description="高光预览播放的是已导入的分集素材；没有素材目录时这一步没有可看的内容。"
        action={
          <button
            type="button"
            data-testid="gate-back-import"
            className="ui-btn ui-btn--primary ui-btn--md u-press u-focus"
            onClick={() => useOneclickStore.getState().setStage(1)}
          >
            回①导入素材
          </button>
        }
      />
    );
  }

  const episodePointCount = points.filter((p) => p.episode === activeEpisode).length;

  return (
    <section
      className="flex flex-col gap-base u-glass rounded-xl p-base"
      data-testid="marker-timeline-root"
    >
      <div className="flex items-center justify-between gap-snug">
        <h2 className="text-h3 font-semibold text-text-primary">③ 高光预览</h2>
        <span className="inline-flex items-center gap-micro rounded-full border border-brand-primary/30 bg-brand-primary/10 px-snug py-micro text-micro font-medium text-brand-primary">
          {episodePointCount} 个打点
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-base">
      <div className="flex flex-wrap items-center justify-between gap-snug">
        <div className="flex items-center gap-micro">
          <button
            type="button"
            aria-label="上一集"
            disabled={activeEpisode <= 1}
            onClick={() => stepEpisode(-1)}
            className={NAV_BTN}
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          </button>
          <span className="min-w-[72px] text-center text-body-sm font-medium text-text-primary">
            {activeEpisode > 0 ? `第 ${activeEpisode} 集` : '未选集'}
          </span>
          <button
            type="button"
            aria-label="下一集"
            disabled={episodes.length === 0 || activeEpisode >= episodes.length}
            onClick={() => stepEpisode(1)}
            className={NAV_BTN}
          >
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center gap-snug">
          <button
            type="button"
            data-testid="marker-undo"
            disabled={pointUndo.length === 0 || Boolean(pointEditGuardMessage(useOneclickStore.getState()))}
            onClick={() => useOneclickStore.getState().undoPointEdit()}
            title={pointUndo.length > 0 ? '撤销最近一次打点改动(Ctrl+Z)' : '没有可撤销的打点操作'}
            className="rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-body-sm font-medium text-text-secondary u-t-hover hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            撤销
          </button>
          <div
            className="flex items-center overflow-hidden rounded-md border border-border-subtle"
            role="group"
            aria-label="打点类型"
          >
            <button
              type="button"
              aria-pressed={markType === 'highlight'}
              onClick={() => useOneclickStore.getState().setMarkType('highlight')}
              className={`inline-flex items-center gap-micro px-snug py-tight text-body-sm font-medium u-t-hover ${
                markType === 'highlight'
                  ? 'bg-brand-primary text-text-inverse'
                  : 'bg-surface-base text-text-secondary hover:text-text-primary'
              }`}
            >
              <Star aria-hidden="true" className="h-3.5 w-3.5" />
              添加高光
            </button>
            <button
              type="button"
              aria-pressed={markType === 'hook'}
              onClick={() => useOneclickStore.getState().setMarkType('hook')}
              className={`inline-flex items-center gap-micro px-snug py-tight text-body-sm font-medium u-t-hover ${
                markType === 'hook'
                  ? 'bg-type-hook text-text-inverse'
                  : 'bg-surface-base text-text-secondary hover:text-text-primary'
              }`}
            >
              <Diamond aria-hidden="true" className="h-3.5 w-3.5" />
              添加钩子
            </button>
          </div>
          <div className="flex items-center gap-micro" role="group" aria-label="预览色相偏移">
            <button
              type="button"
              aria-label="色相减 25 度"
              disabled={previewHue <= -25}
              onClick={() => setPreviewHue(previewHue - 25)}
              className={NAV_BTN}
            >
              -
            </button>
            <span className="min-w-[52px] text-center text-micro text-text-muted u-num">
              色相 {previewHue > 0 ? `+${previewHue}` : previewHue}°
            </span>
            <button
              type="button"
              aria-label="色相加 25 度"
              disabled={previewHue >= 25}
              onClick={() => setPreviewHue(previewHue + 25)}
              className={NAV_BTN}
            >
              +
            </button>
          </div>
          {demoId ? (
            <span className="rounded-sm bg-surface-base px-micro py-micro text-micro text-text-muted">
              演示模式 · 打点不落盘
            </span>
          ) : null}
        </div>
      </div>
      <div style={previewHue !== 0 ? { filter: `hue-rotate(${previewHue}deg)` } : undefined}>
        <VideoPreview
          orientation="landscape"
          template={null}
          title={projectName || 'oneclick'}
          src={srcUrl}
          sourceName={currentEpisode?.name}
          emptyHint={episodes.length === 0 ? '素材目录未找到可播放分集' : '选择分集后在此预览'}
          onTimeChange={onMediaTime}
          renderProgress={renderTrack}
        />
      </div>
      {showPointDetail ? <PointDetail /> : null}
      </div>
    </section>
  );
}
