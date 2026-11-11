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
const { buildSpecOverrides } = require('../project-config.cjs');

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

  ipcMain.handle('desktop:pipeline-run', (event, spec) => {
    setCurrentSender(event.sender);
    // 参数中心是唯一来源：同名参数以设置为准，表单只提供路径/剧名等工程字段
    const overrides = buildSpecOverrides(getStore().get().project || {});
    // Key 只在本进程内存注入 spawn env，不写 spec.json / project.json / 日志 / 快照
    const key = readLlmKey();
    if (key) process.env.MUXI_LLM_API_KEY = key;
    return pipelineService.run({ ...(spec || {}), ...overrides });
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

  ipcMain.handle('desktop:env-check', (_event, opts) =>
    envcheck.checkEnvironment({
      ...(opts && typeof opts === 'object' ? opts : {}),
      repoRoot,
    }),
  );

  // 草稿检查(只读):root 缺省时自动探测剪映默认草稿根;lib 只 stat/readdir/read,不写盘
  ipcMain.handle('desktop:draft-inspect', (_event, root) =>
    inspectDraftsRoot(
      typeof root === 'string' && root.trim() !== '' ? root.trim() : defaultDraftsRoot() || '',
    ),
  );
};

module.exports = { registerPipelineRoutes };
