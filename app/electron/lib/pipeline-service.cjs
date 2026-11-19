'use strict';

/**
 * 产线服务:spec 校验/补齐 → 写 spec.json → pyrunner 跑 run_pipeline.py → 读 result.json。
 * 纯/半纯模块,不依赖 electron:main.cjs 只做 IPC 薄接线,单实例锁也在这里。
 * 所有异常折成 {ok:false, error} resolve,绝不 reject(渲染层拿到的一定是结果对象)。
 */

const fs = require('node:fs');
const path = require('node:path');

const { openJobLog, jobLogPath } = require('./job-log.cjs');
const { runPipelineProcess } = require('./pyrunner.cjs');
const { projectProgressEvent, jobPatchFromEvent } = require('./job-events.cjs');
const { recordPipelineCrash } = require('./crash-report.cjs');
const { validateSpec, validateResult } = require('./contract.cjs');
const pyenv = require('./pyenv.cjs');

// run_pipeline.py 全路径:__dirname = <仓库根>/app/electron/lib,
// 向上三级 lib → electron → app → 仓库根,再进 skills/muxi-pipeline。
// 打包态(T23):extraResources 把 skills/ 落到 <resources>/app-root/(见 app/electron-builder.yml),
// 由 main.cjs(唯一知道打包态的地方,app.isPackaged)经工厂 opts.repoRoot 注入;
// 本文件不 import electron,缺省仍按 dev 布局推导(向后兼容)。
const DEV_REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

/** 产线脚本路径 = <repoRoot>/skills/muxi-pipeline/run_pipeline.py;repoRoot 缺省 → dev 布局上溯 */
const resolveRunPipelineScript = (repoRoot) =>
  path.resolve(
    typeof repoRoot === 'string' && repoRoot.trim() ? repoRoot : DEV_REPO_ROOT,
    'skills',
    'muxi-pipeline',
    'run_pipeline.py',
  );

const RUN_PIPELINE_SCRIPT = resolveRunPipelineScript();

const messageOf = (error) => String((error && error.message) || error);

/** 只留目录名安全字符;清完为空(如纯中文 jobId)就用时间戳兜底 */
const sanitizeJobId = (jobId) => {
  const cleaned = String(jobId || '').replace(/[^A-Za-z0-9_-]/g, '');
  return cleaned || String(Date.now());
};

const nonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

/**
 * 选产线用的 Python 解释器(选址规则见 pyenv.cjs,和 envcheck 完全一致):
 * ① config 显式配置的路径(用户自己负责,原样采信,不在这做存在性检查)
 * ② 应用自带 tools/pyenv/portable/python.exe(安装包里的便携运行时)
 * ③ 开发机 tools/pyenv/.venv/Scripts/python.exe
 * ④ PATH 上的 `python` 兜底
 * 每次 run 都重新选(见 getPythonPath),改路径不用重启应用。
 */
const resolvePythonPath = ({ configPythonPath, repoRoot } = {}) =>
  pyenv.pickPythonPath({ repoRoot: repoRoot || __dirname, configPythonPath });

/**
 * 创建产线服务单例。
 * @param {object} opts
 * @param {string} [opts.pythonPath] - python 可执行文件全路径(主进程用 resolvePythonPath 选好传入)
 * @param {() => string} [opts.getPythonPath] - 每次生成时重新选址(改了设置立即生效);缺省用 opts.pythonPath
 * @param {string} [opts.repoRoot] - 仓库根(放 skills/ 与 tools/)。打包态由 main.cjs 传
 *   <resources>/app-root;runPipelineScript 未注入时,产线脚本取 <repoRoot>/skills/muxi-pipeline/run_pipeline.py
 * @param {string} [opts.runPipelineScript] - 产线脚本全路径,缺省按 opts.repoRoot(再缺省 dev 布局)推导(测试注入 fake)
 * @param {() => {ffmpegPath: string, ffprobePath: string}} opts.getFfmpegPaths - 主进程探测结果
 * @param {() => {draftOutput: string, endingRoot: string}} opts.getDefaultDirs - 配置里的缺省目录
 * @param {() => string} [opts.getTemplateVideo] - 配置里选定的模板视频(T20:渲染层只存 config,
 *   主进程注入 spec;spec.templateVideo 显式给了则不覆盖;未配置回填空串 = 无模板)
 * @param {string} opts.workRoot - 各任务 workDir 的父目录(如 userData/pipeline)
 * @param {(payload: object) => void} [opts.onProgress] - 进度回调(已映射 task=pipeline)
 * @param {string} [opts.logDir] - Job 日志目录(userData/jobs):每个 Job 一份 <job_id>.log,路径写进 Job.logPath
 * @param {object} [opts.jobs] - Job 仓库(createJobStore 实例):落盘 + 事件推进
 * @param {(projectId: string) => string} [opts.getProjectId] - 当前工程 id(事件带出去,界面按它匹配)
 * @param {(state: {lastWorkDir: string, lastResult: object, finishedAt: string}) => void} [opts.persistState]
 *   产线结算持久化注入点:凡 workDir 已建,成功/失败/取消结算前都会调;服务不碰 config 模块,由 main 接线
 * @param {object} [opts.taskQueue] - 批量任务队列(P8 单例,main.cjs 接线);注入后产线排队运行,
 *   与素材分析共享并发度;未注入(如部分测试)退回内部单实例锁,行为不变
 */
const createPipelineService = ({
  pythonPath,
  getPythonPath,
  repoRoot,
  runPipelineScript,
  getFfmpegPaths,
  getDefaultDirs,
  getTemplateVideo,
  workRoot,
  onProgress,
  persistState,
  taskQueue,
  /** W6.3:产线崩溃档案目录(userData/diagnostics);失败(非取消)时写一条崩溃 JSON */
  crashDir,
  /** W6.3:崩溃档案补字段(当前工程名等);避免服务反向依赖 registry */
  draftNameOf,
  /** PRD I0-B:Job 仓库(createJobStore 实例);不注入 = 只发事件不落盘 */
  jobs,
  /** PRD P0:Job 日志目录(userData/jobs),与 Job 同寿命 */
  logDir,
  /** PRD I0-B:当前工程 id,随事件带给界面(taskId 之外的第二道匹配) */
  getProjectId,
} = {}) => {
  const scriptPath = typeof runPipelineScript === 'string' && runPipelineScript.trim()
    ? runPipelineScript
    : resolveRunPipelineScript(repoRoot);
  const defaultPyPath = nonEmptyString(pythonPath) ? pythonPath : 'python';
  /** 每次生成重新选址:用户在设置里改了 Python 路径立刻生效,不用重启应用 */
  const currentPyPath = () => {
    if (typeof getPythonPath === 'function') {
      try {
        const next = getPythonPath();
        if (nonEmptyString(next)) return next;
      } catch {
        // 选址失败不影响本次:退回创建时的默认值
      }
    }
    return defaultPyPath;
  };
  /** 队列模式:运行中任务的 AbortController 由队列持有;锁模式(未注入队列)用本字段 */
  let controller = null;

  const isRunning = () => {
    if (taskQueue) return taskQueue.isRunning('pipeline');
    return controller !== null;
  };

  /** 取消当前任务(pyrunner 会 taskkill 杀整棵进程树);排队中的同 kind 任务一并取消;没任务 → false */
  const cancel = () => {
    if (taskQueue) return taskQueue.cancel('pipeline');
    if (!controller) return false;
    controller.abort();
    return true;
  };

  /** 队列体:契约校验通过后真正 spawn 的部分;signal 由队列(或本地锁)提供 */
  const currentProjectId = () => {
    try {
      return typeof getProjectId === 'function' ? String(getProjectId() || '') : '';
    } catch {
      return '';
    }
  };

  /**
   * 产线阶段序列(§9.2):用来在阶段 done 时知道「下一站是哪个」,
   * 界面据此把还没跑的阶段显示成待做,而不是猜百分比。
   */
  const PIPELINE_STAGES = ['plan', 'validate', 'draft', 'verify', 'template', 'snapshot', 'render'];
  const nextPipelineStage = (stage) => {
    const index = PIPELINE_STAGES.indexOf(stage);
    return index >= 0 && index + 1 < PIPELINE_STAGES.length ? PIPELINE_STAGES[index + 1] : '';
  };

  /** 建 Job(queued 落盘):开跑就有「排队中」的凭据,等队列期间界面也不空白 */
  const openJob = (spec) => {
    if (!jobs || typeof jobs.create !== 'function') return null;
    try {
      const jobId = sanitizeJobId(spec.jobId);
      return jobs.create({
        id: jobId,
        kind: 'pipeline',
        projectId: currentProjectId(),
        label: `出片·${String(spec.draftName || '未命名剧集')}`,
        stages: PIPELINE_STAGES,
        unit: 'clip',
        // PRD P0:log_path 绝对路径,界面可一键打开
        logPath: jobLogPath(logDir, jobId),
      });
    } catch {
      return null; // Job 落盘失败不挡产线本身
    }
  };

  /** 结算 Job:成功 100%,取消记 cancelled,失败记单元级错误 */
  const settleJob = (job, result) => {
    if (!jobs || !job) return;
    try {
      if (result && result.ok) {
        jobs.settle(job, { status: 'done', message: `已生成 ${Number(result.timelines) || 0} 条` });
      } else if (result && result.canceled) {
        jobs.settle(job, { status: 'cancelled', message: '产线已被取消', canceled: true });
      } else {
        jobs.settle(job, { status: 'failed', error: String((result && result.error) || '产线失败') });
      }
    } catch {
      /* Job 落盘失败不改变产线结果 */
    }
  };

  const execute = async (spec, specPath, childEnv, serviceWarnings, signal, job) => {
    // ---- d. 建 workDir + 写 spec.json(utf-8,2 空格缩进) ----
    try {
      fs.mkdirSync(spec.workDir, { recursive: true });
    } catch (error) {
      return { ok: false, error: `建 workDir 失败: ${messageOf(error)}`, stage: 'prepare' };
    }
    // ---- 从这里起 workDir 已建:之后无论成功/失败/取消,结算前都先经 persistState 落账 ----
    // PRD P0:整条产线的 stdout/stderr 原样落 <userData>/jobs/<job_id>.log(不写 env/Key)
    const log = job && job.logPath ? openJobLog({
      dir: logDir,
      jobId: job.id,
      header: {
        kind: 'pipeline',
        label: job.label,
        projectId: job.projectId,
        workDir: spec.workDir,
        command: currentPyPath(),
        args: ['--spec', specPath, '--work', spec.workDir],
        draftName: String(spec.draftName || ''),
      },
    }) : null;
    const settle = (result) => {
      if (log) {
        log.close({
          note: `结束 ok=${result && result.ok === true} canceled=${Boolean(result && result.canceled)} exit=${result && result.code}${result && result.error ? ` error=${result.error}` : ''}`,
        });
      }
      if (typeof persistState === 'function') {
        try {
          persistState({
            lastWorkDir: spec.workDir,
            lastResult: result,
            finishedAt: new Date().toISOString(),
          });
        } catch {
          // 持久化是旁路:挂了也不能影响产线结果本身
        }
      }
      // W6.3 产线崩溃自愈:失败(非取消)记崩溃档案,供诊断包/恢复页「最近产线错误」消费。
      // 旁路:写档失败不影响产线结果本身。
      if (result && result.ok === false && !result.canceled && typeof recordPipelineCrash === 'function') {
        try {
          recordPipelineCrash({
            dir: crashDir,
            error: result.error,
            stage: result.stage || '',
            workDir: spec.workDir,
            draftName: typeof draftNameOf === 'function' ? draftNameOf() : '',
            stderrTail: result.stderrTail,
          });
        } catch {
          // 永不阻断产线结算
        }
      }
      return result;
    };
    try {
      fs.writeFileSync(specPath, JSON.stringify(spec, null, 2), 'utf-8');
    } catch (error) {
      return settle({ ok: false, error: `写 spec.json 失败: ${messageOf(error)}`, stage: 'prepare' });
    }

    // ---- e. 跑产线子进程 ----
    const proc = await runPipelineProcess({
      command: currentPyPath(),
      args: [scriptPath, '--spec', specPath, '--work', spec.workDir],
      // cwd 不能是 workDir 本身:产线启动时会整目录重建 workDir,
      // Windows 下进程自己的 cwd 会锁住该目录,rmtree 必报 WinError 32
      cwd: path.dirname(spec.workDir),
      env: childEnv,
      signal,
      onLog: log ? ({ stream, chunk }) => (stream === 'stderr' ? log.writeStderr(chunk) : log.writeStdout(chunk)) : undefined,
      onEvent: (payload) => {
        const event = projectProgressEvent(
          { ...payload, task: 'pipeline', pipelineTask: payload.stage || payload.task },
          { kind: 'pipeline', taskId: job ? job.id : '', projectId: currentProjectId() },
        );
        if (jobs && job) {
          job = jobs.update(job, jobPatchFromEvent(event, { nextStage: nextPipelineStage(event.stage) }));
        }
        if (typeof onProgress === 'function') {
          // 兼容旧渲染层:保留 pipelineTask(压平前的 python 阶段名),新增 stage/taskId 等增量字段
          onProgress({ ...event, pipelineTask: event.stage || String(payload.task || ''), jobId: job ? job.id : '' });
        }
      },
    });
    if (proc.callbackError) {
      serviceWarnings.push(`进度回调异常(任务未受影响): ${messageOf(proc.callbackError)}`);
    }

    // ---- f. 读 result.json:取消优先,缺失/坏 JSON 按任务书折错 ----
    if (proc.canceled) {
      return settle({
        ok: false,
        canceled: true,
        error: '产线已被取消',
        stderrTail: proc.stderrTail || '',
        workDir: spec.workDir,
        specPath,
      });
    }
    let result = null;
    try {
      result = JSON.parse(fs.readFileSync(path.join(spec.workDir, 'result.json'), 'utf-8'));
    } catch {
      result = null;
    }
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      const spawnNote = proc.error ? `(${proc.error})` : '';
      return settle({
        ok: false,
        error: `产线未写出 result.json${spawnNote}`,
        stderrTail: proc.stderrTail || '',
        workDir: spec.workDir,
        specPath,
      });
    }

    // ---- g. 原样返回(Python 是事实源),契约不过只加 warning ----
    const finalResult = { ...result, workDir: spec.workDir, specPath };
    const contractCheck = validateResult(result);
    if (!contractCheck.ok) {
      serviceWarnings.push(`result.json 契约校验未过(原样返回): ${contractCheck.errors.join('; ')}`);
    }
    if (serviceWarnings.length) {
      finalResult.warnings = [
        ...serviceWarnings,
        ...(Array.isArray(result.warnings) ? result.warnings : []),
      ];
    }
    return settle(finalResult);
  };

  const run = async (rawSpec, options = {}) => {
    try {
      // 密钥只在本次子进程的 env 里注入，用完即弃；不写全局 process.env，也不会被其他子进程继承
      const childEnv = { ...process.env };
      const llmKey = options && typeof options.llmKey === 'string' ? options.llmKey.trim() : '';
      if (llmKey) childEnv.MUXI_LLM_API_KEY = llmKey;
      else delete childEnv.MUXI_LLM_API_KEY;

      // ---- 补齐缺省(在 contract 校验前做,让片尾/草稿目录能用配置兜底;此段无 IO 副作用) ----
      let effective;
      const serviceWarnings = [];
      try {
        const source = rawSpec && typeof rawSpec === 'object' && !Array.isArray(rawSpec) ? rawSpec : {};
        const ffmpegPaths =
          typeof getFfmpegPaths === 'function' ? getFfmpegPaths() || {} : {};
        const ffmpegPath = nonEmptyString(ffmpegPaths.ffmpegPath) ? ffmpegPaths.ffmpegPath : '';
        const ffprobePath = nonEmptyString(ffmpegPaths.ffprobePath) ? ffmpegPaths.ffprobePath : '';
        if (!ffmpegPath) serviceWarnings.push('未找到 ffmpeg');
        if (!ffprobePath) serviceWarnings.push('未找到 ffprobe');

        const defaultDirs =
          typeof getDefaultDirs === 'function' ? getDefaultDirs() || {} : {};
        const workDir = nonEmptyString(source.workDir)
          ? source.workDir
          : path.join(String(workRoot || ''), `pipeline-${sanitizeJobId(source.jobId)}`);
        // templateVideo(T20):spec 缺省/空白才从 config 回填(空串 = 无模板);
        // 显式给了坏值(如非字符串)原样保留,让 contract 校验报错,不静默吞掉
        const configTemplateVideo =
          typeof getTemplateVideo === 'function' ? String(getTemplateVideo() || '') : '';
        const hasExplicitTemplate =
          source.templateVideo !== undefined &&
          source.templateVideo !== null &&
          String(source.templateVideo).trim() !== '';
        const templateVideo = hasExplicitTemplate ? source.templateVideo : configTemplateVideo;
        effective = {
          ...source,
          templateVideo,
          ffmpegPath,
          ffprobePath,
          workDir,
          draftOutputDir: nonEmptyString(source.draftOutputDir)
            ? source.draftOutputDir
            : String(defaultDirs.draftOutput || ''),
          endingDir: nonEmptyString(source.endingDir) ? source.endingDir : String(defaultDirs.endingRoot || ''),
        };
        // U1 参数中心:projectConfig 作为运行选项注入 spec(不占 IPC 白名单字段),
        // 随 spec.json 落盘后由产线回写 <workDir>/project.json;坏值交给 contract 校验
        if (
          options &&
          options.projectConfig &&
          typeof options.projectConfig === 'object' &&
          !Array.isArray(options.projectConfig)
        ) {
          effective.projectConfig = options.projectConfig;
        }
        // 工程工作区:主进程注入的只读来源,产线从中取已确认的识别结果/台词表/旁白;
        // 产线不会写这个目录(那是工程数据,不是一次性产线工作区)
        if (options && nonEmptyString(options.projectWorkDir)) {
          effective.projectWorkDir = options.projectWorkDir;
        }
      } catch (error) {
        return { ok: false, error: `准备 spec 失败: ${messageOf(error)}`, stage: 'prepare' };
      }

      // ---- a. 契约校验(不过不 spawn,也不占队列位) ----
      const validation = validateSpec(effective);
      if (!validation.ok) {
        return { ok: false, error: validation.errors.join('; '), stage: 'contract' };
      }
      const spec = validation.spec;
      const specPath = path.join(spec.workDir, 'spec.json');

      // ---- b. 单实例锁:注入了共享队列就走队列(排队 promise 保持 pending,P7/P8);
      //      未注入(部分测试/兜底)维持内部单实例锁,行为与旧版一致 ----
      if (taskQueue) {
        // Job 先落盘(queued):等队列期间界面已能显示「排队中」,不靠猜
        const job = openJob(spec);
        const result = await taskQueue.enqueue('pipeline', (signal) =>
          execute(spec, specPath, childEnv, serviceWarnings, signal, job));
        settleJob(job, result);
        return result;
      }
      if (controller) {
        return { ok: false, error: '已有产线任务在跑', stage: 'busy' };
      }
      controller = new AbortController();
      const job = openJob(spec);
      try {
        const result = await execute(spec, specPath, childEnv, serviceWarnings, controller.signal, job);
        settleJob(job, result);
        return result;
      } finally {
        // ---- 释放单实例锁(成功/失败/异常都要释放) ----
        controller = null;
      }
    } catch (error) {
      // 理论上到不了这里(内层已兜),保险丝:任何漏网异常也不许 reject
      return { ok: false, error: `产线服务异常: ${messageOf(error)}` };
    }
  };

  return { run, cancel, isRunning };
};

module.exports = {
  createPipelineService,
  resolvePythonPath,
  RUN_PIPELINE_SCRIPT,
};
