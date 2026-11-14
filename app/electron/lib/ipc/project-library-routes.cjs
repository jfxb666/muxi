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
const { buildPreviewSegments } = require('../preview-segments.cjs');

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
  ipcMain, getStore, repoRoot, registry, resolvePythonPath, sendProgress, taskQueue,
}) => {
  const analysisController = { current: null };
  /** 批量队列(P8):注入了共享队列就按 kind='analysis' 排队,与产线生成共享并发度 */
  const enqueueAnalysis = (runFn) => {
    if (taskQueue) return taskQueue.enqueue('analysis', runFn);
    return runFn(new AbortController().signal);
  };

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

    // 三阶段子流程：队列拿到并发位后才真正开跑（批量导入时多部剧在这里排队）
    const runStages = async (signal) => {
      try {
        emit('start', 0);
        // 1) 探测：offsets.json
        const probe = await runStage({
          scriptName: '01_timeline.py',
          args: ['--dir', sourceDir, '--work', workDir],
          signal,
          stageLabel: 'probe',
          onEvent: (p) => sendProgress && sendProgress({ task: 'analysis', phase: 'probing', ...p }),
        });
        if (signal.aborted) return { ok: false, canceled: true, reason: '分析已取消', points: [] };
        if (probe.code !== 0) {
          return { ok: false, reason: `素材探测失败（exit ${probe.code}）：${String(probe.err || '').slice(0, 200)}`, points: [] };
        }
        emit('run', 50, { total: 1 });

        // 2) OCR：整目录单进程分片由 02 脚本内部处理；抽帧 2fps
        const ocr = await runStage({
          scriptName: '02_ocr_dir.py',
          args: ['--dir', sourceDir, '--work', workDir, '--fps', '2'],
          signal,
          stageLabel: 'ocr',
          onEvent: (p) => sendProgress && sendProgress({ task: 'analysis', phase: 'run', ...p }),
        });
        if (signal.aborted) return { ok: false, canceled: true, reason: '分析已取消', points: [] };
        if (ocr.code !== 0) {
          return { ok: false, reason: `字幕识别失败（exit ${ocr.code}）：${String(ocr.err || '').slice(0, 200)}`, points: [] };
        }
        emit('run', 85, { total: 1 });

        // 3) 合并 OCR 片段 → subs_abs.tsv
        const merge = await runStage({
          scriptName: '03_merge_ocr.py',
          args: ['--work', workDir],
          signal,
          stageLabel: 'merge',
          onEvent: (p) => sendProgress && sendProgress({ task: 'analysis', phase: 'run', ...p }),
        });
        if (signal.aborted) return { ok: false, canceled: true, reason: '分析已取消', points: [] };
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
      }
    };

    try {
      // 队列化:无队列时立即执行,有队列时排队等并发位(IPC promise 保持 pending,P7)
      return await enqueueAnalysis((signal) => runStages(signal));
    } finally {
      analysisController.current = null;
    }
  });

  ipcMain.handle('desktop:analysis-cancel', () => {
    // 队列模式:运行中的走 AbortController,排队中的直接结算取消
    if (taskQueue && taskQueue.cancel('analysis')) return true;
    if (analysisController.current) {
      analysisController.current.abort();
      return true;
    }
    return false;
  });

  /**
   * 真实预览（PRD F6）：把组合的绝对毫秒换回「第几集 + 集内秒」。
   * offsets.json 由 01_timeline.py 产出，files[].start 是该集在拼接时间轴上的起点秒。
   * 返回 segments 支持跨集连续播放；首个 segment 仍平铺为 path/atSec/durationSec 兼容旧 UI。
   */
  ipcMain.handle('desktop:preview-resolve', (_event, payload = {}) => {
    const current = registry.current();
    if (!current) return { ok: false, reason: '尚未打开工程' };
    const workDir = registry.workDir(current.id);
    const offsets = readJsonSafe(path.join(workDir, 'offsets.json'), null);
    const files = Array.isArray(offsets?.files) ? offsets.files : [];
    if (!files.length) return { ok: false, reason: '缺少 offsets.json，请先完成素材分析' };
    const startMs = Number(payload.startMs) || 0;
    const endMs = Number(payload.endMs) || 0;
    const resolved = buildPreviewSegments({
      files,
      startMs,
      endMs,
      resolvePath: (file, index) => {
        const episode = Number(file?.n ?? index + 1);
        const extension = String(file?.name || '').match(/\.[a-z0-9]+$/i)?.[0] || '.mp4';
        const withName = file?.name ? path.join(current.sourceDir, String(file.name)) : '';
        if (withName && fs.existsSync(withName)) return withName;
        return path.join(current.sourceDir, `${episode}${extension}`);
      },
      exists: (candidate) => fs.existsSync(candidate),
    });
    if (!resolved.ok) return resolved;

    const first = resolved.segments[0];
    return {
      ok: true,
      path: first.path,
      atSec: first.atSec,
      durationSec: first.durationSec,
      tailSec: resolved.tailSec,
      segments: resolved.segments,
    };
  });

  return { currentSourceDir };
};

module.exports = { registerProjectLibraryRoutes };
