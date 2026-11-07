import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ORIENTATION_LABEL,
  type TemplateOrientation,
  useStartStore,
} from '../stores/start.store';
import {
  analyzeImage,
  boxToImageElement,
  boxToTitleElement,
  extractVideoFrame,
  loadImage,
  MATTE_DEFAULT,
  MATTE_MAX,
  readFileAsDataUrl,
  type AnalysisFailure,
  type AnalysisResult,
  type RawBox,
} from '../utils/template-import';
import {
  ArrowLeft,
  Check,
  FileVideo,
  Image as ImageIcon,
  Info,
  Loader2,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';

interface RowState {
  key: string;
  box: RawBox;
  keep: boolean;
  label: string;
  type: 'image' | 'title';
}

interface MediaMeta {
  kind: 'image' | 'video';
  fileName: string;
  width: number;
  height: number;
  durationSec?: number;
  fps?: number | null;
  frameAt?: 'first' | 'middle';
}

const ACCEPT = 'image/png,image/jpeg,image/webp,video/mp4,video/quicktime';

export function TemplateImport() {
  const setOpen = useStartStore((s) => s.setTemplateImportOpen);
  const addImportedTemplate = useStartStore((s) => s.addImportedTemplate);
  const showToast = useStartStore((s) => s.showToast);
  const canvasOrientation = useStartStore((s) => s.canvasOrientation);

  const [media, setMedia] = useState<MediaMeta | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [failure, setFailure] = useState<AnalysisFailure | null>(null);
  const [busy, setBusy] = useState('');
  const [threshold, setThreshold] = useState(MATTE_DEFAULT);
  const [rows, setRows] = useState<RowState[]>([]);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'locked' | 'editable'>('locked');
  const [frameAt, setFrameAt] = useState<'first' | 'middle'>('first');
  const [dragOver, setDragOver] = useState(false);
  const timerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const runAnalysis = (img: HTMLImageElement, nextThreshold: number) => {
    const result = analyzeImage(img, nextThreshold);
    if (result.ok) {
      setFailure(null);
      const prev = rows;
      setAnalysis(result);
      setRows((old) =>
        result.boxes.map((box, i) => {
          const kept = old.find((r) => Math.abs(r.box.left - box.left) < 0.8 && Math.abs(r.box.top - box.top) < 0.8);
          return {
            key: `${box.left}-${box.top}-${i}`,
            box,
            keep: kept ? kept.keep : true,
            label: kept ? kept.label : `元素 ${i + 1}`,
            type: kept ? kept.type : 'image',
          };
        }),
      );
      if (!prev.length) {
        // 首个元素自动判定为剧名文本：模板唯一变量是剧名，其余元素固定
        setRows((old) =>
          old.map((r, i) => ({
            ...r,
            label: i === 0 ? '剧名' : r.label,
            type: i === 0 && result.boxes.length <= 4 ? 'title' : 'image',
          })),
        );
      }
    } else {
      setAnalysis(null);
      setRows([]);
      setFailure(result);
    }
  };

  const loadDemo = async () => {
    setBusy('生成示例素材…');
    try {
      // 现场画一张纯黑底 + 金色剧名 + 红章 + 右下免责的 PNG，走完整抠底与识别链路
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D 不可用');
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, 1920, 1080);
      ctx.fillStyle = '#F5C26B';
      ctx.font = 'bold 92px serif';
      ctx.fillText('《夜色沉溺》', 110, 170);
      ctx.strokeStyle = '#C0392B';
      ctx.lineWidth = 9;
      ctx.strokeRect(1620, 80, 200, 200);
      ctx.fillStyle = '#C0392B';
      ctx.font = 'bold 54px serif';
      ctx.textAlign = 'center';
      ctx.fillText('热播', 1720, 165);
      ctx.fillText('漫剧', 1720, 235);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '28px sans-serif';
      ctx.fillText('AI生成纯属虚构，无不良引导', 1870, 1035);

      const dataUrl = canvas.toDataURL('image/png');
      const img = await loadImage(dataUrl);
      setSelectedFile(null);
      setMedia({ kind: 'image', fileName: '示例素材-黑底版式.png', width: 1920, height: 1080 });
      setImage(img);
      setName('示例 · 黑底版式');
      runAnalysis(img, MATTE_DEFAULT);
    } catch (err) {
      setFailure({
        ok: false,
        reason: 'decode',
        detail: err instanceof Error ? err.message : '示例素材生成失败',
        width: 0,
        height: 0,
      });
    } finally {
      setBusy('');
    }
  };

  const handleFiles = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    setSelectedFile(file);
    setBusy('读取素材…');
    setAnalysis(null);
    setFailure(null);
    setRows([]);
    setThreshold(MATTE_DEFAULT);

    try {
      if (file.type.startsWith('video')) {
        const frame = await extractVideoFrame(file, frameAt);
        setMedia({
          kind: 'video',
          fileName: file.name,
          width: frame.width,
          height: frame.height,
          durationSec: frame.durationSec,
          fps: frame.fps,
          frameAt,
        });
        setImage(frame.image);
        runAnalysis(frame.image, MATTE_DEFAULT);
      } else {
        const dataUrl = await readFileAsDataUrl(file);
        const img = await loadImage(dataUrl);
        setMedia({ kind: 'image', fileName: file.name, width: img.naturalWidth, height: img.naturalHeight });
        setImage(img);
        runAnalysis(img, MATTE_DEFAULT);
      }
      setName((prev) => prev || file.name.replace(/\.[^.]+$/, ''));
    } catch (err) {
      setFailure({
        ok: false,
        reason: 'decode',
        detail: err instanceof Error ? err.message : '素材读取失败',
        width: 0,
        height: 0,
      });
      setMedia(null);
    } finally {
      setBusy('');
    }
  };

  const reAnalyzeVideo = async (target: 'first' | 'middle') => {
    if (!media || media.kind !== 'video' || !selectedFile) return;
    setFrameAt(target);
    setBusy('重新取帧…');
    try {
      const frame = await extractVideoFrame(selectedFile, target);
      setMedia({ ...media, frameAt: target, width: frame.width, height: frame.height });
      setImage(frame.image);
      runAnalysis(frame.image, threshold);
    } finally {
      setBusy('');
    }
  };

  const onThresholdChange = (value: number) => {
    setThreshold(value);
    if (!image || !analysis || analysis.hasAlpha) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => runAnalysis(image, value), 120);
  };

  const orientation: TemplateOrientation | null = analysis?.orientation ?? null;
  const orientationMismatch = orientation != null && orientation !== canvasOrientation;

  const kept = rows.filter((r) => r.keep);
  const titleCount = kept.filter((r) => r.type === 'title').length;

  const previewAspect = analysis ? analysis.width / analysis.height : 16 / 9;

  const templateElements = useMemo(() => {
    if (!analysis || !orientation) return [];
    return kept.map((row, i) => {
      if (row.type === 'title') {
        return { ...boxToTitleElement(row.box, orientation), id: `e-title-${i}`, label: '剧名' };
      }
      return { ...boxToImageElement(row.box, i), label: row.label || `元素 ${i + 1}` };
    });
  }, [analysis, orientation, kept]);

  const canCreate = !!analysis && !!media && kept.length > 0 && name.trim().length > 0 && titleCount <= 1 && !orientationMismatch;

  const handleCreate = () => {
    if (!analysis || !media || !orientation) return;
    addImportedTemplate({
      name: name.trim(),
      orientation,
      version: 'v1',
      mode,
      elements: templateElements,
      thumbUrl: analysis.thumbUrl,
      thumbClass: 'from-[hsl(30_45%_28%)] via-[hsl(24_18%_18%)] to-[hsl(20_10%_14%)]',
      source: {
        kind: media.kind,
        fileName: media.fileName,
        width: media.width,
        height: media.height,
        hasAlpha: analysis.hasAlpha,
        matted: !analysis.hasAlpha,
        matteThreshold: analysis.hasAlpha ? undefined : threshold,
        durationSec: media.durationSec,
        fps: media.fps ?? null,
        frameAt: media.frameAt,
      },
    });
    showToast(`已生成只读模板「${name.trim()}」· ${templateElements.length} 个元素 · ${ORIENTATION_LABEL[orientation]}，坐标不可再编辑`);
    setOpen(false);
  };

  const setType = (key: string, type: 'image' | 'title') => {
    setRows((old) =>
      old.map((r) => {
        if (type === 'title') {
          return r.key === key ? { ...r, keep: true, type: 'title', label: '剧名' } : { ...r, type: 'image' };
        }
        return r.key === key ? { ...r, type } : r;
      }),
    );
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-base">
      <div className="u-overlay-in absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />

      <div className="u-scale-in relative w-[980px] max-w-[96vw] max-h-[92vh] bg-surface-raised border border-border-subtle rounded-xl shadow-xl flex flex-col overflow-hidden">
        <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
          <div className="flex flex-col gap-micro min-w-0">
            <span className="text-caption text-text-muted">模板导入 · 只读资产</span>
            <span className="text-body font-semibold text-text-primary">导入图片 / 视频，自动出元素包围盒</span>
            <span className="text-micro text-text-muted leading-relaxed">
              模板只定义画面信息层：位置、宽高、锚点、样式固定，唯一变量是剧名。条数 / 时长档 / 画面比例 / 片尾分配 / 命名规则都在新建项目时给，不在模板里。
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="w-7 h-7 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated shrink-0"
            title="关闭模板导入"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 min-h-0 flex">
          {/* 左：素材 + 抠底预览 */}
          <div className="flex-1 min-w-0 p-base flex flex-col gap-snug overflow-y-auto">
            {!media && (
              <>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  void handleFiles(e.dataTransfer.files);
                }}
                className={`flex-1 min-h-[300px] rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-snug cursor-pointer transition-colors ${
                  dragOver ? 'border-brand-primary bg-brand-primary/5' : 'border-border-strong bg-surface-base/50 hover:border-brand-primary/60'
                }`}
              >
                <div className="w-12 h-12 rounded-lg bg-surface-elevated text-brand-primary border border-border-subtle flex items-center justify-center">
                  <UploadCloud className="w-5 h-5" />
                </div>
                <span className="text-body font-semibold text-text-primary">拖入素材，或点击选择文件</span>
                <span className="text-caption text-text-muted">图片 PNG / JPG / WebP · 视频 MP4 / MOV</span>
                <span className="text-micro text-text-muted max-w-[380px] text-center leading-relaxed">
                  带 alpha 的 PNG 直接用；纯黑底走浏览器端亮度阈值抠底；非纯色底会直接拒绝，不会硬抠。
                </span>
                <input
                  ref={inputRef}
                  type="file"
                  accept={ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    void handleFiles(e.target.files);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => void loadDemo()}
                className="self-center text-micro text-brand-primary hover:underline"
              >
                没有素材？载入一张黑底示例，走完整抠底与识别链路
              </button>
              </>
            )}

            {media && (
              <>
                <div className="flex items-center justify-between gap-snug">
                  <div className="flex items-center gap-micro min-w-0">
                    {media.kind === 'video' ? (
                      <FileVideo className="w-4 h-4 text-brand-primary shrink-0" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-brand-primary shrink-0" />
                    )}
                    <span className="text-caption text-text-primary font-medium truncate">{media.fileName}</span>
                    <span className="text-micro font-mono text-text-muted shrink-0">
                      {media.width}×{media.height} · {media.kind === 'video' ? '视频' : '图片'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMedia(null);
                      setImage(null);
                      setSelectedFile(null);
                      setAnalysis(null);
                      setFailure(null);
                      setRows([]);
                      setName('');
                    }}
                    className="text-caption text-text-muted hover:text-text-primary flex items-center gap-micro transition-colors"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    重新选择
                  </button>
                </div>

                {media.kind === 'video' && (
                  <div className="flex items-center gap-snug flex-wrap text-micro text-text-muted">
                    <span className="font-mono">时长 {media.durationSec ? media.durationSec.toFixed(2) : '—'} s</span>
                    <span className="text-border-strong">·</span>
                    <span className="font-mono">帧率 浏览器不可读（需 ffprobe）</span>
                    <span className="text-border-strong">·</span>
                    <div className="flex items-center gap-micro">
                      {(['first', 'middle'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => void reAnalyzeVideo(f)}
                          className={`u-press px-snug py-micro rounded border text-micro transition-colors ${
                            frameAt === f
                              ? 'border-brand-primary text-brand-primary bg-brand-primary/10'
                              : 'border-border-subtle text-text-muted hover:text-text-primary'
                          }`}
                        >
                          {f === 'first' ? '首帧' : '中间帧'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {busy && (
                  <div className="flex items-center gap-micro text-caption text-brand-primary font-mono">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {busy}
                  </div>
                )}

                {failure && (
                  <div className="u-rise-in rounded-lg border border-status-error/40 bg-status-error/10 px-snug py-snug flex flex-col gap-micro">
                    <span className="text-caption font-semibold text-status-error flex items-center gap-micro">
                      <Info className="w-3.5 h-3.5" />
                      无法自动抠底，请提供透明 PNG
                    </span>
                    <span className="text-micro text-status-error/85 leading-relaxed">{failure.detail}</span>
                    <span className="text-micro text-text-muted leading-relaxed">
                      浏览器端只能处理「纯黑底 + 亮度阈值」或「自带 alpha」；复杂底色需要在本地 ffmpeg/Photoshop 里先抠成透明 PNG。
                    </span>
                  </div>
                )}

                {analysis && (
                  <>
                    <div
                      className="relative w-full rounded-lg border border-border-subtle overflow-hidden bg-[repeating-conic-gradient(#1b1714_0_25%,#241f1a_0_50%)] bg-[length:16px_16px]"
                      style={{ aspectRatio: `${previewAspect}` }}
                    >
                      <img src={analysis.overlayUrl} alt="抠底预览" className="absolute inset-0 w-full h-full object-contain" />
                      {rows
                        .filter((r) => r.keep)
                        .map((r, i) => (
                          <div
                            key={r.key}
                            className="absolute border border-brand-primary/70 rounded-sm pointer-events-none"
                            style={{
                              left: `${r.box.left}%`,
                              top: `${r.box.top}%`,
                              width: `${r.box.width}%`,
                              height: `${r.box.height}%`,
                            }}
                          >
                            <span className="absolute -top-[14px] left-0 px-micro bg-brand-primary text-text-inverse text-micro rounded-sm whitespace-nowrap">
                              {r.type === 'title' ? '剧名' : r.label || `元素 ${i + 1}`}
                            </span>
                          </div>
                        ))}
                    </div>

                    <div className="flex items-center justify-between gap-snug flex-wrap text-micro text-text-muted">
                      <span className="font-mono">
                        {analysis.hasAlpha ? '素材自带 alpha，直接使用' : `抠底阈值 ${threshold} · 黑底 ${analysis.bgHex}`}
                      </span>
                      <span className="font-mono">
                        {analysis.boxes.length} 个连通区域 · 画幅 {ORIENTATION_LABEL[analysis.orientation]}
                      </span>
                    </div>

                    {!analysis.hasAlpha && (
                      <div className="flex items-center gap-snug">
                        <span className="text-micro text-text-muted shrink-0 w-[72px]">亮度阈值</span>
                        <input
                          type="range"
                          min={0}
                          max={MATTE_MAX}
                          step={2}
                          value={threshold}
                          onChange={(e) => onThresholdChange(Number(e.target.value))}
                          className="flex-1"
                        />
                        <span className="w-8 text-right font-mono text-micro text-text-secondary u-num">{threshold}</span>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>

          {/* 右：元素清单 + 模板信息 */}
          <div className="w-[340px] shrink-0 border-l border-border-subtle flex flex-col min-h-0">
            <div className="p-snug border-b border-border-subtle flex flex-col gap-micro shrink-0">
              <span className="text-caption font-semibold text-text-primary">
                元素清单（{kept.length}/{rows.length}）
              </span>
              <span className="text-micro text-text-muted leading-relaxed">
                自动识别，可勾选与命名；坐标不可手工微调。模板是只读资产，套用时只能换剧名。
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-snug flex flex-col gap-micro">
              {rows.length === 0 && (
                <span className="text-micro text-text-muted">选择素材后，这里会列出识别出的元素。</span>
              )}
              {rows.map((row, i) => (
                <div
                  key={row.key}
                  className={`u-stagger-in rounded-md border px-snug py-micro flex flex-col gap-micro transition-colors ${
                    row.keep ? 'border-border-subtle bg-surface-base' : 'border-border-subtle/60 bg-surface-base/40 opacity-60'
                  }`}
                  style={{ animationDelay: `${i * 18}ms` }}
                >
                  <div className="flex items-center gap-snug">
                    <input
                      type="checkbox"
                      checked={row.keep}
                      onChange={(e) =>
                        setRows((old) => old.map((r) => (r.key === row.key ? { ...r, keep: e.target.checked } : r)))
                      }
                    />
                    <img src={row.box.cropUrl} alt="元素" className="w-8 h-8 object-contain rounded bg-surface-elevated border border-border-subtle" />
                    <input
                      value={row.label}
                      onChange={(e) => setRows((old) => old.map((r) => (r.key === row.key ? { ...r, label: e.target.value } : r)))}
                      className="flex-1 min-w-0 bg-surface-elevated border border-border-subtle rounded px-micro py-micro text-micro text-text-primary focus:outline-none focus:border-brand-primary"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-micro pl-[26px]">
                    <div className="flex items-center gap-micro">
                      {(['image', 'title'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setType(row.key, t)}
                          className={`u-press px-micro py-micro rounded border text-micro transition-colors ${
                            row.type === t
                              ? 'border-brand-primary text-brand-primary bg-brand-primary/10'
                              : 'border-border-subtle text-text-muted hover:text-text-primary'
                          }`}
                        >
                          {t === 'image' ? '固定图层' : '剧名变量'}
                        </button>
                      ))}
                    </div>
                    <span className="font-mono text-micro text-text-muted u-num">
                      {row.box.anchor} · {row.box.width}×{row.box.height}%
                    </span>
                  </div>
                </div>
              ))}
              {titleCount > 1 && (
                <span className="text-micro text-status-error">只能有一个元素绑定剧名变量。</span>
              )}
            </div>

            <div className="p-snug border-t border-border-subtle flex flex-col gap-snug shrink-0">
              <div className="flex flex-col gap-micro">
                <span className="text-micro text-text-muted">模板名称</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：都市逆袭 · 横屏版"
                  className="w-full bg-surface-base border border-border-subtle rounded px-snug py-micro text-micro text-text-primary focus:outline-none focus:border-brand-primary"
                />
              </div>

              <div className="flex items-center justify-between gap-snug text-micro">
                <span className="text-text-muted">画幅（按素材判定，只读）</span>
                <span className="font-mono text-text-secondary">
                  {orientation ? ORIENTATION_LABEL[orientation] : '—'}
                </span>
              </div>
              {orientationMismatch && (
                <span className="text-micro text-status-warning leading-relaxed">
                  该素材是{ORIENTATION_LABEL[orientation!]}，当前新建项目画幅是{ORIENTATION_LABEL[canvasOrientation]}。
                  横竖是两套独立模板，不会互相适配；导入后画幅会自动切到素材画幅。
                </span>
              )}

              <div className="flex flex-col gap-micro">
                <span className="text-micro text-text-muted">套用模式</span>
                <div className="grid grid-cols-2 gap-micro">
                  {(['locked', 'editable'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={`u-press px-snug py-micro rounded-md border text-micro transition-colors ${
                        mode === m
                          ? 'border-brand-primary bg-brand-primary/10 text-brand-primary'
                          : 'border-border-subtle text-text-muted hover:text-text-primary'
                      }`}
                    >
                      {m === 'locked' ? '锁定版' : '可编辑版'}
                    </button>
                  ))}
                </div>
                <span className="text-micro text-text-muted leading-relaxed">
                  {mode === 'locked' ? '只能换剧名，其余焊死；片尾段不叠加。' : '进剪映是文本层，能改字换字体；位置与样式仍锁定。'}
                </span>
              </div>

              <button
                type="button"
                disabled={!canCreate}
                onClick={handleCreate}
                className={`w-full py-tight rounded-md text-caption font-semibold flex items-center justify-center gap-micro transition-all ${
                  canCreate
                    ? 'bg-brand-primary text-text-inverse hover:brightness-110 active:scale-[0.98]'
                    : 'bg-surface-elevated text-text-muted border border-border-subtle cursor-not-allowed opacity-60'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                生成只读模板
              </button>
              <span className="text-micro text-text-muted leading-relaxed flex items-start gap-micro">
                <Info className="w-3 h-3 mt-micro shrink-0" />
                浏览器端能力边界：图片抠底与包围盒可跑通；视频 alpha 通道、真实帧率、复杂底色抠图需要本地 ffmpeg/ffprobe 或后端。
              </span>
            </div>
          </div>
        </div>

        {analysis && (
          <footer className="px-base py-micro border-t border-border-subtle flex items-center gap-snug text-micro text-text-muted shrink-0">
            <Check className="w-3 h-3 text-status-success" />
            将生成 {kept.length} 个元素 · {ORIENTATION_LABEL[analysis.orientation]} · {mode === 'locked' ? '锁定版' : '可编辑版'}
          </footer>
        )}
      </div>
    </div>
  );
}
