'use strict';
// diagnostics-routes.test.mjs — W6.3:诊断包含最近产线崩溃(测试先行)。
// desktop:diagnostics-export 的 bundle 应带 recentCrashes(readRecentCrashes 快照);
// 产线崩溃档案目录 userData/diagnostics/crashes/ 随诊断包一并可见。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { registerDiagnosticsRoutes } = require('./diagnostics-routes.cjs');
const { recordPipelineCrash } = require('../crash-report.cjs');

const fakeApp = (dir) => ({
  getPath: () => dir,
  getName: () => '幕析',
  getVersion: () => '0.0.0-test',
  isPackaged: false,
});

test('diagnostics-export:bundle 带 recentCrashes,最新崩溃档案在内', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-diag-'));
  try {
    // userData 即 dir;崩溃档案按真实布局落在 <userData>/diagnostics/crashes/
    recordPipelineCrash({ dir: path.join(dir, 'diagnostics'), error: '产线未写出 result.json', stage: 'draft', draftName: '测试剧' });
    const handlers = new Map();
    const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn), on: () => {} };
    registerDiagnosticsRoutes({
      ipcMain, app: fakeApp(dir),
      getStore: () => ({ get: () => ({}) }),
      repoRoot: dir, logger: null, registry: null,
    });
    const result = await handlers.get('desktop:diagnostics-export')();
    assert.equal(result.ok, true);
    const bundle = JSON.parse(fs.readFileSync(result.path, 'utf-8'));
    assert.ok(Array.isArray(bundle.recentCrashes), 'bundle 应有 recentCrashes');
    assert.equal(bundle.recentCrashes.length, 1);
    assert.match(bundle.recentCrashes[0].error, /产线未写出 result\.json/);
    assert.equal(bundle.recentCrashes[0].draftName, '测试剧');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('diagnostics-export:无崩溃档案 → recentCrashes 为空数组,导出照常成功', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-diag-'));
  try {
    const handlers = new Map();
    const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn), on: () => {} };
    registerDiagnosticsRoutes({
      ipcMain, app: fakeApp(dir),
      getStore: () => ({ get: () => ({}) }),
      repoRoot: dir, logger: null, registry: null,
    });
    const result = await handlers.get('desktop:diagnostics-export')();
    assert.equal(result.ok, true);
    const bundle = JSON.parse(fs.readFileSync(result.path, 'utf-8'));
    assert.deepEqual(bundle.recentCrashes, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
