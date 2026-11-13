/**
 * 首屏包体门禁（PRD 12.2）：dist/desktop.html 内联脚本 + 样式 gzip 后必须 < 600KB。
 * 本地运行：pnpm --filter prototype run check:bundle-size
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const target = path.join(ROOT, 'dist', 'desktop.html');
const LIMIT_KB = 600;

if (!fs.existsSync(target)) {
  console.error(`[bundle-size] 缺少构建产物：${target}，请先执行 build`);
  process.exit(1);
}

const html = fs.readFileSync(target, 'utf8');
const scriptBytes = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].reduce(
  (sum, match) => sum + Buffer.byteLength(match[1] || '', 'utf8'),
  0,
);
const styleBytes = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].reduce(
  (sum, match) => sum + Buffer.byteLength(match[1] || '', 'utf8'),
  0,
);
const source = Buffer.from(`${html}`, 'utf8');
const gzipKb = zlib.gzipSync(source, { level: 9 }).length / 1024;

console.log(
  `[bundle-size] desktop.html raw=${(source.length / 1024).toFixed(1)}KB script=${(scriptBytes / 1024).toFixed(1)}KB style=${(styleBytes / 1024).toFixed(1)}KB gzip=${gzipKb.toFixed(1)}KB limit=${LIMIT_KB}KB`,
);

if (gzipKb >= LIMIT_KB) {
  console.error(`[bundle-size] 首屏包体 ${gzipKb.toFixed(1)}KB 超过 ${LIMIT_KB}KB 门禁`);
  process.exit(1);
}
