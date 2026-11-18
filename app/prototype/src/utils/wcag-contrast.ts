/**
 * W6.4 无障碍复检:WCAG 2.x 相对亮度 / 对比度计算(纯函数,零依赖)。
 * 输入输出均为 0-1 线性 RGB 之外的 sRGB 通道(0-1);对比度比值 ≥4.5 为 AA 正文线。
 * 供 contrast-audit 测试与未来运行时检查复用;与 WCAG 2.1 §1.4.3 公式一致。
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** #RRGGBB 字符串 → sRGB 通道(0-1);非法输入返回 null */
export function parseHex(value: string): Rgb | null {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value.trim());
  if (!match) return null;
  return {
    r: Number.parseInt(match[1], 16) / 255,
    g: Number.parseInt(match[2], 16) / 255,
    b: Number.parseInt(match[3], 16) / 255,
  };
}

/** hsl(H S% L%) 字符串 → sRGB 通道(0-1);非法输入返回 null */
export function parseHsl(value: string): Rgb | null {
  const match = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/.exec(value.trim());
  if (!match) return null;
  const h = ((Number(match[1]) % 360) + 360) % 360;
  const s = Number(match[2]) / 100;
  const l = Number(match[3]) / 100;
  if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(l)) return null;
  if (s < 0 || s > 1 || l < 0 || l > 1) return null;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp >= 0 && hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return { r: r + m, g: g + m, b: b + m };
}

/** sRGB 通道(0-1) → WCAG 相对亮度 */
export function relativeLuminance({ r, g, b }: Rgb): number {
  const lin = (channel: number): number => {
    const v = Math.min(1, Math.max(0, channel));
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 对比度比值(≥1;亮暗自动排序) */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** 前景色以 alpha 透明度混入背景色(模拟 CSS color-mix/rgba 叠加) */
export function blendOver(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  const a = Math.min(1, Math.max(0, alpha));
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
  };
}
