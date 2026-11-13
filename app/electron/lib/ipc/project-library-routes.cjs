'use strict';

/**
 * 工程库与分析流水线路由（PRD F1 / F3）。
 * - 项目元数据与工作目录走 ProjectRegistry，不再用全局 lastWorkDir 兜底业务读写；
 * - 分析流水线只跑 probe → ocr → merge，产出 subs_abs.tsv，供后续 AI 高光/组合预估；
 * - 长任务可取消；进度经 sendProgress 透传给渲染层。
 */

const fs = require('node:fs');
const path = require('node:path');
const { runPipelineProcess } = require('../pyrunner.cjs');
const { detectFfmpeg } = require('../media.cjs');

const readJsonSafe = (file, fallback) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};

const toSummary = (entry, registry) => (entry ? {
  id: entry.id,
  title: entry.title,
  sourceDir: entry.sourceDir,
  stage: entry.stage,
  canvas: entry.canvas || null,
  rightsConfirmedAt: entry.rightsConfirmedAt || null,
  lastOpenedAt: entry.lastOpenedAt,
  updatedAt: entry.updatedAt,
  workDir: registry.workDir(entry.id),
} : null);

const registerProjectLibraryRoutes = ({
  ipcMain, getStore, repoRoot, registry, resolvePythonPath, sendProgress,
}) => {
  const analysisController = { current: null };

  const currentSourceDir = () => {
    const current = registry.current();
    return current && current.sourceDir ? current.sourceDir : '';
  };

  const duanjuScript = (name) =>
    path.join(repoRoot, 'skills', 'duanju-cut-planning', 'scripts', name);

  /** 跑一个分析子阶段：返回 {code, out, err}，进度/取消走 AbortSignal。 */
  const runStage = async ({ scriptName, args, signal, stageLabel, onEvent }) => {
    const cfg = getStore().get();
    const py = resolvePythonPath({
      configPythonPath: cfg.pipeline?.pythonPath,
      repoRoot,
    });
    const ffmpeg = detectFfmpeg(cfg);
    const extra = [];
    if (ffmpeg.ffmpeg?.path) extra.push('--ffmpeg', ffmpeg.ffmpeg.path);
    if (ffmpeg.ffprobe?.path) extra.push('--ffprobe', ffmpeg.ffprobe.path);
    const result = await runPipelineProcess({
      command: py,
      args: [duanjuScript(scriptName), ...args, ...extra],
      signal,
      onEvent,
      env: { ...process.env },
    });
    return result;
  };

  ipcMain.handle('desktop:project-list', () => ({
    currentId: registry.currentId,
    projects: registry.list().map((e) => toSummary(e, registry)),
  }));

  ipcMain.handle('desktop:project-current', () => toSummary(registry.current(), registry));

  ipcMain.handle('desktop:project-create', (_event, payload = {}) => {
    const sourceDir = String(payload.sourceDir || '').trim();
    if (!sourceDir) return { ok: false, error: '缺少素材目录', project: null };
    if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
      return { ok: false, error: '素材目录不存在或不是文件夹', project: null };
    }
    const entry = registry.create(sourceDir, { title: payload.title, stage: 1 });
    getStore().patch({ paths: { materialRoot: sourceDir } });
    return { ok: true, project: toSummary(entry, registry) };
  });

  ipcMain.handle('desktop:project-open', (_event, payload = {}) => {
    const entry = registry.open(String(payload.projectId || ''));
    if (!entry) return { ok: false, error: '工程不存在', project: null };
    getStore().patch({ paths: { materialRoot: entry.sourceDir } });
    return { ok: true, project: toSummary(entry, registry) };
  });

  ipcMain.handle('desktop:project-update', (_event, payload = {}) => {
    const entry = registry.update(String(payload.projectId || ''), payload.patch || {});
    if (!entry) return { ok: false, error: '工程不存在', project: null };
    return { ok: true, project: toSummary(entry, registry) };
  });

  ipcMain.handle('desktop:analysis-run', async () => {
    const current = registry.current();
    if (!current) return { ok: false, reason: '尚未打开工程，请先在项目库新建或选择工程。', points: [] };
    const sourceDir = current.sourceDir;
    const workDir = registry.workDir(current.id);
    fs.mkdirSync(workDir, { recursive: true });

    const controller = new AbortController();
    analysisController.current = controller;
    const emit = (phase, percent, extra = {}) => sendProgress && sendProgress({
      task: 'analysis', phase, percent, current: extra.current, total: extra.total, file: extra.file,
    });

    try {
      emit('start', 0);
      // 1) 探测：offsets.json
      const probe = await runStage({
        scriptName: '01_timeline.py',
        args: ['--dir', sourceDir, '--work', workDir],
        signal: controller.signal,
        stageLabel: 'probe',
        onEvent: (p) => sendProgress && sendProgress({ task: 'analysis', phase: 'probing', ...p }),
      });
      if (controller.signal.aborted) return { ok: false, canceled: true, reason: '分析已取消', points: [] };
      if (probe.code !== 0) {
        return { ok: false, reason: `素材探测失败（exit ${probe.code}）：${String(probe.err || '').slice(0, 200)}`, points: [] };
      }
      emit('run', 50, { total: 1 });

      // 2) OCR：整目录单进程分片由 02 脚本内部处理；抽帧 2fps
      const ocr = await runStage({
        scriptName: '02_ocr_dir.py',
        args: ['--dir', sourceDir, '--work', workDir, '--fps', '2'],
        signal: controller.signal,
        stageLabel: 'ocr',
        onEvent: (p) => sendProgress && sendProgress({ task: 'analysis', phase: 'run', ...p }),
      });
      if (controller.signal.aborted) return { ok: false, canceled: true, reason: '分析已取消', points: [] };
      if (ocr.code !== 0) {
        return { ok: false, reason: `字幕识别失败（exit ${ocr.code}）：${String(ocr.err || '').slice(0, 200)}`, points: [] };
      }
      emit('run', 85, { total: 1 });

      // 3) 合并 OCR 片段 → subs_abs.tsv
      const merge = await runStage({
        scriptName: '03_merge_ocr.py',
        args: ['--work', workDir],
        signal: controller.signal,
        stageLabel: 'merge',
        onEvent: (p) => sendProgress && sendProgress({ task: 'analysis', phase: 'run', ...p }),
      });
      if (controller.signal.aborted) return { ok: false, canceled: true, reason: '分析已取消', points: [] };
      if (merge.code !== 0) {
        return { ok: false, reason: `台词合并失败（exit ${merge.code}）：${String(merge.err || '').slice(0, 200)}`, points: [] };
      }

      const subs = path.join(workDir, 'subs_abs.tsv');
      if (!fs.existsSync(subs)) {
        return { ok: false, reason: '合并完成但未生成 subs_abs.tsv 台词表。', points: [] };
      }
      emit('done', 100);
      return { ok: true, reason: '素材分析完成，可以进入打点阶段。', workDir };
    } catch (error) {
      return { ok: false, reason: String((error && error.message) || error), points: [] };
    } finally {
      analysisController.current = null;
    }
  });

  ipcMain.handle('desktop:analysis-cancel', () => {
    if (analysisController.current) {
      analysisController.current.abort();
      return true;
    }
    return false;
  });

  /**
   * 真实预览（PRD F6）：把组合的绝对毫秒换回「第几集 + 集内秒」。
   * offsets.json 由 01_timeline.py 产出，files[].start 是该集在拼接时间轴上的起点秒。
   * 跨集组合只解析起点所在集，返回 tailSec 供 UI 如实提示。
   */
  ipcMain.handle('desktop:preview-resolve', (_event, payload = {}) => {
    const current = registry.current();
    if (!current) return { ok: false, reason: '尚未打开工程' };
    const workDir = registry.workDir(current.id);
    const offsets = readJsonSafe(path.join(workDir, 'offsets.json'), null);
    const files = Array.isArray(offsets?.files) ? offsets.files : [];
    if (!files.length) return { ok: false, reason: '缺少 offsets.json，请先完成素材分析' };
    const episode = Number(payload.episode) || 0;
    const startMs = Number(payload.startMs) || 0;
    const endMs = Number(payload.endMs) || 0;
    const file = files.find((item, index) => Number(item?.n ?? index + 1) === episode);
    if (!file) return { ok: false, reason: `找不到第 ${episode} 集的探测记录` };
    const episodeStartSec = Number(file.start);
    if (!Number.isFinite(episodeStartSec)) return { ok: false, reason: 'offsets.json 缺少集起点' };
    const extension = String(file.name || '').match(/\.[a-z0-9]+$/i)?.[0] || '.mp4';
    const mediaPath = path.join(current.sourceDir, `${episode}${extension}`);
    if (!fs.existsSync(mediaPath)) return { ok: false, reason: `找不到素材 ${episode}${extension}` };
    const atSec = Math.max(0, startMs / 1000 - episodeStartSec);
    const durationSec = Math.max(0.2, (endMs - startMs) / 1000);
    const episodeDuration = Number(file.dur) || null;
    const clampedDuration = episodeDuration ? Math.min(durationSec, Math.max(0.2, episodeDuration - atSec)) : durationSec;
    return { ok: true, path: mediaPath, atSec, durationSec: clampedDuration, tailSec: durationSec - clampedDuration };
  });

  return { currentSourceDir };
};

module.exports = { registerProjectLibraryRoutes };
