'use strict';

/**
 * 工程库与分析流水线路由（PRD F1 / F3）。
 * - 项目元数据与工作目录走 ProjectRegistry，不再用全局 lastWorkDir 兜底业务读写；
 * - 分析流水线只跑 probe → ocr → merge，产出 subs_abs.tsv，供后续 AI 高光/组合预估；
 * - 长任务可取消；进度经 sendProgress 透传给渲染层。
 */

const fs = require('node:fs');
const path = require('node:path');
const pyrunner = require('../pyrunner.cjs');
const { detectFfmpeg } = require('../media.cjs');
const { buildPreviewSegments } = require('../preview-segments.cjs');
const envcheck = require('../envcheck.cjs');
const envfix = require('../envfix.cjs');
const { projectProgressEvent, jobPatchFromEvent } = require('../job-events.cjs');
const { openJobLog, jobLogPath } = require('../job-log.cjs');

/** 晚绑定：测试通过替换 pyrunner.runPipelineProcess 注入假进程执行器。 */
const runPipelineProcess = (...args) => pyrunner.runPipelineProcess(...args);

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
  ipcMain, getStore, repoRoot, registry, resolvePythonPath, sendProgress, taskQueue, logger, jobs,
  /** PRD P0:Job 日志目录(userData/jobs);每份 Job 一份 <job_id>.log */
  logDir,
}) => {
  const analysisController = { current: null };

  /** 分析阶段的先后:阶段 done 时给 Job 标出下一站(界面据此显示「待做」而不是猜百分比) */
  const ANALYSIS_STAGES = ['probe', 'ocr', 'merge'];
  const nextAnalysisStage = (stage) => {
    const index = ANALYSIS_STAGES.indexOf(stage);
    return index >= 0 && index + 1 < ANALYSIS_STAGES.length ? ANALYSIS_STAGES[index + 1] : '';
  };

  /** PRD I0-B:分析开跑前落一份 queued Job(等并发位期间界面已有凭据) */
  const createAnalysisJob = (projectId) => {
    if (!jobs || typeof jobs.create !== 'function') return null;
    try {
      const id = `analysis-${projectId}-${Date.now()}`;
      return jobs.create({
        id,
        kind: 'analysis',
        projectId,
        label: '识别素材',
        stages: ANALYSIS_STAGES,
        unit: 'episode',
        // PRD P0:log_path 绝对路径,界面可一键打开
        logPath: jobLogPath(logDir, id),
      });
    } catch {
      return null;
    }
  };

  const advanceAnalysisJob = (job, payload) => {
    if (!jobs || !job) return;
    try {
      const event = projectProgressEvent(payload, { kind: 'analysis', taskId: job.id, projectId: payload.projectId });
      jobs.update(job, jobPatchFromEvent(event, { nextStage: nextAnalysisStage(event.stage) }));
    } catch {
      /* Job 落盘失败不挡分析 */
    }
  };

  const settleAnalysisJob = (job, result) => {
    if (!jobs || !job) return;
    try {
      if (result && result.ok) jobs.settle(job, { status: 'done', message: String(result.reason || '') });
      else if (result && result.canceled) jobs.settle(job, { status: 'cancelled', message: '分析已取消', canceled: true });
      else jobs.settle(job, { status: 'failed', error: String((result && result.reason) || '分析失败') });
    } catch {
      /* 同上 */
    }
  };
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

  /**
   * 各分析脚本支持的 CLI 参数白名单（argparse 不认的参数会 exit 2）。
   * 与 skills/duanju-cut-planning/scripts/*.py 的 add_argument 保持同步：
   * - 01_timeline.py: --dir --work --ffprobe --conv（无 --ffmpeg）
   * - 02_ocr_dir.py:  --dir --work --fps --ffmpeg --ffprobe 等
   * - 03_merge_ocr.py: --work（纯本地合并，不需要媒体工具）
   */
  const STAGE_FLAGS = {
    '01_timeline.py': new Set(['--dir', '--work', '--ffprobe', '--conv']),
    '02_ocr_dir.py': new Set(['--dir', '--work', '--crop', '--fps', '--part', '--parts',
      '--min-score', '--allow-latin', '--ffmpeg', '--ffprobe', '--keep-frames']),
    '03_merge_ocr.py': new Set(['--work', '--merge-gap', '--expand']),
  };

  /** 只把该脚本认得的媒体工具参数拼进去，避免 argparse「unrecognized arguments」exit 2。 */
  const buildStageArgs = (scriptName, args, ffmpeg) => {
    const allowed = STAGE_FLAGS[scriptName] || new Set();
    const extra = [];
    const pushIfAllowed = (flag, value) => {
      if (allowed.has(flag) && value) extra.push(flag, value);
    };
    pushIfAllowed('--ffmpeg', ffmpeg.ffmpeg?.path);
    pushIfAllowed('--ffprobe', ffmpeg.ffprobe?.path);
    return [...args, ...extra];
  };

  /** 取 stderr 尾部里最能说明问题的一行（完整尾部可能很长且含告警噪音）。 */
  const pickErrorLine = (stderrTail) => {
    const lines = String(stderrTail || '').split('\n').map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return '';
    // 跳过 traceback 头/缩进帧/usage 行，优先取真正的异常或错误行：
    // argparse 的报错行长这样: "01_timeline.py: error: unrecognized arguments: --ffmpeg C:\..."
    // python 异常的最后一行通常是 "RuntimeError: xxx" / "FileNotFoundError: xxx"
    const isNoise = (line) =>
      /^(Traceback|usage:)/i.test(line) || /^at\s|^\s/.test(line) || /^During handling/i.test(line);
    const meaningful = lines.filter((line) => !isNoise(line));
    const pool = meaningful.length ? meaningful : lines;
    const errorLine = pool.find((line) => /error|错误|异常|失败|not found|不存在|No such/i.test(line));
    return (errorLine || pool[pool.length - 1]).slice(0, 200);
  };

  /** 跑一个分析子阶段：返回 {code, ok, stdout, stderrTail}，进度/取消走 AbortSignal。 */
  const runStage = async ({ scriptName, args, signal, stageLabel, onEvent, onLog }) => {
    const cfg = getStore().get();
    const py = resolvePythonPath({
      configPythonPath: cfg.pipeline?.pythonPath,
      repoRoot,
    });
    const ffmpeg = detectFfmpeg(cfg);
    const result = await runPipelineProcess({
      command: py,
      args: [duanjuScript(scriptName), ...buildStageArgs(scriptName, args, ffmpeg)],
      signal,
      onEvent,
      onLog,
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

  /** 分析参数统一从配置取，与产线 envOptions 同构。 */
  const analysisEnvOptions = () => {
    const config = getStore().get() || {};
    const paths = config.paths || {};
    const ffmpeg = config.ffmpeg || {};
    return {
      ffmpegPath: ffmpeg.ffmpegPath || '',
      ffprobePath: ffmpeg.ffprobePath || '',
      pythonPath: (config.pipeline && config.pipeline.pythonPath) || '',
      materialDir: paths.materialRoot || currentSourceDir(),
      endingDir: paths.endingRoot || '',
      draftDir: paths.draftOutput || '',
      repoRoot,
    };
  };

  /** 能自动修的阻塞项（建目录/换回内置 python/ffmpeg）静默修一轮再重检。 */
  const autoHealEnv = async (initialReport) => {
    const fixable = envcheck.getBlockingFailures(initialReport)
      .filter((check) => check.fix && check.fix.kind === 'auto');
    if (!fixable.length) return { report: initialReport, fixed: [] };
    const fixed = [];
    for (const check of fixable) {
      // 每项重取配置：前一项的修复可能改了 ffmpeg/python 路径
      const result = envfix.applyFix({
        checkId: check.id, check, opts: analysisEnvOptions(), store: getStore(), repoRoot,
      });
      if (result.ok) {
        fixed.push(check.id);
        logger && logger.info('分析前环境自愈', { checkId: check.id, message: result.message });
      } else {
        logger && logger.warn('分析前环境自愈未生效', { checkId: check.id, message: result.message });
      }
    }
    if (!fixed.length) return { report: initialReport, fixed };
    envcheck.envProvider.invalidate();
    return { report: await envcheck.envProvider.get(analysisEnvOptions(), true), fixed };
  };

  /** 分析前的环境自检：能自动准备的自动准备；仍阻塞的拦下并给出可读原因。 */
  const ensureEnvReady = async () => {
    // 分析只跑 probe→ocr→merge：只看这三步真正用得上的阻塞项
    // （ffmpeg/ffprobe 找不到时 01 阶段还能靠脚本内兜底候选，所以只算提示不拦截）
    const ANALYSIS_BLOCKING = new Set(['python', 'python-venv-packages', 'dir-material']);
    try {
      let report = await envcheck.envProvider.get(analysisEnvOptions());
      const { report: healed, fixed } = await autoHealEnv(report);
      report = healed;
      const blocking = envcheck.getBlockingFailures(report)
        .filter((check) => ANALYSIS_BLOCKING.has(check.id));
      if (!blocking.length) return { ok: true, fixed };
      const reason = `运行环境还没就绪（已自动准备${fixed.length ? `：${fixed.join('、')}` : '无可用自动修复'}），还差：${blocking.map((check) => check.label).join('、')}。可在「设置 → 环境检测」查看详细指引。`;
      logger && logger.warn('分析被环境闸门拦截', { blocking: blocking.map((check) => check.id) });
      return { ok: false, reason, envReport: report };
    } catch (error) {
      // 环境自检自身出错不拦分析（探测脚本自己还会再验 ffprobe/python）
      logger && logger.warn('分析前环境自检异常，跳过闸门', { error: String((error && error.message) || error) });
      return { ok: true, fixed: [] };
    }
  };

  ipcMain.handle('desktop:analysis-run', async () => {
    const current = registry.current();
    if (!current) return { ok: false, reason: '尚未打开工程，请先在项目库新建或选择工程。', points: [] };
    // PRD P0 规则:同一工程的 analyze 在跑时再点识别 —— 直接拒绝,不叠加第二条
    // (否则两条识别同时写同一个 workDir,台词表互相覆盖,进度两条打架)
    if (jobs && typeof jobs.findActive === 'function' && jobs.findActive('analysis', current.id)) {
      return { ok: false, reason: '这个工程正在识别素材，等它跑完或先在任务里取消。', points: [] };
    }
    const sourceDir = current.sourceDir;
    const workDir = registry.workDir(current.id);
    fs.mkdirSync(workDir, { recursive: true });

    // 环境检测 + 自动准备：不阻塞项自动修，仍阻塞的直接给出可读原因
    const envReady = await ensureEnvReady();
    if (!envReady.ok) return { ok: false, reason: envReady.reason, points: [] };

    const controller = new AbortController();
    analysisController.current = controller;
    // PRD I0-B:分析也先落 Job(queued),界面在等并发位时就有凭据;事件带 stage/taskId/projectId
    const job = createAnalysisJob(current.id);
    // PRD P0:三阶段的 stdout/stderr 原样落 <userData>/jobs/<job_id>.log;
    // 失败时界面点「查看日志」看到的就是脚本原话(exit 码 + 尾部行)
    const log = job ? openJobLog({
      dir: logDir,
      jobId: job.id,
      header: {
        kind: 'analysis',
        label: job.label,
        projectId: current.id,
        sourceDir,
        workDir,
        command: resolvePythonPath({ configPythonPath: getStore().get().pipeline?.pythonPath, repoRoot }),
      },
    }) : null;
    const stageLog = (stage) => (log ? (entry) => {
      log.mark(`--- 阶段 ${stage} ---`);
      if (entry && entry.stream === 'stderr') log.writeStderr(entry.chunk);
      else log.writeStdout(entry.chunk);
    } : undefined);
    const emit = (phase, percent, extra = {}) => {
      const payload = {
        task: 'analysis',
        stage: extra.stage || phase,
        phase: phase === 'done' ? 'done' : phase === 'start' ? 'start' : phase === 'probing' ? 'running' : phase,
        percent,
        current: extra.current,
        total: extra.total,
        file: extra.file,
        ...(extra.unit ? { unit: extra.unit } : {}),
        taskId: job ? job.id : '',
        projectId: current.id,
      };
      advanceAnalysisJob(job, payload);
      if (sendProgress) sendProgress(payload);
      return payload;
    };

    // 三阶段子流程：队列拿到并发位后才真正开跑（批量导入时多部剧在这里排队）
    // 返回结果的任务在 try/finally 里结算 Job:完成/失败/取消都落盘,崩溃才留下 running
    const runStages = async (signal) => {
      try {
        emit('start', 0, { stage: 'probe', unit: 'episode' });
        // 1) 探测：offsets.json
        const probe = await runStage({
          scriptName: '01_timeline.py',
          args: ['--dir', sourceDir, '--work', workDir],
          signal,
          stageLabel: 'probe',
          onLog: stageLog('probe'),
          onEvent: (p) => emit('probing', typeof p.percent === 'number' ? p.percent : 10, { ...p, stage: 'probe', unit: 'episode' }),
        });
        if (signal.aborted) return { ok: false, canceled: true, reason: '分析已取消', points: [] };
        if (probe.code !== 0) {
          const detail = pickErrorLine(probe.stderrTail);
          logger && logger.error('素材探测失败', { exitCode: probe.code, detail, stderrTail: probe.stderrTail });
          return { ok: false, reason: `素材探测失败（exit ${probe.code}）：${detail}`, points: [] };
        }
        emit('start', 0, { stage: 'ocr', unit: 'episode' });

        // 2) OCR：整目录单进程分片由 02 脚本内部处理；抽帧 2fps
        const ocr = await runStage({
          scriptName: '02_ocr_dir.py',
          args: ['--dir', sourceDir, '--work', workDir, '--fps', '2'],
          signal,
          stageLabel: 'ocr',
          onLog: stageLog('ocr'),
          onEvent: (p) => emit('run', typeof p.percent === 'number' ? p.percent : 50, { ...p, stage: 'ocr', unit: 'episode' }),
        });
        if (signal.aborted) return { ok: false, canceled: true, reason: '分析已取消', points: [] };
        if (ocr.code !== 0) {
          const detail = pickErrorLine(ocr.stderrTail);
          logger && logger.error('字幕识别失败', { exitCode: ocr.code, detail, stderrTail: ocr.stderrTail });
          return { ok: false, reason: `字幕识别失败（exit ${ocr.code}）：${detail}`, points: [] };
        }
        emit('start', 0, { stage: 'merge' });

        // 3) 合并 OCR 片段 → subs_abs.tsv
        const merge = await runStage({
          scriptName: '03_merge_ocr.py',
          args: ['--work', workDir],
          signal,
          stageLabel: 'merge',
          onLog: stageLog('merge'),
          onEvent: (p) => emit('run', typeof p.percent === 'number' ? p.percent : 85, { ...p, stage: 'merge' }),
        });
        if (signal.aborted) return { ok: false, canceled: true, reason: '分析已取消', points: [] };
        if (merge.code !== 0) {
          const detail = pickErrorLine(merge.stderrTail);
          logger && logger.error('台词合并失败', { exitCode: merge.code, detail, stderrTail: merge.stderrTail });
          return { ok: false, reason: `台词合并失败（exit ${merge.code}）：${detail}`, points: [] };
        }

        const subs = path.join(workDir, 'subs_abs.tsv');
        if (!fs.existsSync(subs)) {
          return { ok: false, reason: '合并完成但未生成 subs_abs.tsv 台词表。', points: [] };
        }
        emit('done', 100, { stage: 'merge' });
        return { ok: true, reason: '素材分析完成，可以进入打点阶段。', workDir };
      } catch (error) {
        return { ok: false, reason: String((error && error.message) || error), points: [] };
      }
    };

    try {
      // 队列化:无队列时立即执行,有队列时排队等并发位(IPC promise 保持 pending,P7)
      const result = await enqueueAnalysis((signal) => runStages(signal));
      if (log) log.close({ note: `结束 ok=${result && result.ok === true} canceled=${Boolean(result && result.canceled)}${result && result.reason ? ` reason=${result.reason}` : ''}` });
      settleAnalysisJob(job, result);
      return result;
    } finally {
      analysisController.current = null;
    }
  });

  const cancelAnalysis = () => {
    // 队列模式:运行中的走 AbortController,排队中的直接结算取消
    if (taskQueue && taskQueue.cancel('analysis')) return true;
    if (analysisController.current) {
      analysisController.current.abort();
      return true;
    }
    return false;
  };
  ipcMain.handle('desktop:analysis-cancel', cancelAnalysis);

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

  // PRD I0-B:Job 取消按 jobId 找到链路,这里把取消句柄交回 main.cjs
  return { currentSourceDir, cancelAnalysis };
};

module.exports = { registerProjectLibraryRoutes };
