'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { collectArtifacts } = require('../artifacts.cjs');
const { collectSnapshots } = require('../snapshots.cjs');
const { inspectDraftsRoot, defaultDraftsRoot } = require('../draft-inspect.cjs');
const { computePreflight, probeEndings } = require('../preflight.cjs');
const { detectFfmpeg, checkDirectory } = require('../media.cjs');
const envcheck = require('../envcheck.cjs');
const envfix = require('../envfix.cjs');
const { buildSpecOverrides, normalizeProjectConfig } = require('../project-config.cjs');

/**
 * 渲染层允许传进产线的字段白名单。
 * workDir 绝不放行：产线启动时会 shutil.rmtree(work)，任意路径会造成任意目录删除；
 * 未知字段（含可能的 API Key）也不落 spec.json。参数中心覆盖项由主进程单独注入。
 */
const IPC_SPEC_FIELDS = [
  'jobId', 'draftName', 'materialDir', 'endingDir', 'draftOutputDir',
  'timelineCount', 'minTotal', 'maxTotal', 'orientation',
  'templateVideo', 'head_template', 'tail_template', 'video_speed', 'legacySplit',
  'head_templates', 'tail_templates',
  'renderMp4', 'mp4OutDir',
  // 阶段 3 勾选组合:渲染层拥有的勾选数据,contract.cjs 校验形状,产线按其 start/end 出片
  'combos',
];

const pickSpecFields = (payload) => {
  const out = {};
  for (const field of IPC_SPEC_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(payload, field)) out[field] = payload[field];
  }
  return out;
};

/**
 * @param {{
 *   ipcMain: Pick<import('electron').IpcMain, 'handle'>,
 *   getStore: () => { get: () => any },
 *   resolveWorkDir: () => string, // workDir/pipeline/current 兜底推导
 *   resolveWorkDir: () => string,
 *   repoRoot: string, // 打包态 repo 根(envcheck / statfs 用)
 *   repoRoot: string,
 *   // main.cjs 构造好的产线服务实例
 *   pipelineService: { run: (spec: any) => any, cancel: () => any },
 *   setCurrentSender: (sender: any) => void, // pipeline-run 前记下 sender,供 onProgress 发进度
 *   setCurrentSender: (sender: any) => void,
 *   readLlmKey: () => string,
 * }} deps
 */
const registerPipelineRoutes = ({
  ipcMain, getStore, resolveWorkDir, repoRoot, pipelineService,
  setCurrentSender, readLlmKey,
}) => {
  const workDirOf = resolveWorkDir;

  /** 检测参数统一从配置取,和设置页看到的一致(渲染层可再覆盖) */
  const envOptions = () => {
    const config = getStore().get() || {};
    const paths = config.paths || {};
    const ffmpeg = config.ffmpeg || {};
    return {
      ffmpegPath: ffmpeg.ffmpegPath || '',
      ffprobePath: ffmpeg.ffprobePath || '',
      pythonPath: (config.pipeline && config.pipeline.pythonPath) || '',
      materialDir: paths.materialRoot || '',
      endingDir: paths.endingRoot || '',
      draftDir: paths.draftOutput || '',
      repoRoot,
    };
  };

  /** 能自动修的阻塞项静默修一轮；修完只重检一次，不再反复弹给用户 */
  const autoHeal = async (initialReport) => {
    const fixable = envcheck.getBlockingFailures(initialReport)
      .filter((check) => check.fix && check.fix.kind === 'auto');
    if (!fixable.length) return initialReport;
    let changed = false;
    for (const check of fixable) {
      // 每项重取配置：前一项的修复可能改了 ffmpeg/python 路径
      const result = envfix.applyFix({
        checkId: check.id, check, opts: envOptions(), store: getStore(), repoRoot,
      });
      if (result.ok) changed = true;
    }
    if (!changed) return initialReport;
    envcheck.envProvider.invalidate();
    return envcheck.envProvider.get(envOptions());
  };

  ipcMain.handle('desktop:pipeline-run', async (event, payload) => {
    setCurrentSender(event.sender);
    const spec = payload && typeof payload === 'object' ? payload : {};
    const allowUnready = spec.allowUnready === true;
    let advisoryWarnings = [];
    // 闸门只读共享缓存且只拦「真跑不了」的项；剪映未装/版本/磁盘等只提醒不拦。
    if (!allowUnready) {
      let report = await envcheck.envProvider.get(envOptions());
      report = await autoHeal(report);
      const blocking = envcheck.getBlockingFailures(report);
      if (blocking.length) {
        return {
          ok: false,
          stage: 'env',
          gate: 'env',
          error: `运行环境还没就绪: ${blocking.map((check) => check.label).join('、')}`,
          envReport: report,
        };
      }
      advisoryWarnings = envcheck.getAdvisoryFailures(report)
        .map((check) => `${check.label}：${check.detail || '不影响生成'}`);
    }
    // 参数中心是唯一来源：同名参数以设置为准，表单只提供路径/剧名等工程字段
    const overrides = buildSpecOverrides(getStore().get().project || {});
    // U1 参数中心:workDir 每次运行都是新目录且产线启动即清空,配置必须随运行下发,
    // 由产线在清空后回写 <workDir>/project.json 供 llm_hooks/combo_planner 读取
    const projectConfig = normalizeProjectConfig(getStore().get().project || {});
    // Key 只在本次 spawn 的 env 里注入，不写全局 process.env / spec.json / 日志 / 快照
    const llmKey = readLlmKey();
    // 工程工作区由主进程注入(与 workDir 同级信任):产线从中取用户已确认的
    // 识别结果/台词表/旁白,保证「预览=产物」同源。渲染层传值不生效。
    const result = await pipelineService.run(
      { ...pickSpecFields(spec), ...overrides },
      { llmKey, projectConfig, projectWorkDir: workDirOf() },
    );
    if (!advisoryWarnings.length || !result || typeof result !== 'object') return result;
    return {
      ...result,
      warnings: [...advisoryWarnings, ...(Array.isArray(result.warnings) ? result.warnings : [])],
    };
  });

  ipcMain.handle('desktop:pipeline-cancel', () => pipelineService.cancel());

  // 产线产物汇总(T9):读 config.pipeline.lastWorkDir 下的 plan/offsets/subs/spec/result
  ipcMain.handle('desktop:pipeline-artifacts', () => {
    const lastWorkDir = getStore().get().pipeline?.lastWorkDir;
    if (!lastWorkDir) {
      return { ok: false, error: '尚未运行产线' };
    }
    return collectArtifacts(lastWorkDir);
  });

  // 明文快照列表(S2):列 workDir/snapshot/ 下真实落盘的草稿快照与 plan.tsv,无产物 → {ok:false, reason}
  ipcMain.handle('desktop:pipeline-snapshots', () => collectSnapshots(workDirOf()));

  // 预检真算(T15):素材 7 项 + 编排 3 项全部从产线产物实算,无演示数据。
  // 数据收集在这里,纯算在 lib/preflight.cjs(computePreflight 缺数据折 warn/fail 不抛)。
  ipcMain.handle('desktop:pipeline-preflight', async () => {
    const config = getStore().get();
    const paths = config.paths || {};
    const lastWorkDir = config.pipeline?.lastWorkDir;
    const artifacts = lastWorkDir
      ? collectArtifacts(lastWorkDir)
      : { ok: false, error: '尚未运行产线' };

    // coverage.json(T11 落盘):缺文件/坏 JSON/非对象 → null,预检该项降级「数据缺失」
    let coverage = null;
    if (lastWorkDir) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(lastWorkDir, 'coverage.json'), 'utf-8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) coverage = parsed;
      } catch {
        coverage = null;
      }
    }

    const ffStatus = detectFfmpeg(config);

    // 模板视频(T20):config.template.video 选了模板且文件真实存在才传,
    // 预检才输出第 11 项 template-video(探 pix_fmt 判 alpha);没选/文件没了 → 不出现该项
    const configuredTemplate = config.template?.video;
    const templateVideo =
      typeof configuredTemplate === 'string' &&
      configuredTemplate.trim() !== '' &&
      fs.existsSync(configuredTemplate.trim())
        ? configuredTemplate.trim()
        : '';

    // 片尾探测:endingRoot 存在才探 1..12.mp4,断号即止(与产线 probe_tail_durations 同口径)
    const endingProbes = await probeEndings(paths.endingRoot || '', ffStatus.ffprobe.path || '');

    // 环境位:草稿目录可写(自定义 draftOutput 优先,否则剪映默认根)+ 磁盘余量(repoRoot 所在盘)
    const defaultDraftRoot = path.join(
      os.homedir(),
      'AppData',
      'Local',
      'JianyingPro',
      'User Data',
      'Projects',
      'com.lveditor.draft',
    );
    const draftTarget = paths.draftOutput || defaultDraftRoot;
    const draftCheck = checkDirectory(draftTarget, { writable: true });
    let disk = null;
    try {
      const stats = fs.statfsSync(repoRoot);
      const freeGb = (Number(stats.bavail) * Number(stats.bsize)) / 1024 ** 3;
      if (Number.isFinite(freeGb) && freeGb >= 0) disk = { freeGb };
    } catch {
      disk = null; // statfs 不可用 → 预检该项「数据缺失」
    }

    return computePreflight({
      artifacts,
      coverage,
      endingProbes,
      envBits: {
        draftWritable: { ok: draftCheck.ok, error: draftCheck.error || '', dir: draftTarget },
        disk,
      },
      ffprobePath: ffStatus.ffprobe.path || '',
      templateVideo,
    });
  });

  // 检测参数只从配置取（渲染层不许覆盖 ffmpeg/python 路径）；
  // 默认读共享缓存秒回，只有用户主动点「重新检测」传 force 才真跑一遍。
  ipcMain.handle('desktop:env-check', (_event, opts) =>
    envcheck.envProvider.get(envOptions(), Boolean(opts && opts.force === true)),
  );

  // 一键修复(环境自愈):只做安全动作(建目录 / 改回自带路径),其余回指引;
  // 修完顺手重跑一次检测,渲染层拿到的 envReport 就是最新事实。
  ipcMain.handle('desktop:env-fix', async (_event, payload) => {
    const input = payload && typeof payload === 'object' ? payload : {};
    const checkId = typeof input.checkId === 'string' ? input.checkId.trim() : '';
    if (!checkId) return { ok: false, message: '缺少检测项,先重新检测' };
    const opts = { ...envOptions(), repoRoot };
    const before = await envcheck.envProvider.get(opts);
    const check = before.checks.find((item) => item.id === checkId);
    const result = envfix.applyFix({ checkId, check, opts, store: getStore(), repoRoot });
    // 修复成功后才复检一次；失败直接回缓存报告，不做无意义的全量重跑
    const envReport = result.ok ? await envcheck.envProvider.get(envOptions(), true) : before;
    return { ...result, checkId, envReport };
  });

  // 草稿检查(只读):root 缺省时自动探测剪映默认草稿根;lib 只 stat/readdir/read,不写盘
  ipcMain.handle('desktop:draft-inspect', (_event, root) =>
    inspectDraftsRoot(
      typeof root === 'string' && root.trim() !== '' ? root.trim() : defaultDraftsRoot() || '',
    ),
  );
};

module.exports = { registerPipelineRoutes };
