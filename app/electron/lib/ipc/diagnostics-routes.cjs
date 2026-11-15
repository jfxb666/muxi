'use strict';

/**
 * 诊断包导出（PRD 非功能「可观测」）。
 * 不引入 zip 依赖：把日志、配置（脱敏）、工程索引、最近 result 写成一个 JSON 文件，
 * 路径返回给渲染层，用户可直接发给开发者。
 */

const fs = require('node:fs');
const path = require('node:path');
const { readRecentCrashes } = require('../crash-report.cjs');

const readJsonSafe = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')) || fallback; } catch { return fallback; }
};

/** 递归删掉敏感键，Key 只保留长度信息 */
const redact = (value, depth = 0) => {
  if (depth > 6) return '…';
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redact(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (/key|token|secret|password/i.test(key)) {
        out[key] = typeof item === 'string' && item ? `[redacted ${item.length} chars]` : '[redacted]';
      } else {
        out[key] = redact(item, depth + 1);
      }
    }
    return out;
  }
  return value;
};

const registerDiagnosticsRoutes = ({ ipcMain, app, getStore, repoRoot, logger, registry }) => {
  ipcMain.handle('desktop:diagnostics-export', () => {
    try {
      const userData = app.getPath('userData');
      const outDir = path.join(userData, 'diagnostics');
      fs.mkdirSync(outDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = path.join(outDir, `diagnostics-${stamp}.json`);
      const current = registry?.current?.() || null;
      const workDir = current ? registry.workDir(current.id) : '';
      const bundle = {
        generatedAt: new Date().toISOString(),
        app: {
          name: app.getName(),
          version: app.getVersion(),
          electron: process.versions.electron,
          chrome: process.versions.chrome,
          node: process.versions.node,
          platform: process.platform,
          arch: process.arch,
          packaged: app.isPackaged,
          repoRoot,
          userData,
        },
        project: current,
        config: redact(getStore().get()),
        lastResult: workDir ? readJsonSafe(path.join(workDir, 'result.json'), null) : null,
        // W6.3 产线崩溃自愈:最近产线崩溃档案随诊断包带走(userData/diagnostics/crashes/)
        recentCrashes: readRecentCrashes(path.join(userData, 'diagnostics')),
        logs: logger ? logger.tail(400) : '',
      };
      fs.writeFileSync(file, JSON.stringify(bundle, null, 2), 'utf-8');
      logger?.info('diagnostics exported', { file });
      return { ok: true, path: file };
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) };
    }
  });
};

module.exports = { registerDiagnosticsRoutes };
