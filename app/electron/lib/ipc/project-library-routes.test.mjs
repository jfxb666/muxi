import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { registerProjectLibraryRoutes } = require('./project-library-routes.cjs');
const envcheck = require('../envcheck.cjs');

/** 收集 handle/on 注册的假 ipcMain，并支持直接调 handler。 */
const fakeIpcMain = () => {
  const handlers = new Map();
  const api = {
    handle: (channel, fn) => handlers.set(channel, fn),
    on: () => {},
  };
  return { api, handlers };
};

const makeLogger = () => {
  const lines = [];
  return {
    lines,
    info: (message, meta) => lines.push(['info', message, meta]),
    warn: (message, meta) => lines.push(['warn', message, meta]),
    error: (message, meta) => lines.push(['error', message, meta]),
  };
};

/** 可断言 runPipelineProcess 收到什么参数的假实现（默认返回成功）。 */
const makeRunPipelineProcess = (impl) => {
  const calls = [];
  const fn = async (input) => {
    calls.push(input);
    if (impl) return impl(input, calls.length);
    return { code: 0, ok: true, stdout: '', stderrTail: '' };
  };
  fn.calls = calls;
  return fn;
};

const PASSING_PACKAGES = { missing: [], onnxruntime: '1.20.1' };

/** 让 envcheck 全绿的假 runCapture：python 版本/依赖探测 + 手动 ffmpeg/ffprobe -version。 */
const makeEnvOkRunCapture = ({ packages = PASSING_PACKAGES } = {}) => (exe, args) => {
  const script = args[0] === '-c' ? String(args[1] || '') : '';
  if (script.includes('sys.version')) {
    return { ok: true, code: 0, stdout: '3.12.10\n', stderr: '' };
  }
  if (script.includes('importlib.import_module')) {
    return { ok: true, code: 0, stdout: `${JSON.stringify(packages)}\n`, stderr: '' };
  }
  if (String(args[0] || '') === '-version') {
    return {
      ok: true,
      code: 0,
      stdout: 'ffmpeg version 6.1.1-essentials_build-www.gyan.dev Copyright (c) 2000-2023',
      stderr: '',
    };
  }
  return { ok: false, code: 1, stdout: '', stderr: `unmocked: ${exe} ${args.join(' ')}` };
};

describe('project-library-routes: 分析脚本参数白名单（素材探测失败 exit 2 修复）', () => {
  let tmpRoot;
  let originalRunCapture;
  let originalDetectFfmpeg;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-analysis-'));
    // 造一个「应用自带 tools/ffmpeg/bin」目录，ffmpeg/ffprobe 检测的 warn/pass 分支会读它
    fs.mkdirSync(path.join(tmpRoot, 'tools', 'ffmpeg', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe'), 'x');
    fs.writeFileSync(path.join(tmpRoot, 'tools', 'ffmpeg', 'bin', 'ffprobe.exe'), 'x');
    originalRunCapture = envcheck._internals.runCapture;
    originalDetectFfmpeg = envcheck._internals.detectFfmpeg;
  });

  afterEach(() => {
    envcheck._internals.runCapture = originalRunCapture;
    envcheck._internals.detectFfmpeg = originalDetectFfmpeg;
    envcheck.envProvider.invalidate();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  const setup = ({ runPipelineProcess, config, jobs } = {}) => {
    const { api, handlers } = fakeIpcMain();
    const logger = makeLogger();
    const materialDir = path.join(tmpRoot, 'material');
    fs.mkdirSync(materialDir, { recursive: true });
    let state = config || {
      paths: { materialRoot: materialDir, endingRoot: materialDir, draftOutput: materialDir },
    };
    const store = {
      get: () => state,
      patch: (partial) => { state = { ...state, ...partial }; },
    };
    const sourceDir = path.join(tmpRoot, 'drama');
    fs.mkdirSync(sourceDir, { recursive: true });
    const registry = {
      current: () => ({ id: 'p1', sourceDir, title: '测试剧', stage: 1 }),
      workDir: () => path.join(tmpRoot, 'work'),
    };
    registerProjectLibraryRoutes({
      ipcMain: api,
      getStore: () => store,
      repoRoot: tmpRoot,
      registry,
      resolvePythonPath: () => 'python',
      taskQueue: null,
      logger,
      sendProgress: () => {},
      jobs: jobs || null,
    });
    // 把真实实现替换成可断言的假进程执行器（路由经 pyrunner 晚绑定调用）
    const pyrunner = require('../pyrunner.cjs');
    const originalRun = pyrunner.runPipelineProcess;
    pyrunner.runPipelineProcess = runPipelineProcess;
    return {
      handlers, logger, store,
      restore: () => { pyrunner.runPipelineProcess = originalRun; },
    };
  };

  it('01_timeline.py 探测阶段只收到 --ffprobe，不收 --ffmpeg（argparse exit 2 根因）', async () => {
    // 环境自检放行（python/组件等用假探测），聚焦断言传给脚本的参数
    envcheck._internals.runCapture = makeEnvOkRunCapture();
    envcheck._internals.detectFfmpeg = () => ({
      ffmpeg: { found: true, path: 'C:/fake/ffmpeg.exe', version: 'ffmpeg version 6.1.1' },
      ffprobe: { found: true, path: 'C:/fake/ffprobe.exe', version: 'ffprobe version 6.1.1' },
      ready: true,
      source: 'path',
    });
    const run = makeRunPipelineProcess();
    const { handlers, restore } = setup({ runPipelineProcess: run });
    try {
      await handlers.get('desktop:analysis-run')();
      assert.equal(run.calls.length, 3, 'probe/ocr/merge 各一次');
      const probeArgs = run.calls[0].args;
      const script = probeArgs[0];
      assert.ok(script.endsWith('01_timeline.py'), script);
      assert.ok(probeArgs.includes('--ffprobe'), '探测需要 ffprobe');
      assert.ok(!probeArgs.includes('--ffmpeg'), '01_timeline.py 没有 --ffmpeg 参数，传了会 exit 2');
      // ocr 阶段两个都收
      const ocrArgs = run.calls[1].args;
      assert.ok(ocrArgs[0].endsWith('02_ocr_dir.py'), ocrArgs[0]);
      assert.ok(ocrArgs.includes('--ffmpeg') && ocrArgs.includes('--ffprobe'));
      // merge 阶段不收媒体工具参数
      const mergeArgs = run.calls[2].args;
      assert.ok(mergeArgs[0].endsWith('03_merge_ocr.py'), mergeArgs[0]);
      assert.ok(!mergeArgs.includes('--ffmpeg') && !mergeArgs.includes('--ffprobe'));
    } finally {
      restore();
    }
  });

  it('探测失败时 reason 携带 stderr 里的真实报错行（修复读错字段的空 detail）', async () => {
    envcheck._internals.runCapture = makeEnvOkRunCapture();
    envcheck._internals.detectFfmpeg = () => ({
      ffmpeg: { found: false, path: '', version: '' },
      ffprobe: { found: false, path: '', version: '' },
      ready: false, source: 'missing',
    });
    const run = makeRunPipelineProcess(() => ({
      code: 2, ok: false, stdout: '',
      stderrTail: 'usage: 01_timeline.py [-h] --dir DIR --work WORK [--ffprobe FFPROBE] [--conv CONV]\n01_timeline.py: error: unrecognized arguments: --ffmpeg C:/x/ffmpeg.exe',
    }));
    const { handlers, logger, restore } = setup({ runPipelineProcess: run });
    try {
      const result = await handlers.get('desktop:analysis-run')();
      assert.equal(result.ok, false);
      assert.ok(result.reason.includes('素材探测失败（exit 2）'), result.reason);
      assert.ok(result.reason.includes('unrecognized arguments'), `应包含 stderr 真实报错: ${result.reason}`);
      assert.ok(logger.lines.some(([level, message]) => level === 'error' && String(message).includes('素材探测失败')));
    } finally {
      restore();
    }
  });

  it('ffmpeg/ffprobe 缺失时探测仍可跑（01 阶段不追加媒体参数），ocr 失败时报真实 stderr', async () => {
    // 环境里 ffmpeg/ffprobe 在 PATH 上（真实场景：npm 目录装了 ffmpeg），
    // 但配置里没手动指定，探测/OCR 脚本按各自白名单收参。
    envcheck._internals.detectFfmpeg = () => ({
      ffmpeg: { found: true, path: 'C:/npm/ffmpeg.exe', version: 'ffmpeg version 6.1.1' },
      ffprobe: { found: true, path: 'C:/npm/ffprobe.exe', version: 'ffprobe version 6.1.1' },
      ready: true,
      source: 'path',
    });
    envcheck._internals.runCapture = makeEnvOkRunCapture();
    const run = makeRunPipelineProcess((_input, nth) => (nth === 2 ? {
      code: 1, ok: false, stdout: '',
      stderrTail: 'Traceback (most recent call last):\nRuntimeError: OCR engine failed',
    } : { code: 0, ok: true, stdout: '', stderrTail: '' }));
    const { handlers, restore } = setup({ runPipelineProcess: run });
    try {
      const result = await handlers.get('desktop:analysis-run')();
      assert.equal(result.ok, false);
      assert.ok(result.reason.includes('字幕识别失败（exit 1）'), result.reason);
      assert.ok(
        result.reason.includes('OCR engine failed') || result.reason.includes('RuntimeError'),
        `应包含真实报错: ${result.reason}`,
      );
      // 01 阶段只收 --ffprobe（PATH 场景），--ffmpeg 传给 01_timeline.py 就是 exit 2 事故现场
      assert.ok(run.calls[0].args.includes('--ffprobe'));
      assert.ok(!run.calls[0].args.includes('--ffmpeg'));
      // ocr 阶段 PATH 上的工具照常传入
      assert.ok(run.calls[1].args.includes('--ffmpeg') && run.calls[1].args.includes('--ffprobe'));
    } finally {
      restore();
    }
  });

  it('环境自检通过（python/组件/素材目录全绿）时不拦截分析，正常走完三个阶段', async () => {
    envcheck._internals.runCapture = makeEnvOkRunCapture();
    // 手动 ffmpeg 路径指向真实存在的假文件，让 ffmpeg/ffprobe 检测也绿
    const fakeFfmpeg = path.join(tmpRoot, 'ffmpeg.exe');
    const fakeFfprobe = path.join(tmpRoot, 'ffprobe.exe');
    fs.writeFileSync(fakeFfmpeg, 'x');
    fs.writeFileSync(fakeFfprobe, 'x');
    envcheck._internals.detectFfmpeg = () => ({
      ffmpeg: { found: true, path: fakeFfmpeg, version: 'ffmpeg version 6.1.1' },
      ffprobe: { found: true, path: fakeFfprobe, version: 'ffprobe version 6.1.1' },
      ready: true,
      source: 'manual',
    });
    const materialDir = path.join(tmpRoot, 'material');
    fs.mkdirSync(materialDir, { recursive: true });
    const run = makeRunPipelineProcess();
    const { handlers, restore } = setup({
      runPipelineProcess: run,
      config: {
        paths: { materialRoot: materialDir, endingRoot: materialDir, draftOutput: materialDir },
        ffmpeg: { ffmpegPath: fakeFfmpeg, ffprobePath: fakeFfprobe },
      },
    });
    // 让「合并完成」检查通过：假 run 在 merge 阶段顺手写出 subs_abs.tsv
    const mergeWorkDir = path.join(tmpRoot, 'work');
    fs.mkdirSync(mergeWorkDir, { recursive: true });
    fs.writeFileSync(path.join(mergeWorkDir, 'subs_abs.tsv'), 'n\ttext\n1\t测试台词\n');
    try {
      const result = await handlers.get('desktop:analysis-run')();
      assert.equal(result.ok, true, result.reason);
      assert.equal(run.calls.length, 3);
    } finally {
      restore();
    }
  });

  it('python 运行环境不可用时：先尝试自动修复，仍阻塞则给可读 reason，不启动分析', async () => {
    // python 探测全部失败 → python/python-venv-packages 阻塞（无 auto fix）→ 应拦截
    envcheck._internals.runCapture = () => ({ ok: false, code: 1, stdout: '', stderr: 'no python' });
    envcheck._internals.detectFfmpeg = () => ({
      ffmpeg: { found: false, path: '', version: '' },
      ffprobe: { found: false, path: '', version: '' },
      ready: false, source: 'missing',
    });
    const run = makeRunPipelineProcess();
    const { handlers, restore } = setup({ runPipelineProcess: run });
    try {
      const result = await handlers.get('desktop:analysis-run')();
      assert.equal(result.ok, false);
      assert.ok(result.reason.includes('运行环境还没就绪'), result.reason);
      assert.ok(result.reason.includes('运行环境'), `应列出缺失项: ${result.reason}`);
      assert.equal(run.calls.length, 0, '环境没就绪不应启动分析进程');
    } finally {
      restore();
    }
  });

  it('素材目录不存在时：create-dir 自动修复后继续分析', async () => {
    envcheck._internals.runCapture = makeEnvOkRunCapture();
    envcheck._internals.detectFfmpeg = () => ({
      ffmpeg: { found: false, path: '', version: '' },
      ffprobe: { found: false, path: '', version: '' },
      ready: false, source: 'missing',
    });
    const materialDir = path.join(tmpRoot, 'auto-created');
    const run = makeRunPipelineProcess();
    const { handlers, logger, restore } = setup({
      runPipelineProcess: run,
      config: { paths: { materialRoot: materialDir, endingRoot: materialDir, draftOutput: materialDir } },
    });
    const mergeWorkDir = path.join(tmpRoot, 'work');
    fs.mkdirSync(mergeWorkDir, { recursive: true });
    fs.writeFileSync(path.join(mergeWorkDir, 'subs_abs.tsv'), 'n\ttext\n1\t测试台词\n');
    try {
      assert.ok(!fs.existsSync(materialDir), '前置：目录还不存在');
      const result = await handlers.get('desktop:analysis-run')();
      assert.ok(fs.existsSync(materialDir), '素材目录应被自动创建');
      assert.equal(result.ok, true, result.reason);
      assert.ok(logger.lines.some(([level, message]) => level === 'info' && String(message).includes('环境自愈')));
    } finally {
      restore();
    }
  });
});

describe('project-library-routes: PRD P0「同一工程不叠加第二条识别」', () => {
  let tmpRoot;
  const originals = {};

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-analysis-dup-'));
    fs.mkdirSync(path.join(tmpRoot, 'tools', 'ffmpeg', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe'), 'x');
    fs.writeFileSync(path.join(tmpRoot, 'tools', 'ffmpeg', 'bin', 'ffprobe.exe'), 'x');
    originals.runCapture = envcheck._internals.runCapture;
    originals.detectFfmpeg = envcheck._internals.detectFfmpeg;
    envcheck._internals.runCapture = makeEnvOkRunCapture();
    envcheck._internals.detectFfmpeg = () => ({
      ffmpeg: { found: true, path: 'C:/fake/ffmpeg.exe', version: 'ffmpeg version 6.1.1' },
      ffprobe: { found: true, path: 'C:/fake/ffprobe.exe', version: 'ffprobe version 6.1.1' },
      ready: true,
      source: 'path',
    });
  });

  afterEach(() => {
    envcheck._internals.runCapture = originals.runCapture;
    envcheck._internals.detectFfmpeg = originals.detectFfmpeg;
    envcheck.envProvider.invalidate();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  const build = (jobs) => {
    const { api, handlers } = fakeIpcMain();
    const materialDir = path.join(tmpRoot, 'material');
    fs.mkdirSync(materialDir, { recursive: true });
    const store = { get: () => ({ paths: { materialRoot: materialDir, endingRoot: materialDir, draftOutput: materialDir } }) };
    const sourceDir = path.join(tmpRoot, 'drama');
    fs.mkdirSync(sourceDir, { recursive: true });
    registerProjectLibraryRoutes({
      ipcMain: api,
      getStore: () => store,
      repoRoot: tmpRoot,
      registry: { current: () => ({ id: 'p1', sourceDir, title: '测试剧', stage: 1 }), workDir: () => path.join(tmpRoot, 'work') },
      resolvePythonPath: () => 'python',
      taskQueue: null,
      logger: makeLogger(),
      sendProgress: () => {},
      jobs,
    });
    return handlers;
  };

  it('同工程已有 analyze 在跑:直接拒绝,不 spawn 第二个进程', async () => {
    const calls = [];
    const pyrunner = require('../pyrunner.cjs');
    const original = pyrunner.runPipelineProcess;
    pyrunner.runPipelineProcess = async (input) => { calls.push(input); return { code: 0, ok: true, stdout: '', stderrTail: '' }; };
    try {
      const handlers = build({ findActive: () => ({ id: 'analysis-p1-1', status: 'running' }), create: () => null });
      const result = await handlers.get('desktop:analysis-run')();
      assert.equal(result.ok, false);
      assert.ok(String(result.reason).includes('正在识别素材'), result.reason);
      assert.equal(calls.length, 0, '拒绝时不能起进程');
    } finally {
      pyrunner.runPipelineProcess = original;
    }
  });
});
