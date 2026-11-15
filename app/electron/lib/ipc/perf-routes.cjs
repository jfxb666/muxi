'use strict';
/**
 * perf-routes.cjs — W4.3 投放回流 MVP IPC:
 * - desktop:perf-import:{ csv?, file?, platform? } → 读文件/取文本 → perf-store 解析
 *   → <workDir>/perf/perf.json 落盘
 * - desktop:perf-list:→ 落盘报表 + 汇总(驾驶舱回流面板数据源)
 * 错误折进返回值不抛;工作目录沿用 registry(与 platform-pack 同域)。
 */

const fs = require('node:fs');
const path = require('node:path');
const { parsePerfCsv, savePerfRows, loadPerfRows, perfSummary } = require('../perf-store.cjs');

const registerPerfRoutes = ({ ipcMain, registry }) => {
  const perfFileOf = () => {
    const current = registry?.current?.();
    if (!current) return null;
    return path.join(registry.workDir(current.id), 'perf', 'perf.json');
  };

  ipcMain.handle('desktop:perf-import', async (_event, payload = {}) => {
    const file = perfFileOf();
    if (!file) return { ok: false, reason: '尚未打开工程', rows: [], summary: null };
    let csv = typeof payload.csv === 'string' ? payload.csv : '';
    if (!csv.trim() && typeof payload.file === 'string' && payload.file) {
      try {
        csv = fs.readFileSync(payload.file, 'utf-8');
      } catch (error) {
        return { ok: false, reason: `读取报表文件失败: ${String((error && error.message) || error)}`, rows: [], summary: null };
      }
    }
    if (!csv.trim()) return { ok: false, reason: '报表内容为空,请粘贴或选择平台导出的 CSV', rows: [], summary: null };
    const rows = parsePerfCsv(csv);
    if (!rows.length) {
      return { ok: false, reason: '没有解析出有效行:请确认 CSV 含「素材名称/消耗/点击率/转化数」表头', rows: [], summary: null };
    }
    const saved = savePerfRows(file, rows, {
      platform: String(payload.platform || ''),
      importedAt: new Date().toISOString(),
    });
    if (!saved.ok) return { ok: false, reason: `报表落盘失败: ${saved.error}`, rows: [], summary: null };
    return { ok: true, reason: '', file, rows, summary: perfSummary(rows) };
  });

  ipcMain.handle('desktop:perf-list', async () => {
    const file = perfFileOf();
    if (!file) return { ok: false, reason: '尚未打开工程', rows: [], summary: null, platform: '', importedAt: '' };
    const loaded = loadPerfRows(file);
    return {
      ok: loaded.ok,
      reason: loaded.ok ? '' : '还没有投放回流数据,先导入平台报表',
      rows: loaded.rows,
      summary: loaded.ok ? perfSummary(loaded.rows) : null,
      platform: loaded.platform,
      importedAt: loaded.importedAt,
    };
  });
};

module.exports = { registerPerfRoutes };

