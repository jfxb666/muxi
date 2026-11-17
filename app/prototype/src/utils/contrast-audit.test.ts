/**
 * W6.4 无障碍与对比度复检(测试先行):theme.json 双主题语义 token 全量过 WCAG AA。
 * 口径(计划 W6.4):正文 token(text-*)对三级表面(base/raised/elevated)≥4.5:1;
 * 品牌色/状态色/钩子色作为正文使用(文本类)同线;徽章 = 彩字 + 同色 10% 底也 ≥4.5:1;
 * text-inverse 落在实心 brand/成功/钩子色上 ≥4.5:1(按钮/分段控件/开关滑块)。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { blendOver, contrastRatio, parseHsl } from './wcag-contrast';

const here = path.dirname(fileURLToPath(import.meta.url));
const themePath = path.resolve(here, '../data/theme.json');
const theme = JSON.parse(fs.readFileSync(themePath, 'utf-8')) as {
  meta: { themes: string[] };
  [theme: string]: { colors: Record<string, string> } | unknown;
};

const SURFACES = ['surface-base', 'surface-raised', 'surface-elevated'] as const;
/** 作为「正文色」使用的语义 token(文本类,非装饰性) */
const TEXT_TOKENS = [
  'text-primary',
  'text-secondary',
  'text-muted',
  'brand-primary',
  'status-success',
  'status-warning',
  'status-error',
  'type-hook',
] as const;
/** 徽章:彩字 + 同色 /10 底(梯队列、分集卡、导出摘要等) */
const BADGE_TOKENS = ['brand-primary', 'type-hook', 'status-success', 'status-warning', 'status-error'] as const;
/** 实心色块上放 text-inverse(主按钮/分段选中/开关/添加高光·钩子) */
const SOLID_TOKENS = ['brand-primary', 'brand-primary-hover', 'status-success', 'type-hook'] as const;

const colorOf = (themeName: string, token: string) => {
  const colors = (theme[themeName] as { colors: Record<string, string> }).colors;
  const raw = colors[token];
  assert.ok(raw, `${themeName}.${token} 缺失`);
  const rgb = parseHsl(raw);
  assert.ok(rgb, `${themeName}.${token}=${raw} 不是 hsl(H S% L%) 形态`);
  return rgb;
};

test('theme.json 三主题齐备,token 形态合法', () => {
  assert.deepEqual(theme.meta.themes, ['control-room', 'classic-amber', 'deep-ocean']);
  for (const name of theme.meta.themes) {
    for (const token of [...SURFACES, ...TEXT_TOKENS, 'text-inverse', 'focus-ring']) {
      assert.ok(parseHsl(colorOf(name, token) && (theme[name] as { colors: Record<string, string> }).colors[token]));
    }
  }
});

for (const themeName of theme.meta.themes) {
  test(`${themeName}:正文 token 对三级表面 ≥4.5:1`, () => {
    for (const token of TEXT_TOKENS) {
      const fg = colorOf(themeName, token);
      for (const surface of SURFACES) {
        const ratio = contrastRatio(fg, colorOf(themeName, surface));
        assert.ok(
          ratio >= 4.5,
          `${themeName}.${token} on ${surface} = ${ratio.toFixed(2)}:1 < 4.5`,
        );
      }
    }
  });

  test(`${themeName}:梯队/状态徽章(彩字 + 同色 10% 底) ≥4.5:1`, () => {
    for (const token of BADGE_TOKENS) {
      const fg = colorOf(themeName, token);
      for (const surface of SURFACES) {
        const bg = blendOver(fg, colorOf(themeName, surface), 0.1);
        const ratio = contrastRatio(fg, bg);
        assert.ok(
          ratio >= 4.5,
          `${themeName}.${token} badge on ${surface} = ${ratio.toFixed(2)}:1 < 4.5`,
        );
      }
    }
  });

  test(`${themeName}:text-inverse 落实心品牌/状态色 ≥4.5:1`, () => {
    const inv = colorOf(themeName, 'text-inverse');
    for (const token of SOLID_TOKENS) {
      const ratio = contrastRatio(inv, colorOf(themeName, token));
      assert.ok(ratio >= 4.5, `${themeName}.text-inverse on ${token} = ${ratio.toFixed(2)}:1 < 4.5`);
    }
  });

  test(`${themeName}:focus-ring 与 brand-primary 同源可见`, () => {
    assert.equal(
      (theme[themeName] as { colors: Record<string, string> }).colors['focus-ring'],
      (theme[themeName] as { colors: Record<string, string> }).colors['brand-primary'],
    );
  });
}

test('WCAG 计算函数自检:黑白极值与已知比值', () => {
  const white = { r: 1, g: 1, b: 1 };
  const black = { r: 0, g: 0, b: 0 };
  assert.equal(contrastRatio(white, black).toFixed(2), '21.00');
  assert.equal(contrastRatio(white, white), 1);
  // #767676 对白 = 4.54:1(WCAG 文档常用示例)
  const gray = parseHsl('hsl(0 0% 46.3%)');
  assert.ok(gray);
  assert.ok(contrastRatio(gray, white) >= 4.5);
  assert.equal(parseHsl('not-a-color'), null);
});
