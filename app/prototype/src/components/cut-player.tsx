import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TimelineCut } from '../stores/app.store';
import type { OffsetsFile } from '../desktop/bridge';
import { desktop } from '../desktop/bridge';
import type { TemplateOrientation, TemplatePreset } from '../stores/start.store';
import { fmtTime, VideoPreview, type VideoPreviewState } from './video-preview';

interface CutPlayerProps {
  cuts: TimelineCut[];
  /** offsets.json 文件表:集号 → 文件名与顺序(真实片源路径换算) */
  offsetsFiles: OffsetsFile[];
  orientation: TemplateOrientation;
  template: TemplatePreset | null;
  title: string;
  /** 当前聚焦的条目 id(左侧点选) */
  activeRowId: string | null;
  /** 每次外部点选 +1,用来触发 seek(同一个 id 重复点击也要跳) */
  seekToken: number;
}

interface PlaybackSession {
  cutNo: number;
  /** 当前播放的集号 */
  fileNo: number;
  /** 正在切文件(防 timeupdate 重复触发) */
  busy: boolean;
  /** 已到终点并复位,等待下一次点选 */
  ended: boolean;
}

/** 拼素材目录下的文件绝对路径(media:// 白名单以配置目录为根) */
const joinPath = (root: string, name: string): string =>
  `${root.replace(/[\\/]+$/, '')}/${name.replace(/^[\\/]+/, '')}`;

export function CutPlayer({
  cuts,
  offsetsFiles,
  orientation,
  template,
  title,
  activeRowId,
  seekToken,
}: CutPlayerProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [hoverAt, setHoverAt] = useState<{ x: number; ratio: number } | null>(null);

  // —— 素材目录(桌面桥 config)——
  const [materialRoot, setMaterialRoot] = useState<string | null>(null);
  const [configReady, setConfigReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        if (!desktop?.getConfig) return;
        const config = await desktop.getConfig();
        if (alive) setMaterialRoot(config.paths?.materialRoot || null);
      } catch {
        if (alive) setMaterialRoot(null);
      } finally {
        if (alive) setConfigReady(true);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, []);

  // —— 播放会话:受控片源 + 定位请求 ——
  const [vpSrc, setVpSrc] = useState<string | null>(null);
  const [srcError, setSrcError] = useState<string | null>(null);
  const [playFileNo, setPlayFileNo] = useState<number | null>(null);
  const [autoPlay, setAutoPlay] = useState(true);
  const [seekReq, setSeekReq] = useState<{ sec: number; token: number } | null>(null);
  const genRef = useRef(0);
  const tokenRef = useRef(0);
  const sessionRef = useRef<PlaybackSession | null>(null);
  const urlCacheRef = useRef(new Map<string, string | null>());

  const activeCut = useMemo(
    () => cuts.find((c) => c.id === activeRowId) ?? null,
    [cuts, activeRowId],
  );
  const activeCutRef = useRef(activeCut);
  activeCutRef.current = activeCut;

  const fileNameFor = useCallback(
    (no: number): string | null => {
      const byN = offsetsFiles.find((f) => f.n === no);
      if (byN?.name) return byN.name;
      return offsetsFiles[no - 1]?.name ?? null;
    },
    [offsetsFiles],
  );

  /** 集号 → media:// URL(带缓存);拒绝/失败给 reason,由调用方显示「未接」 */
  const resolveUrl = useCallback(
    async (fileNo: number): Promise<{ url: string | null; reason: string | null }> => {
      if (!materialRoot) return { url: null, reason: '未选择素材目录' };
      const name = fileNameFor(fileNo);
      if (!name) return { url: null, reason: `offsets 缺少第 ${fileNo} 集文件名` };
      const cacheKey = `${materialRoot}|${name}`;
      const cached = urlCacheRef.current.get(cacheKey);
      if (cached !== undefined) return { url: cached, reason: cached ? null : '片源被白名单拒绝' };
      if (!desktop?.mediaUrl) return { url: null, reason: '桌面桥不可用(浏览器直开)' };
      try {
        const res = await desktop.mediaUrl(joinPath(materialRoot, name));
        const url = res.ok && res.url ? res.url : null;
        urlCacheRef.current.set(cacheKey, url);
        return url ? { url, reason: null } : { url: null, reason: res.reason || '片源被白名单拒绝' };
      } catch {
        urlCacheRef.current.set(cacheKey, null);
        return { url: null, reason: 'media:// 请求失败' };
      }
    },
    [materialRoot, fileNameFor],
  );

  /** 载入 cut 的第 fileNo 个文件并定位到 atSec;play=false 用于「播完复位」 */
  const startPlayback = useCallback(
    async (cut: TimelineCut, fileNo: number, atSec: number, play: boolean) => {
      const gen = ++genRef.current;
      const resolved = await resolveUrl(fileNo);
      if (gen !== genRef.current) return; // 已被更新的点选覆盖,丢弃过期结果
      if (!resolved.url) {
        sessionRef.current = null;
        setPlayFileNo(fileNo);
        setVpSrc(null);
        setSrcError(`未接:${resolved.reason}`);
        return;
      }
      sessionRef.current = { cutNo: cut.no, fileNo, busy: false, ended: false };
      setPlayFileNo(fileNo);
      setSrcError(null);
      setVpSrc(resolved.url);
      setAutoPlay(play);
      tokenRef.current += 1;
      setSeekReq({ sec: atSec, token: tokenRef.current });
    },
    [resolveUrl],
  );

  /** 点选条目 / 复位 / 素材目录就绪 → 从切点起点(或复位点)载入 */
  useEffect(() => {
    if (!activeCut || !materialRoot || !configReady) return;
    void startPlayback(activeCut, activeCut.startFile, activeCut.startAt, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCut?.id, seekToken, materialRoot, configReady]);

  /** 播完终点:停止并复位到切点起点(不自动播放) */
  const stopAndReset = useCallback(
    (cut: TimelineCut) => {
      void startPlayback(cut, cut.startFile, cut.startAt, false);
    },
    [startPlayback],
  );

  /** 播放推进:终点停止复位;未到终点跨文件时按集序换下一文件继续(不跳段) */
  const handleTime = useCallback(
    (cur: number, dur: number, playing: boolean) => {
      setCurrent(cur);
      setDuration(dur);
      const session = sessionRef.current;
      const cut = activeCutRef.current;
      if (!session || !cut || session.busy || session.ended || dur <= 0 || !playing) return;
      if (session.fileNo >= cut.endFile) {
        const stopAt = cut.endAt > 0 ? Math.min(cut.endAt, dur) : dur;
        if (cur >= stopAt - 0.05) {
          session.ended = true;
          stopAndReset(cut);
        }
      } else if (cur >= dur - 0.15) {
        session.busy = true;
        session.fileNo += 1;
        void startPlayback(cut, session.fileNo, 0, true);
      }
    },
    [startPlayback, stopAndReset],
  );

  /** 自然播完(ended 事件):未到切点终点则换下一文件,否则复位 */
  const handleEnded = useCallback(() => {
    const session = sessionRef.current;
    const cut = activeCutRef.current;
    if (!session || !cut || session.ended || session.busy) return;
    if (session.fileNo < cut.endFile) {
      session.busy = true;
      session.fileNo += 1;
      void startPlayback(cut, session.fileNo, 0, true);
    } else {
      session.ended = true;
      stopAndReset(cut);
    }
  }, [startPlayback, stopAndReset]);

  /** 片源空态文案:素材目录缺失 / 片源拒绝 / 未选切点 */
  const emptyHint = !configReady
    ? '正在读取桌面配置…'
    : !materialRoot
      ? '未接:未选择素材目录'
      : srcError
        ? srcError
        : !activeCut
          ? '未接:点选左侧切点条目后播放真实片源'
          : '正在解析片源…';

  const renderTrack = ({ current: cur, duration: total, seekTo }: VideoPreviewState & { seekTo: (sec: number) => void }) => {
    const ratioAt = (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    // 当前切点在本集内的真实范围(起点集从 startAt 起,终点集到 endAt 止)
    const region =
      activeCut && playFileNo != null && total > 0
        ? {
            from: activeCut.startFile === playFileNo ? Math.min(activeCut.startAt, total) : 0,
            to: activeCut.endFile === playFileNo
              ? Math.min(activeCut.endAt > 0 ? activeCut.endAt : total, total)
              : total,
          }
        : null;

    return (
      <div
        ref={trackRef}
        onPointerDown={(event) => {
          if (total <= 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          seekTo(ratioAt(event.clientX) * total);
        }}
        onPointerMove={(event) => {
          const ratio = ratioAt(event.clientX);
          const rect = trackRef.current?.getBoundingClientRect();
          setHoverAt(rect ? { x: event.clientX - rect.left, ratio } : null);
          if (dragging) seekTo(ratio * total);
        }}
        onPointerLeave={() => {
          setHoverAt(null);
          setDragging(false);
        }}
        onPointerUp={() => setDragging(false)}
        className="relative h-8 rounded-sm bg-surface-base border border-border-subtle cursor-pointer select-none"
        title="拖动或点击定位:高亮区为当前切点在本集内的范围"
      >
        {region && region.to > region.from && (
          <div
            className="absolute top-0 bottom-0 bg-brand-primary/35 border-x border-brand-primary/50"
            style={{ left: `${(region.from / total) * 100}%`, width: `${((region.to - region.from) / total) * 100}%` }}
            title={`第 ${activeCut?.no} 条 · F${activeCut?.startFile} @ ${fmtTime(activeCut?.startAt ?? 0)} 起`}
          />
        )}

        {total > 0 && (
          <div
            className="absolute top-0 bottom-0 w-[2px] bg-text-primary shadow-[0_0_6px_rgba(255,255,255,0.35)] pointer-events-none"
            style={{ left: `${(Math.min(1, cur / total)) * 100}%` }}
          />
        )}

        {hoverAt && total > 0 && (
          <div
            className="absolute -top-micro -translate-y-full px-micro py-micro rounded-sm bg-black/85 border border-white/20 text-micro font-mono text-white whitespace-nowrap pointer-events-none z-10"
            style={{ left: `min(calc(${hoverAt.x}px), calc(100% - 110px))` }}
          >
            {fileNameFor(playFileNo ?? 0) ?? '未接文件'} · {fmtTime(hoverAt.ratio * total)}
          </div>
        )}
      </div>
    );
  };

  return (
    <VideoPreview
      orientation={orientation}
      template={template}
      title={title}
      src={vpSrc}
      sourceName={playFileNo != null ? fileNameFor(playFileNo) ?? `第 ${playFileNo} 集` : ''}
      seekRequest={seekReq}
      autoPlayOnSeek={autoPlay}
      onTimeChange={handleTime}
      onEnded={handleEnded}
      renderProgress={renderTrack}
      emptyHint={emptyHint}
      note="空格 播放/暂停 · ←/→ 逐帧(30fps 折算) · J/L ±1 秒 · K 暂停 · 点左侧条目跳到该条起点 · 播素材目录真实片源,跨集切点按集序连续播放"
    />
  );
}
