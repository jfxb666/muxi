import {
  ANCHOR_LABEL,
  designCanvasHeight,
  DESIGN_WIDTH,
  type TemplateAnchor,
  type TemplateElement,
  type TemplateOrientation,
  type TemplateSource,
} from '../stores/start.store';

/** 导入分析的中间结果：抠底后的画布 + 自动识别出的元素包围盒 */
export interface RawBox {
  left: number;
  top: number;
  width: number;
  height: number;
  areaPct: number;
  anchor: TemplateAnchor;
  cropUrl: string;
  /** 该区域的代表色（用于把元素转成剧名文本时取色） */
  hex: string;
  aspect: number;
}

export interface AnalysisResult {
  ok: true;
  width: number;
  height: number;
  hasAlpha: boolean;
  solidBg: boolean;
  bgHex: string;
  orientation: TemplateOrientation;
  /** 抠底后的整层预览（PNG dataURL） */
  overlayUrl: string;
  /** 合成缩略图（深色底 + 叠加层） */
  thumbUrl: string;
  boxes: RawBox[];
}

export interface AnalysisFailure {
  ok: false;
  reason: string;
  detail: string;
  width: number;
  height: number;
}

export const MATTE_DEFAULT = 32;
export const MATTE_MAX = 120;

const ANCHOR_VALUES: TemplateAnchor[] = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

export const anchorLabelOf = (a: TemplateAnchor) => ANCHOR_LABEL[a];

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = src;
  });

export const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });

/** 视频取帧：首帧 / 中间帧。分辨率、时长可读；帧率浏览器读不到（需 ffprobe） */
export const extractVideoFrame = async (
  file: File,
  at: 'first' | 'middle',
): Promise<{ image: HTMLImageElement; width: number; height: number; durationSec: number; fps: number | null }> => {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = url;

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('视频元数据读取超时')), 8000);
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      resolve();
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('视频无法解码（MOV 可能使用了浏览器不支持的编码）'));
    };
  });

  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const target = at === 'first' ? Math.min(0.04, duration / 2) : duration / 2;
  video.currentTime = target;
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('视频取帧超时')), 8000);
    video.onseeked = () => {
      window.clearTimeout(timer);
      resolve();
    };
  });

  const width = video.videoWidth;
  const height = video.videoHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 不可用');
  ctx.drawImage(video, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/png');
  URL.revokeObjectURL(url);

  const image = await loadImage(dataUrl);
  return { image, width, height, durationSec: duration, fps: null };
};

/* ------------------------------------------------------------------ */
/* 投影分带：行投影 → 带 → 列投影，合并成元素包围盒                     */
/* ------------------------------------------------------------------ */

interface Band {
  top: number;
  bottom: number;
}

const groupRanges = (counts: Int32Array, gapTol: number): Array<[number, number]> => {
  const ranges: Array<[number, number]> = [];
  let start = -1;
  let gap = 0;
  for (let i = 0; i <= counts.length; i += 1) {
    const filled = i < counts.length && counts[i] > 0;
    if (filled) {
      if (start < 0) start = i;
      gap = 0;
    } else if (start >= 0) {
      gap += 1;
      if (gap > gapTol || i === counts.length) {
        ranges.push([start, i - gap]);
        start = -1;
        gap = 0;
      }
    }
  }
  return ranges;
};

const projectBands = (mask: Uint8Array, w: number, h: number): Band[] => {
  const rowCounts = new Int32Array(h);
  for (let y = 0; y < h; y += 1) {
    let c = 0;
    for (let x = 0; x < w; x += 1) if (mask[y * w + x]) c += 1;
    rowCounts[y] = c;
  }
  const gapTol = Math.max(1, Math.round(h * 0.008));
  return groupRanges(rowCounts, gapTol).map(([top, bottom]) => ({ top, bottom }));
};

interface PixelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const boxColumnsInBand = (mask: Uint8Array, w: number, band: Band): PixelBox[] => {
  const colCounts = new Int32Array(w);
  for (let y = band.top; y < band.bottom; y += 1) {
    for (let x = 0; x < w; x += 1) if (mask[y * w + x]) colCounts[x] += 1;
  }
  const gapTol = Math.max(2, Math.round(w * 0.028));
  return groupRanges(colCounts, gapTol).map(([left, right]) => ({
    left,
    right,
    top: band.top,
    bottom: band.bottom,
  }));
};

const mergeBoxes = (boxes: PixelBox[], w: number, h: number): PixelBox[] => {
  let list = boxes.slice();
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        // 只有真正互相压盖（多行文字的行间重叠 / 竖排字块）才合并；
        // 同一行但左右分离的元素（剧名在左、印章在右）必须保持独立
        if (overlapX > 0 && overlapY > 0) {
          list[i] = {
            left: Math.min(a.left, b.left),
            top: Math.min(a.top, b.top),
            right: Math.max(a.right, b.right),
            bottom: Math.max(a.bottom, b.bottom),
          };
          list.splice(j, 1);
          merged = true;
          break;
        }
      }
      if (merged) break;
    }
  }
  return list;
};

const classifyAnchor = (left: number, top: number, right: number, bottom: number): TemplateAnchor => {
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const h = cy < 33 ? 'top' : cy > 66 ? 'bottom' : 'middle';
  const v = cx < 36 ? 'left' : cx > 64 ? 'right' : 'center';
  const candidate = `${h}-${v}` as TemplateAnchor;
  return ANCHOR_VALUES.includes(candidate) ? candidate : 'center';
};

/** 按锚点把包围盒转成渲染坐标（与 template-overlay 的 elementBox 互逆） */
export const boxToAlignment = (
  anchor: TemplateAnchor,
  left: number,
  width: number,
  top: number,
  height: number,
): { x: number; y: number } => ({
  x: anchor.includes('center') || anchor === 'center' ? left + width / 2 : anchor.endsWith('right') ? left + width : left,
  y: anchor.startsWith('top') ? top : anchor.startsWith('middle') || anchor === 'center' ? top + height / 2 : top + height,
});

const averageColor = (data: Uint8ClampedArray, w: number, box: PixelBox, alphaMask: Uint8Array): string => {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = box.top; y < box.bottom; y += 1) {
    for (let x = box.left; x < box.right; x += 1) {
      const idx = y * w + x;
      if (!alphaMask[idx]) continue;
      r += data[idx * 4];
      g += data[idx * 4 + 1];
      b += data[idx * 4 + 2];
      n += 1;
    }
  }
  if (!n) return '#F5C26B';
  return `#${[r / n, g / n, b / n].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
};

/**
 * 分析图片：alpha 直读 / 黑底亮度抠底 → 元素包围盒 → 合成缩略图。
 * 浏览器端只做「纯色黑底 + 亮度阈值线性 alpha」；非纯色底直接拒绝。
 */
export const analyzeImage = (img: HTMLImageElement, threshold = MATTE_DEFAULT): AnalysisResult | AnalysisFailure => {
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  if (!srcW || !srcH) {
    return { ok: false, reason: 'decode', detail: '图片尺寸读取失败，请换一张图', width: 0, height: 0 };
  }

  const workW = Math.min(srcW, 900);
  const scale = workW / srcW;
  const workH = Math.round(srcH * scale);
  const canvas = document.createElement('canvas');
  canvas.width = workW;
  canvas.height = workH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ok: false, reason: 'canvas', detail: 'Canvas 2D 不可用', width: srcW, height: srcH };
  ctx.drawImage(img, 0, 0, workW, workH);
  const source = ctx.getImageData(0, 0, workW, workH);
  const data = source.data;

  // 1) 是否自带 alpha
  let transparent = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) transparent += 1;
  const hasAlpha = transparent / (workW * workH) > 0.004;

  // 2) 无 alpha 时判断底色是否纯色（取四边 2px 采样，方差小才算纯色）
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgN = 0;
  let maxDev = 0;
  const sampleBorder = (x: number, y: number) => {
    const idx = (y * workW + x) * 4;
    bgR += data[idx];
    bgG += data[idx + 1];
    bgB += data[idx + 2];
    bgN += 1;
  };
  for (let x = 0; x < workW; x += 1) {
    for (let d = 0; d < 2; d += 1) {
      sampleBorder(x, d);
      sampleBorder(x, workH - 1 - d);
    }
  }
  for (let y = 0; y < workH; y += 1) {
    for (let d = 0; d < 2; d += 1) {
      sampleBorder(d, y);
      sampleBorder(workW - 1 - d, y);
    }
  }
  const mean = [bgR / bgN, bgG / bgN, bgB / bgN];
  for (let x = 0; x < workW; x += 1) {
    for (let d = 0; d < 2; d += 1) {
      const i1 = (d * workW + x) * 4;
      const i2 = ((workH - 1 - d) * workW + x) * 4;
      maxDev = Math.max(
        maxDev,
        Math.abs(data[i1] - mean[0]),
        Math.abs(data[i1 + 1] - mean[1]),
        Math.abs(data[i2] - mean[0]),
        Math.abs(data[i2 + 1] - mean[1]),
      );
    }
  }
  const solidBg = maxDev < 26;
  const bgLuma = 0.299 * mean[0] + 0.587 * mean[1] + 0.114 * mean[2];
  const bgHex = `#${mean.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

  if (!hasAlpha && !solidBg) {
    return {
      ok: false,
      reason: 'non-solid',
      detail: '底色不是纯色，浏览器端无法自动抠底（本原型只支持纯黑底或自带透明通道）',
      width: srcW,
      height: srcH,
    };
  }
  if (!hasAlpha && bgLuma > 96) {
    return {
      ok: false,
      reason: 'bright-bg',
      detail: '底色是浅色/白色，不是黑底；请导出透明 PNG 后再导入',
      width: srcW,
      height: srcH,
    };
  }

  // 3) 生成叠加层画布（自带 alpha 直接用；黑底按亮度阈值线性映射 alpha）
  const out = ctx.createImageData(workW, workH);
  const mask = new Uint8Array(workW * workH);
  for (let i = 0; i < workW * workH; i += 1) {
    const p = i * 4;
    const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    let alpha = data[p + 3];
    if (!hasAlpha) {
      const t = clamp(threshold, 0, 254);
      alpha = luma <= t ? 0 : Math.round(255 * Math.min(1, (luma - t) / (255 - t)));
    }
    out.data[p] = data[p];
    out.data[p + 1] = data[p + 1];
    out.data[p + 2] = data[p + 2];
    out.data[p + 3] = alpha;
    mask[i] = alpha > 16 ? 1 : 0;
  }
  const overlayCanvas = document.createElement('canvas');
  overlayCanvas.width = workW;
  overlayCanvas.height = workH;
  const overlayCtx = overlayCanvas.getContext('2d');
  if (!overlayCtx) return { ok: false, reason: 'canvas', detail: 'Canvas 2D 不可用', width: srcW, height: srcH };
  overlayCtx.putImageData(out, 0, 0);

  // 4) 投影分带 → 包围盒
  const bands = projectBands(mask, workW, workH);
  let boxes: PixelBox[] = [];
  bands.forEach((band) => {
    boxes = boxes.concat(boxColumnsInBand(mask, workW, band));
  });
  boxes = mergeBoxes(boxes, workW, workH);

  const minArea = workW * workH * 0.0012;
  const rawBoxes = boxes
    .filter((b) => (b.right - b.left) >= 3 && (b.bottom - b.top) >= 3)
    .filter((b) => (b.right - b.left) * (b.bottom - b.top) >= minArea)
    .sort((a, b) => a.top - b.top || a.left - b.left)
    .slice(0, 14)
    .map((b) => {
      const leftPct = (b.left / workW) * 100;
      const topPct = (b.top / workH) * 100;
      const widthPct = ((b.right - b.left) / workW) * 100;
      const heightPct = ((b.bottom - b.top) / workH) * 100;
      const anchor = classifyAnchor(leftPct, topPct, leftPct + widthPct, topPct + heightPct);

      const crop = document.createElement('canvas');
      crop.width = Math.max(1, b.right - b.left);
      crop.height = Math.max(1, b.bottom - b.top);
      const cropCtx = crop.getContext('2d');
      if (cropCtx) {
        cropCtx.drawImage(overlayCanvas, b.left, b.top, crop.width, crop.height, 0, 0, crop.width, crop.height);
      }

      return {
        left: Math.round(leftPct * 10) / 10,
        top: Math.round(topPct * 10) / 10,
        width: Math.round(widthPct * 10) / 10,
        height: Math.round(heightPct * 10) / 10,
        areaPct: Math.round((widthPct * heightPct) * 10) / 10,
        anchor,
        cropUrl: crop.toDataURL('image/png'),
        hex: averageColor(data, workW, b, mask),
        aspect: widthPct / Math.max(heightPct, 0.1),
      };
    });

  // 5) 合成缩略图：深色渐变 + 整层叠加
  const thumbW = 480;
  const thumbH = Math.round((srcH / srcW) * thumbW);
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = thumbW;
  thumbCanvas.height = thumbH;
  const thumbCtx = thumbCanvas.getContext('2d');
  let thumbUrl = '';
  if (thumbCtx) {
    const grad = thumbCtx.createLinearGradient(0, 0, 0, thumbH);
    grad.addColorStop(0, '#2a2320');
    grad.addColorStop(0.55, '#1a1512');
    grad.addColorStop(1, '#0e0c0a');
    thumbCtx.fillStyle = grad;
    thumbCtx.fillRect(0, 0, thumbW, thumbH);
    thumbCtx.drawImage(overlayCanvas, 0, 0, thumbW, thumbH);
    thumbUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);
  }

  return {
    ok: true,
    width: srcW,
    height: srcH,
    hasAlpha,
    solidBg,
    bgHex,
    orientation: srcW >= srcH ? 'landscape' : 'portrait',
    overlayUrl: overlayCanvas.toDataURL('image/png'),
    thumbUrl,
    boxes: rawBoxes,
  };
};

/** 把识别出的包围盒转成模板元素：图片元素 or 剧名文本占位 */
export const boxToImageElement = (box: RawBox, index: number): TemplateElement => {
  const { x, y } = boxToAlignment(box.anchor, box.left, box.width, box.top, box.height);
  return {
    id: `e-${index + 1}`,
    kind: 'image',
    label: `元素 ${index + 1}`,
    content: '',
    bindTitle: false,
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    anchor: box.anchor,
    fontSize: 0,
    weight: 400,
    lineHeight: 1,
    fontFamily: 'Manrope',
    color: '#FFFFFF',
    opacity: 1,
    stroke: { enabled: false, color: '#000000', width: 0 },
    shadow: { enabled: false, color: '#000000', blur: 0 },
    background: { enabled: false, color: '#000000', opacity: 0, paddingX: 0, paddingY: 0 },
    imageUrl: box.cropUrl,
    imageWidth: Math.round(box.width * 10) / 10,
    imageHeight: Math.round(box.height * 10) / 10,
  };
};

/** 把包围盒转成「剧名变量」文本元素：位置沿用，字号由包围盒高度换算 */
export const boxToTitleElement = (box: RawBox, orientation: TemplateOrientation): TemplateElement => {
  const { x, y } = boxToAlignment(box.anchor, box.left, box.width, box.top, box.height);
  const designH = designCanvasHeight(orientation);
  const fontSize = Math.max(12, Math.round((box.height / 100) * designH * 0.82));
  return {
    id: 'e-title',
    kind: 'text',
    label: '剧名',
    content: '',
    bindTitle: true,
    bookBrackets: true,
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    anchor: box.anchor,
    fontSize,
    weight: 800,
    lineHeight: 1.1,
    fontFamily: 'chironHeiHK',
    color: box.hex || '#F5C26B',
    opacity: 1,
    stroke: { enabled: true, color: '#120C06', width: 3 },
    shadow: { enabled: true, color: '#000000', blur: 10 },
    background: { enabled: false, color: '#000000', opacity: 0, paddingX: 0, paddingY: 0 },
  };
};

export const toTemplateSource = (
  params: Partial<TemplateSource> & Pick<TemplateSource, 'kind' | 'fileName' | 'width' | 'height' | 'hasAlpha' | 'matted'>,
): TemplateSource => ({ ...params });
