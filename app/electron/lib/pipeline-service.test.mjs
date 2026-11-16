import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createPipelineService, resolvePythonPath, RUN_PIPELINE_SCRIPT } from './pipeline-service.cjs';

const require = createRequire(import.meta.url);

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// 夹具:tmp workRoot + fake 产线脚本(node 顶替 python,脚本路径可注入)
// ---------------------------------------------------------------------------

/** 产线成功脚本:从 argv 取 --work,写一份契约合法的 result.json,打一条 PROGRESS,退出 0 */
const SUCCESS_SCRIPT = [
  'const fs = require("node:fs");',
  'const path = require("node:path");',
  'const i = process.argv.indexOf("--work");',
  'const work = process.argv[i + 1];',
  'console.log(\'PROGRESS {"task":"ocr","phase":"done","percent":100}\');',
  'fs.writeFileSync(path.join(work, "result.json"), JSON.stringify({ ok: true, draftPath: "X", planTsv: "P", timelines: 2 }), "utf-8");',
].join('\n');

/** 契约不合法的 result.json(缺 draftPath/planTsv/timelines) */
const BAD_RESULT_SCRIPT = SUCCESS_SCRIPT.replace(
  'JSON.stringify({ ok: true, draftPath: "X", planTsv: "P", timelines: 2 })',
  'JSON.stringify({ ok: true })',
);

/** 打两条 PROGRESS 后退出,不写 result.json */
const TWO_EVENTS_SCRIPT = [
  'console.log(\'PROGRESS {"task":"probe","phase":"run","percent":10}\');',
  'console.log(\'PROGRESS {"task":"ocr","phase":"run","percent":50,"current":3,"total":10}\');',
].join('\n');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('createPipelineService(fake python = node)', () => {
  let tmpRoot;
  let workRoot;
  let dirs;
  let fakeScript;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-pipeline-'));
    workRoot = path.join(tmpRoot, 'runs');
    dirs = { draftOutput: path.join(tmpRoot, 'draft-out'), endingRoot: path.join(tmpRoot, 'endings') };
    fs.mkdirSync(workRoot, { recursive: true });
    fakeScript = '';
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  /** 把 fake 产线脚本内容写到 tmp 并返回路径(服务注入的是脚本路径,不是内容) */
  const writeScript = (content) => {
    fakeScript = path.join(tmpRoot, `fake-${Date.now()}-${Math.random().toString(36).slice(2)}.cjs`);
    fs.writeFileSync(fakeScript, content, 'utf-8');
    return fakeScript;
  };

  /** 造一个服务:onProgress 事件收进数组,选项可覆盖 */
  const makeService = (over = {}) => {
    const events = [];
    const service = createPipelineService({
      pythonPath: process.execPath,
      runPipelineScript: fakeScript,
      getFfmpegPaths: () => ({ ffmpegPath: 'E:/fake/ffmpeg.exe', ffprobePath: 'E:/fake/ffprobe.exe' }),
      getDefaultDirs: () => dirs,
      workRoot,
      onProgress: (payload) => events.push(payload),
      ...over,
    });
    return { service, events };
  };

  const validSpec = (over = {}) => ({
    jobId: 'job-1',
    draftName: '测试草稿',
    materialDir: 'E:/material',
    // endingDir / draftOutputDir 留空 → 由 service 用 getDefaultDirs 补
    ...over,
  });

  // -- 契约拒绝 ---------------------------------------------------------

  test('run: 非法 spec → ok false + stage contract,零进程零副作用', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service, events } = makeService();
    const result = await service.run({ draftName: '缺 jobId' });
    assert.equal(result.ok, false);
    assert.equal(result.stage, 'contract');
    assert.match(result.error, /spec\.jobId 缺失/);
    // 零进程:workRoot 下没有建任何 workDir,也没有回调事件
    assert.deepEqual(fs.readdirSync(workRoot), []);
    assert.equal(events.length, 0);
    assert.equal(service.isRunning(), false);
  });

  test('run: null / 数组 spec → 同样折成 contract 错误,不抛异常', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService();
    for (const bad of [null, undefined, [1, 2], 'spec']) {
      const result = await service.run(bad);
      assert.equal(result.ok, false, `spec=${String(bad)} 应失败`);
      assert.equal(result.stage, 'contract');
    }
  });

  // -- 单实例锁 ---------------------------------------------------------

  test('run: 任务在跑时第二次 run → busy;结束后锁释放可再跑', { timeout: 15000 }, async () => {
    writeScript('setTimeout(() => {}, 300);');
    const { service } = makeService();

    assert.equal(service.isRunning(), false);
    const first = service.run(validSpec());
    await sleep(80);
    assert.equal(service.isRunning(), true);

    const second = await service.run(validSpec());
    assert.equal(second.ok, false);
    assert.equal(second.stage, 'busy');
    assert.equal(second.error, '已有产线任务在跑');

    const firstResult = await first;
    assert.equal(firstResult.ok, false); // fake 脚本没写 result.json
    assert.equal(service.isRunning(), false);

    // 锁已释放:再跑一次不再是 busy
    const third = await service.run(validSpec());
    assert.notEqual(third.stage, 'busy');
  });

  // -- 成功路径 ---------------------------------------------------------

  test('run: fake 产线写合法 result.json → ok true + workDir/specPath 回填,spec.json 落盘', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service, events } = makeService();

    const result = await service.run(validSpec());
    assert.equal(result.ok, true);
    assert.equal(result.draftPath, 'X');
    assert.equal(result.planTsv, 'P');
    assert.equal(result.timelines, 2);

    const workDir = result.workDir;
    assert.equal(path.basename(workDir), 'pipeline-job-1');
    assert.equal(result.specPath, path.join(workDir, 'spec.json'));
    assert.ok(fs.existsSync(result.specPath));

    // spec.json:2 空格缩进、数值默认已补、ffmpeg 路径来自 getFfmpegPaths、目录来自 getDefaultDirs
    const raw = fs.readFileSync(result.specPath, 'utf-8');
    assert.ok(raw.includes('\n  "timelineCount": 20'), '数值默认应写入 spec.json');
    const specOnDisk = JSON.parse(raw);
    assert.equal(specOnDisk.ffmpegPath, 'E:/fake/ffmpeg.exe');
    assert.equal(specOnDisk.ffprobePath, 'E:/fake/ffprobe.exe');
    assert.equal(specOnDisk.draftOutputDir, dirs.draftOutput);
    assert.equal(specOnDisk.endingDir, dirs.endingRoot);
    assert.equal(specOnDisk.timelineCount, 20);
    assert.equal(specOnDisk.endingSegmentCount, 6);

    assert.equal(events.length, 1);
    assert.equal(events[0].task, 'pipeline');
    assert.equal(events[0].pipelineTask, 'ocr');
    // 干净路径:没有服务侧警告时,不该凭空造 warnings 字段
    assert.equal(result.warnings, undefined);
  });

  test('run: 显式 spec.workDir 优先于缺省目录', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService();
    const explicit = path.join(tmpRoot, 'my-work');
    const result = await service.run(validSpec({ workDir: explicit }));
    assert.equal(result.workDir, explicit);
    assert.ok(fs.existsSync(path.join(explicit, 'spec.json')));
    assert.ok(fs.existsSync(path.join(explicit, 'result.json')));
  });

  test('run: jobId 非法字符清洗;全被清掉时用时间戳兜底', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService();
    const result = await service.run(validSpec({ jobId: 'a/b:c#1' }));
    assert.equal(path.basename(result.workDir), 'pipeline-abc1'); // # / : 被清掉,字母数字保留

    const result2 = await service.run(validSpec({ jobId: '中文任务' }));
    assert.match(path.basename(result2.workDir), /^pipeline-\d+$/);
  });

  // -- result.json 缺失 / 契约不过 --------------------------------------

  test('run: fake 产线退出 0 但没写 result.json → ok false + 产线未写出 result.json', async () => {
    writeScript(TWO_EVENTS_SCRIPT);
    const { service } = makeService();
    const result = await service.run(validSpec());
    assert.equal(result.ok, false);
    assert.equal(result.error, '产线未写出 result.json');
    assert.equal(result.stderrTail, '');
    assert.ok(result.workDir);
  });

  test('run: result.json 契约不过 → 加 warning 但原样返回(Python 是事实源)', async () => {
    writeScript(BAD_RESULT_SCRIPT);
    const { service } = makeService();
    const result = await service.run(validSpec());
    assert.equal(result.ok, true); // 原样:python 说 ok 就是 ok
    assert.equal(result.draftPath, undefined); // 原样:缺的字段不补造
    assert.ok(Array.isArray(result.warnings));
    assert.match(result.warnings[0], /result\.json 契约校验未过/);
  });

  test('run: ffmpeg 路径取不到 → 传空串 + warnings 提示', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService({
      getFfmpegPaths: () => ({ ffmpegPath: '', ffprobePath: '' }),
    });
    const result = await service.run(validSpec());
    assert.equal(result.ok, true);
    assert.deepEqual(result.warnings, ['未找到 ffmpeg', '未找到 ffprobe']);
    const specOnDisk = JSON.parse(fs.readFileSync(result.specPath, 'utf-8'));
    assert.equal(specOnDisk.ffmpegPath, '');
    assert.equal(specOnDisk.ffprobePath, '');
  });

  // -- templateVideo 缺省回填(T20:渲染层只存 config,主进程经 getTemplateVideo 注入 spec) --

  test('run: spec.templateVideo 缺省 → 从 getTemplateVideo(fake config)回填进 spec.json', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService({ getTemplateVideo: () => 'E:/fake/template.mp4' });
    const result = await service.run(validSpec({ jobId: 'tv-backfill' }));
    assert.equal(result.ok, true);
    const specOnDisk = JSON.parse(fs.readFileSync(result.specPath, 'utf-8'));
    assert.equal(specOnDisk.templateVideo, 'E:/fake/template.mp4');
  });

  test('run: spec 显式给了 templateVideo → 不被 config 覆盖;config 未选模板 → 回填空串', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service: explicit } = makeService({ getTemplateVideo: () => 'E:/fake/config-tpl.mp4' });
    const r1 = await explicit.run(validSpec({ jobId: 'tv-explicit', templateVideo: 'E:/fake/explicit.mp4' }));
    assert.equal(r1.ok, true);
    assert.equal(JSON.parse(fs.readFileSync(r1.specPath, 'utf-8')).templateVideo, 'E:/fake/explicit.mp4');

    const { service: none } = makeService({ getTemplateVideo: () => '' });
    const r2 = await none.run(validSpec({ jobId: 'tv-none' }));
    assert.equal(r2.ok, true);
    assert.equal(JSON.parse(fs.readFileSync(r2.specPath, 'utf-8')).templateVideo, '');
  });

  test('run: options.projectConfig → 注入 spec.json,随运行下发给产线(U1 参数中心)', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService();
    const projectConfig = { llmModel: 'glm-5.3-flash', minTotal: 150, maxTotal: 300 };
    const result = await service.run(validSpec({ jobId: 'cfg-run' }), { llmKey: 'k', projectConfig });
    assert.equal(result.ok, true, result.error);
    const specOnDisk = JSON.parse(fs.readFileSync(result.specPath, 'utf-8'));
    assert.deepEqual(specOnDisk.projectConfig, projectConfig);
  });

  test('run: options.projectConfig 坏值 → 忽略不注入;spec 字段坏值 → contract 拒绝', async () => {
    writeScript(SUCCESS_SCRIPT);
    // options 里的坏值是编程错误,静默忽略:不注入、不报错
    const { service } = makeService();
    const ignored = await service.run(validSpec({ jobId: 'cfg-opt' }), { projectConfig: 'oops' });
    assert.equal(ignored.ok, true);
    assert.equal(JSON.parse(fs.readFileSync(ignored.specPath, 'utf-8')).projectConfig, undefined);
    // spec 字段里的坏值(非 IPC 通道,防直连/CLI 误用)交给 contract 拒绝
    const { service: direct } = makeService();
    const rejected = await direct.run(validSpec({ jobId: 'cfg-bad', projectConfig: [] }));
    assert.equal(rejected.ok, false);
    assert.equal(rejected.stage, 'contract');
    assert.ok(rejected.error.includes('projectConfig'));
  });

  test('run: options.projectWorkDir → 注入 spec.json(工程工作区随运行下发)', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService();
    const projectWorkDir = path.join(tmpRoot, 'projects', 'proj-1');
    const result = await service.run(validSpec({ jobId: 'pwd-run' }), { projectWorkDir });
    assert.equal(result.ok, true, result.error);
    const specOnDisk = JSON.parse(fs.readFileSync(result.specPath, 'utf-8'));
    assert.equal(specOnDisk.projectWorkDir, projectWorkDir);
  });

  test('run: options.projectWorkDir 坏值 → 忽略;spec.projectWorkDir 非字符串 → contract 拒绝', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService();
    const ignored = await service.run(validSpec({ jobId: 'pwd-opt' }), { projectWorkDir: 12345 });
    assert.equal(ignored.ok, true);
    assert.equal(JSON.parse(fs.readFileSync(ignored.specPath, 'utf-8')).projectWorkDir, undefined);

    const { service: direct } = makeService();
    const rejected = await direct.run(validSpec({ jobId: 'pwd-bad', projectWorkDir: 42 }));
    assert.equal(rejected.ok, false);
    assert.equal(rejected.stage, 'contract');
    assert.ok(rejected.error.includes('projectWorkDir'));
  });

  test('run: spec.combos 合法 → 原样落 spec.json;缺字段/倒置时长 → contract 拒绝', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService();
    const combos = [
      { no: 1, startMs: 12000, endMs: 96000, startEpisode: 1, endEpisode: 1 },
      { no: 2, startMs: 64000, endMs: 150000 },
    ];
    const result = await service.run(validSpec({ jobId: 'combo-ok', combos }));
    assert.equal(result.ok, true, result.error);
    const specOnDisk = JSON.parse(fs.readFileSync(result.specPath, 'utf-8'));
    assert.deepEqual(specOnDisk.combos, combos);

    const { service: bad } = makeService();
    const inverted = await bad.run(
      validSpec({ jobId: 'combo-bad', combos: [{ no: 1, startMs: 5000, endMs: 4000 }] }),
    );
    assert.equal(inverted.ok, false);
    assert.equal(inverted.stage, 'contract');
    assert.ok(inverted.error.includes('combos'));

    const missing = await bad.run(
      validSpec({ jobId: 'combo-missing', combos: [{ no: 1, startMs: 1000 }] }),
    );
    assert.equal(missing.ok, false);
    assert.ok(missing.error.includes('combos'));
  });

  // -- 进度转发 ---------------------------------------------------------

  test('run: 两条 PROGRESS → onProgress 收到 2 个 task=pipeline 事件,pipelineTask 保留原 task', { timeout: 15000 }, async () => {
    writeScript(TWO_EVENTS_SCRIPT);
    const { service, events } = makeService();
    await service.run(validSpec());
    assert.deepEqual(
      events.map((e) => ({ task: e.task, pipelineTask: e.pipelineTask, percent: e.percent })),
      [
        { task: 'pipeline', pipelineTask: 'probe', percent: 10 },
        { task: 'pipeline', pipelineTask: 'ocr', percent: 50 },
      ],
    );
  });

  test('run: onProgress 回调抛异常 → 任务照常结算(pyrunner 已防护)', { timeout: 15000 }, async () => {
    writeScript(TWO_EVENTS_SCRIPT);
    const { service } = makeService({
      onProgress: () => {
        throw new Error('sender 没了');
      },
    });
    const result = await service.run(validSpec());
    assert.equal(result.ok, false); // result.json 缺失
    assert.equal(result.error, '产线未写出 result.json');
  });

  // -- 取消 -------------------------------------------------------------

  test('cancel: 没任务时返回 false;跑长任务中途 cancel → 结果 canceled true', { timeout: 20000 }, async () => {
    writeScript('setTimeout(() => {}, 30000);');
    const { service } = makeService();

    assert.equal(service.cancel(), false);

    const running = service.run(validSpec());
    await sleep(200);
    assert.equal(service.isRunning(), true);
    assert.equal(service.cancel(), true);

    const result = await running;
    assert.equal(result.ok, false);
    assert.equal(result.canceled, true);
    assert.equal(service.isRunning(), false);
    // 取消后再 cancel → false
    assert.equal(service.cancel(), false);
  });

  // -- 文件 IO 异常折算(不许 reject) -----------------------------------

  test('run: workDir 落在文件里建不出来 → ok false + stage prepare,锁释放', { timeout: 15000 }, async () => {
    writeScript(SUCCESS_SCRIPT);
    const blocker = path.join(tmpRoot, 'blocker-file');
    fs.writeFileSync(blocker, '占位', 'utf-8');
    const { service } = makeService();

    const result = await service.run(validSpec({ workDir: path.join(blocker, 'nested') }));
    assert.equal(result.ok, false);
    assert.equal(result.stage, 'prepare');
    assert.match(result.error, /建 workDir 失败|写 spec\.json 失败/);
    assert.equal(service.isRunning(), false);
  });

  test('run: getFfmpegPaths 抛异常 → 折成 ok false,不 reject', async () => {
    writeScript(SUCCESS_SCRIPT);
    const { service } = makeService({
      getFfmpegPaths: () => {
        throw new Error('boom');
      },
    });
    const result = await service.run(validSpec());
    assert.equal(result.ok, false);
    assert.match(result.error, /boom/);
  });

  // -- repoRoot 注入(T23 打包化:main.cjs 是唯一知道打包态的地方,工厂经 opts.repoRoot 收仓库根) --

  test('repoRoot 注入 → 默认脚本路径取 <repoRoot>/skills/muxi-pipeline/run_pipeline.py', { timeout: 15000 }, async () => {
    // 在 tmp 下搭出 extraResources 布局:skills/muxi-pipeline/run_pipeline.py。
    // fake 脚本内容是 node 代码,pythonPath 注入 process.execPath 即可直接跑;
    // result.draftPath 回填脚本自己的 argv[1] → 证明确实是从 repoRoot 布局里跑的脚本。
    const scriptDir = path.join(tmpRoot, 'skills', 'muxi-pipeline');
    fs.mkdirSync(scriptDir, { recursive: true });
    const scriptPath = path.join(scriptDir, 'run_pipeline.py');
    fs.writeFileSync(
      scriptPath,
      [
        'const fs = require("node:fs");',
        'const path = require("node:path");',
        'const i = process.argv.indexOf("--work");',
        'const work = process.argv[i + 1];',
        'fs.writeFileSync(path.join(work, "result.json"),',
        '  JSON.stringify({ ok: true, draftPath: process.argv[1], planTsv: "P", timelines: 2 }), "utf-8");',
      ].join('\n'),
      'utf-8',
    );

    // 不传 runPipelineScript(空串视为未注入)→ 走 repoRoot 推导
    const { service } = makeService({ repoRoot: tmpRoot, runPipelineScript: '' });
    const result = await service.run(validSpec({ jobId: 'repo-root' }));
    assert.equal(result.ok, true);
    assert.equal(result.draftPath, scriptPath);
  });
});

// ---------------------------------------------------------------------------
// resolvePythonPath 三分支
// ---------------------------------------------------------------------------

describe('resolvePythonPath', () => {
  let tmpRoot;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-pyresolve-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  test('config 显式给了路径 → 原样优先', () => {
    const result = resolvePythonPath({ configPythonPath: 'D:/py311/python.exe', repoRoot: tmpRoot });
    assert.equal(result, 'D:/py311/python.exe');
  });

  test('无 config 时 venv python.exe 存在 → 用 venv', () => {
    const venvPython = path.join(tmpRoot, 'tools', 'pyenv', '.venv', 'Scripts', 'python.exe');
    fs.mkdirSync(path.dirname(venvPython), { recursive: true });
    fs.writeFileSync(venvPython, 'fake', 'utf-8');
    const result = resolvePythonPath({ configPythonPath: '', repoRoot: tmpRoot });
    assert.equal(result, venvPython);
  });

  test('config 为空白串视为未给;啥都没有 → PATH 的 python', () => {
    assert.equal(resolvePythonPath({ configPythonPath: '   ', repoRoot: tmpRoot }), 'python');
    assert.equal(resolvePythonPath({ repoRoot: tmpRoot }), 'python');
  });
});

// ---------------------------------------------------------------------------
// run_pipeline.py 真实路径解析
// ---------------------------------------------------------------------------

test('RUN_PIPELINE_SCRIPT: 从 lib 向上三级进 skills,文件真实存在', () => {
  const expected = path.resolve(LIB_DIR, '..', '..', '..', 'skills', 'muxi-pipeline', 'run_pipeline.py');
  assert.equal(RUN_PIPELINE_SCRIPT, expected);
  assert.ok(fs.existsSync(RUN_PIPELINE_SCRIPT), `产线脚本应存在: ${RUN_PIPELINE_SCRIPT}`);
});

// ---------------------------------------------------------------------------
// persistState:产线结算持久化注入点(凡 workDir 已建,成功/失败/取消都交出状态;
// 服务本身不碰 config 模块,由 main.cjs 接线)
// ---------------------------------------------------------------------------

describe('persistState(产线结果持久化注入点)', () => {
  let tmpRoot;
  let workRoot;
  let fakeScript;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-persist-'));
    workRoot = path.join(tmpRoot, 'runs');
    fs.mkdirSync(workRoot, { recursive: true });
    fakeScript = '';
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  const writeScript = (content) => {
    fakeScript = path.join(tmpRoot, 'fake-persist.cjs');
    fs.writeFileSync(fakeScript, content, 'utf-8');
    return fakeScript;
  };

  const makeService = (over = {}) =>
    createPipelineService({
      pythonPath: process.execPath,
      runPipelineScript: fakeScript,
      getFfmpegPaths: () => ({ ffmpegPath: 'E:/fake/ffmpeg.exe', ffprobePath: 'E:/fake/ffprobe.exe' }),
      getDefaultDirs: () => ({ draftOutput: path.join(tmpRoot, 'drafts'), endingRoot: path.join(tmpRoot, 'endings') }),
      workRoot,
      ...over,
    });

  const validSpec = (over = {}) => ({
    jobId: 'persist-1',
    draftName: '测试草稿',
    materialDir: 'E:/material',
    ...over,
  });

  test('run 成功 → persistState 收到 lastWorkDir / ok:true 的 lastResult / ISO finishedAt', { timeout: 15000 }, async () => {
    writeScript(SUCCESS_SCRIPT);
    const states = [];
    const service = makeService({ persistState: (state) => states.push(state) });
    const result = await service.run(validSpec());
    assert.equal(result.ok, true);
    assert.equal(states.length, 1);
    assert.equal(states[0].lastWorkDir, result.workDir);
    assert.equal(states[0].lastResult.ok, true);
    assert.equal(states[0].lastResult.draftPath, 'X');
    assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(states[0].finishedAt), `finishedAt 应是 ISO:${states[0].finishedAt}`);
    assert.ok(!Number.isNaN(Date.parse(states[0].finishedAt)));
  });

  test('run 失败(fake 脚本没写 result.json)→ 同样落盘,lastResult.ok false', { timeout: 15000 }, async () => {
    writeScript(TWO_EVENTS_SCRIPT);
    const states = [];
    const service = makeService({ persistState: (state) => states.push(state) });
    const result = await service.run(validSpec());
    assert.equal(result.ok, false);
    assert.equal(states.length, 1);
    assert.equal(states[0].lastWorkDir, result.workDir);
    assert.equal(states[0].lastResult.ok, false);
    assert.equal(states[0].lastResult.error, '产线未写出 result.json');
  });

  test('契约失败(workDir 未建)→ 不调 persistState', async () => {
    writeScript(SUCCESS_SCRIPT);
    const states = [];
    const service = makeService({ persistState: (state) => states.push(state) });
    const result = await service.run({ draftName: '缺 jobId' });
    assert.equal(result.ok, false);
    assert.equal(result.stage, 'contract');
    assert.deepEqual(states, []);
  });

  test('没传 persistState → 照常跑完;persistState 抛异常 → 折掉,结果不受影响', { timeout: 15000 }, async () => {
    writeScript(SUCCESS_SCRIPT);
    const service = makeService();
    const result = await service.run(validSpec());
    assert.equal(result.ok, true);

    const throwing = makeService({
      persistState: () => {
        throw new Error('config 写盘炸了');
      },
    });
    const result2 = await throwing.run(validSpec({ jobId: 'persist-2' }));
    assert.equal(result2.ok, true);
    assert.equal(result2.workDir, path.join(workRoot, 'pipeline-persist-2'));
  });

  // -- W6.3 产线崩溃档案 -------------------------------------------------

  test('run 失败 → recordPipelineCrash 写崩溃档案;成功/取消不写', { timeout: 15000 }, async () => {
    const crashDir = path.join(tmpRoot, 'crash-store');
    writeScript(TWO_EVENTS_SCRIPT); // 不写 result.json → 产线失败
    const service = makeService({ crashDir, draftNameOf: () => '测试草稿' });
    const result = await service.run(validSpec());
    assert.equal(result.ok, false);
    const crashes = require('./crash-report.cjs').readRecentCrashes(crashDir);
    assert.equal(crashes.length, 1);
    assert.equal(crashes[0].kind, 'pipeline');
    assert.match(crashes[0].error, /产线未写出 result\.json/);
    assert.equal(crashes[0].draftName, '测试草稿');

    // 成功路径不写档案
    writeScript(SUCCESS_SCRIPT);
    const okService = makeService({ crashDir, draftNameOf: () => '测试草稿' });
    await okService.run(validSpec({ jobId: 'ok-1' }));
    assert.equal(require('./crash-report.cjs').readRecentCrashes(crashDir).length, 1, '成功不新增档案');
  });

  test('run 失败 + crashDir 不可写 → 产线结果不受影响(旁路)', { timeout: 15000 }, async () => {
    writeScript(TWO_EVENTS_SCRIPT);
    // 目录指向一个文件 → mkdirSync 必失败
    const blocked = path.join(tmpRoot, 'blocked-file');
    fs.writeFileSync(blocked, 'x', 'utf-8');
    const service = makeService({ crashDir: blocked });
    const result = await service.run(validSpec());
    assert.equal(result.ok, false);
    assert.match(result.error, /产线未写出 result\.json/);
  });

  test('canceled(取消)不算崩溃 → 不写档案', { timeout: 20000 }, async () => {
    const crashDir = path.join(tmpRoot, 'crash-store-2');
    // 长任务:先打一条进度再挂 5s,给 cancel 留时间
    writeScript([
      'console.log(\'PROGRESS {"task":"probe","phase":"run","percent":10}\');',
      'setTimeout(() => {}, 5000);',
    ].join('\n'));
    const service = makeService({ crashDir });
    const running = service.run(validSpec());
    await sleep(400);
    assert.equal(service.cancel(), true);
    const result = await running;
    assert.equal(result.canceled, true);
    assert.equal(require('./crash-report.cjs').readRecentCrashes(crashDir).length, 0, '取消不记崩溃');
  });
});
