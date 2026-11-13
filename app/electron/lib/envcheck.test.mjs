import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const envcheck = require('./envcheck.cjs');

const {
  parseFfmpegVersionLine,
  pickJianyingAppsRootScan,
  classifyCheck,
  summarize,
  checkEnvironment,
  createEnvProvider,
  getBlockingFailures,
  getAdvisoryFailures,
  _internals,
} = envcheck;

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const toolsFfmpegExe = path.join(repoRoot, 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe');

const FAKE_FFMPEG_LINE =
  'ffmpeg version 6.1.1-essentials_build-www.gyan.dev Copyright (c) 2000-2023 the FFmpeg developers';
const FAKE_FFPROBE_LINE =
  'ffprobe version 2023-02-13-git-2296078397-essentials_build-www.gyan.dev Copyright (c) 2007-2023 the FFmpeg developers';
const OLD_PATH_FFMPEG_LINE =
  'ffmpeg version N-92722-gf22fcd4483 Copyright (c) 2000-2018 the FFmpeg developers';

const ok = (stdout) => ({ ok: true, code: 0, stdout, stderr: '' });
const err = (stderr, code = 1) => ({ ok: false, code, stdout: '', stderr });

/**
 * 造一个假 runCapture:精确匹配 exe 路径的走 responses;
 * python `-c` 调用按脚本内容分发(版本探测 / 依赖探测)。
 */
const makeFakeRunCapture = ({ responses = {}, packages = { missing: [], onnxruntime: '1.20.1' } } = {}) => {
  return (exe, args) => {
    const key = String(exe);
    if (Object.prototype.hasOwnProperty.call(responses, key)) return responses[key];
    const script = args[0] === '-c' ? String(args[1] || '') : '';
    if (script.includes('sys.version')) return ok('3.12.10\n');
    if (script.includes('rapidocr_onnxruntime')) {
      return ok(`${JSON.stringify(packages)}\n`);
    }
    return err(`unmocked: ${key} ${args.join(' ')}`);
  };
};

describe('parseFfmpegVersionLine', () => {
  it('解析 gyan ffmpeg 版本行(去掉 -www 站点后缀)', () => {
    assert.equal(
      parseFfmpegVersionLine(
        'ffmpeg version 6.1.1-essentials_build-www.gyan.dev Copyright (c) 2000-2023 the FFmpeg developers',
      ),
      '6.1.1-essentials_build',
    );
  });

  it('解析 gyan ffprobe git 版本行', () => {
    assert.equal(
      parseFfmpegVersionLine(
        'ffprobe version 2023-02-13-git-2296078397-essentials_build-www.gyan.dev Copyright (c) 2007-2023 the FFmpeg developers',
      ),
      '2023-02-13-git-2296078397-essentials_build',
    );
  });

  it('保留 git 快照版本号(2018 老快照,无站点后缀)', () => {
    assert.equal(
      parseFfmpegVersionLine(OLD_PATH_FFMPEG_LINE),
      'N-92722-gf22fcd4483',
    );
  });

  it('空串 / 报错行 / 非字符串 / 只有 version 无内容 → null', () => {
    assert.equal(parseFfmpegVersionLine(''), null);
    assert.equal(
      parseFfmpegVersionLine(
        'ffmpeg: error while loading shared libraries: avdevice-58.dll: cannot open shared object file',
      ),
      null,
    );
    assert.equal(parseFfmpegVersionLine('ffmpeg version   '), null);
    assert.equal(parseFfmpegVersionLine(null), null);
    assert.equal(parseFfmpegVersionLine(undefined), null);
    assert.equal(parseFfmpegVersionLine(42), null);
  });
});

describe('pickJianyingAppsRootScan', () => {
  it('多版本目录取数值最大的', () => {
    assert.equal(
      pickJianyingAppsRootScan(['8.9.0.13361', '11.5.0', '11.8.0.14716']),
      '11.8.0.14716',
    );
    assert.equal(pickJianyingAppsRootScan(['11.5.0', '8.9.0.13361']), '11.5.0');
  });

  it('无版本目录 / 空数组 / 非数组 → null', () => {
    assert.equal(pickJianyingAppsRootScan(['Configure.ini']), null);
    assert.equal(pickJianyingAppsRootScan([]), null);
    assert.equal(pickJianyingAppsRootScan(null), null);
    assert.equal(pickJianyingAppsRootScan('8.9.0.13361'), null);
  });

  it('段数不足 3 或含非数字的目录名不算版本', () => {
    assert.equal(pickJianyingAppsRootScan(['2.1', 'abc', '11.8.0-beta']), null);
  });
});

describe('classifyCheck / summarize', () => {
  it('classifyCheck 合法项原样归一,缺 detail 补空串', () => {
    assert.deepEqual(classifyCheck({ id: 'ffmpeg', label: 'ffmpeg', status: 'pass', detail: 'ok' }), {
      id: 'ffmpeg',
      label: 'ffmpeg',
      status: 'pass',
      detail: 'ok',
    });
    assert.deepEqual(classifyCheck({ id: 'x', label: 'X', status: 'pass' }), {
      id: 'x',
      label: 'X',
      status: 'pass',
      detail: '',
    });
  });

  it('classifyCheck 非法 status 归为 fail(未知状态必须亮红)', () => {
    assert.equal(classifyCheck({ id: 'x', label: 'X', status: 'maybe' }).status, 'fail');
    assert.equal(classifyCheck({ id: 'x', label: 'X' }).status, 'fail');
    assert.equal(classifyCheck(null).status, 'fail');
  });

  it('summarize 全 pass → worst pass', () => {
    const checks = ['a', 'b', 'c'].map((id) => ({ id, label: id, status: 'pass', detail: '' }));
    assert.deepEqual(summarize(checks), { pass: 3, warn: 0, fail: 0, worst: 'pass' });
  });

  it('summarize 含 warn 无 fail → worst warn', () => {
    const checks = [
      { id: 'a', label: 'a', status: 'pass', detail: '' },
      { id: 'b', label: 'b', status: 'warn', detail: '' },
    ];
    assert.deepEqual(summarize(checks), { pass: 1, warn: 1, fail: 0, worst: 'warn' });
  });

  it('summarize 含 fail → worst fail;空数组 → worst pass', () => {
    const checks = [
      { id: 'a', label: 'a', status: 'pass', detail: '' },
      { id: 'b', label: 'b', status: 'warn', detail: '' },
      { id: 'c', label: 'c', status: 'fail', detail: '' },
    ];
    assert.deepEqual(summarize(checks), { pass: 1, warn: 1, fail: 1, worst: 'fail' });
    assert.deepEqual(summarize([]), { pass: 0, warn: 0, fail: 0, worst: 'pass' });
  });
});

describe('checkEnvironment(注入假 runCapture / detectFfmpeg)', () => {
  let tmpRoot;
  let fakeFfmpegExe;
  let fakeFfprobeExe;
  let writableDir;
  let originalRunCapture;
  let originalDetectFfmpeg;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-envcheck-'));
    fakeFfmpegExe = path.join(tmpRoot, 'ffmpeg.exe');
    fakeFfprobeExe = path.join(tmpRoot, 'ffprobe.exe');
    // 只是让 fs.existsSync 通过;真正跑「-version」的是被注入的假 runCapture
    fs.writeFileSync(fakeFfmpegExe, '', 'utf8');
    fs.writeFileSync(fakeFfprobeExe, '', 'utf8');
    writableDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-envcheck-dir-'));
    originalRunCapture = _internals.runCapture;
    originalDetectFfmpeg = _internals.detectFfmpeg;
  });

  afterEach(() => {
    _internals.runCapture = originalRunCapture;
    _internals.detectFfmpeg = originalDetectFfmpeg;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(writableDir, { recursive: true, force: true });
  });

  it('ffmpeg/ffprobe 命中假版本行 → pass 且 detail 含版本', async () => {
    _internals.runCapture = makeFakeRunCapture({
      responses: {
        [fakeFfmpegExe]: ok(`${FAKE_FFMPEG_LINE}\n`),
        [fakeFfprobeExe]: ok(`${FAKE_FFPROBE_LINE}\n`),
      },
    });
    const report = await checkEnvironment({ ffmpegPath: fakeFfmpegExe, ffprobePath: fakeFfprobeExe });
    const ffmpeg = report.checks.find((c) => c.id === 'ffmpeg');
    assert.equal(ffmpeg.status, 'pass');
    assert.ok(ffmpeg.detail.includes('6.1.1-essentials_build'), ffmpeg.detail);
    const ffprobe = report.checks.find((c) => c.id === 'ffprobe');
    assert.equal(ffprobe.status, 'pass');
    assert.ok(
      ffprobe.detail.includes('2023-02-13-git-2296078397-essentials_build'),
      ffprobe.detail,
    );
  });

  it('PATH 命中 2018 老快照且仓库自带 ffmpeg 可用 → warn 提示改用 tools(不会自动切换)', async () => {
    _internals.detectFfmpeg = () => ({
      ffmpeg: { found: true, path: 'C:\\fake-path\\ffmpeg.exe', version: OLD_PATH_FFMPEG_LINE },
      ffprobe: { found: false, path: '', version: '' },
      ready: false,
      source: 'path',
    });
    _internals.runCapture = makeFakeRunCapture({
      responses: {
        'C:\\fake-path\\ffmpeg.exe': ok(`${OLD_PATH_FFMPEG_LINE}\n`),
        [toolsFfmpegExe]: ok(`${FAKE_FFMPEG_LINE}\n`),
      },
    });
    const report = await checkEnvironment({});
    const ffmpeg = report.checks.find((c) => c.id === 'ffmpeg');
    assert.equal(ffmpeg.status, 'warn');
    assert.ok(ffmpeg.detail.includes('旧版本'), ffmpeg.detail);
    assert.ok(ffmpeg.detail.includes('6.1.1-essentials_build'), ffmpeg.detail);
    assert.ok(ffmpeg.detail.includes('不会自动切换'), ffmpeg.detail);
  });

  it('PATH 命中老快照且 tools 兜底也拿不到 → warn 提示建议用 tools', async () => {
    _internals.detectFfmpeg = () => ({
      ffmpeg: { found: true, path: 'C:\\fake-path\\ffmpeg.exe', version: OLD_PATH_FFMPEG_LINE },
      ffprobe: { found: false, path: '', version: '' },
      ready: false,
      source: 'path',
    });
    _internals.runCapture = makeFakeRunCapture({
      responses: {
        'C:\\fake-path\\ffmpeg.exe': ok(`${OLD_PATH_FFMPEG_LINE}\n`),
        [toolsFfmpegExe]: err('cannot execute'),
      },
    });
    const report = await checkEnvironment({});
    const ffmpeg = report.checks.find((c) => c.id === 'ffmpeg');
    assert.equal(ffmpeg.status, 'warn');
    assert.ok(ffmpeg.detail.includes('N-92722-gf22fcd4483'), ffmpeg.detail);
    assert.ok(ffmpeg.detail.includes('应用自带'), ffmpeg.detail);
  });

  it('python 探测返回 3.12.10 → pass 且 detail 含版本', async () => {
    _internals.runCapture = makeFakeRunCapture();
    const report = await checkEnvironment({});
    const py = report.checks.find((c) => c.id === 'python');
    assert.equal(py.status, 'pass');
    assert.ok(py.detail.includes('3.12.10'), py.detail);
  });

  it('venv 依赖包缺失 → fail 且 detail 列出缺哪些', async () => {
    _internals.runCapture = makeFakeRunCapture({
      packages: { missing: ['cv2', 'PIL'], onnxruntime: '1.20.1' },
    });
    const report = await checkEnvironment({});
    const pkgs = report.checks.find((c) => c.id === 'python-venv-packages');
    assert.equal(pkgs.status, 'fail');
    assert.ok(pkgs.detail.includes('cv2'), pkgs.detail);
    assert.ok(pkgs.detail.includes('PIL'), pkgs.detail);
  });

  it('onnxruntime 版本不是 1.20.1 → warn(实测稳定版,不要升级)', async () => {
    _internals.runCapture = makeFakeRunCapture({
      packages: { missing: [], onnxruntime: '1.30.0' },
    });
    const report = await checkEnvironment({});
    const pkgs = report.checks.find((c) => c.id === 'python-venv-packages');
    assert.equal(pkgs.status, 'warn');
    assert.ok(pkgs.detail.includes('1.30.0'), pkgs.detail);
    assert.ok(pkgs.detail.includes('1.20.1'), pkgs.detail);
  });

  it('所有命令执行失败 → 对应项 fail,总检不抛且汇总 worst=fail', async () => {
    _internals.runCapture = () => ({ ok: false, code: 1, stdout: '', stderr: 'spawn ENOENT boop' });
    const report = await checkEnvironment({
      materialDir: writableDir,
      endingDir: path.join(tmpRoot, 'no-such-ending-dir'),
      draftDir: writableDir,
    });
    assert.ok(Array.isArray(report.checks));
    assert.equal(report.checks.find((c) => c.id === 'python').status, 'fail');
    assert.equal(report.checks.find((c) => c.id === 'ffmpeg').status, 'fail');
    assert.equal(report.checks.find((c) => c.id === 'python-venv-packages').status, 'fail');
    // 目录项走真实 fs,不受 runCapture 影响
    assert.equal(report.checks.find((c) => c.id === 'dir-material').status, 'pass');
    assert.equal(report.checks.find((c) => c.id === 'dir-ending').status, 'fail');
    assert.equal(report.checks.find((c) => c.id === 'dir-draft').status, 'pass');
    // 内置运行环境/剪映版本是本地事实项,不受命令失败影响
    assert.ok(report.checks.find((c) => c.id === 'runtime-portable'));
    assert.ok(['pass', 'warn'].includes(report.checks.find((c) => c.id === 'jianying-version').status));
    // P0:没有「恒 pass」的假检测项
    assert.equal(report.checks.some((c) => c.id === 'ocr-env'), false);
    for (const check of report.checks) {
      assert.ok(['pass', 'warn', 'fail'].includes(check.status), JSON.stringify(check));
    }
    assert.equal(report.summary.worst, 'fail');
    assert.ok(!Number.isNaN(Date.parse(report.generatedAt)));
  });

  it('自定义 draftDir → 额外报告 jianying-draft-custom,dir-draft 可写', async () => {
    _internals.runCapture = makeFakeRunCapture();
    const report = await checkEnvironment({ draftDir: writableDir });
    const ids = report.checks.map((c) => c.id);
    assert.ok(ids.includes('jianying-draft-root'));
    assert.ok(ids.includes('jianying-draft-custom'));
    assert.equal(report.checks.find((c) => c.id === 'jianying-draft-custom').status, 'pass');
    assert.equal(report.checks.find((c) => c.id === 'dir-draft').status, 'pass');
  });

  it('未提供目录路径 → dir-* 三项 warn 跳过', async () => {
    _internals.runCapture = makeFakeRunCapture();
    const report = await checkEnvironment({});
    for (const id of ['dir-material', 'dir-ending', 'dir-draft']) {
      const check = report.checks.find((c) => c.id === id);
      assert.equal(check.status, 'warn', id);
      assert.ok(check.detail.includes('还没设置路径'), check.detail);
    }
  });
});

describe('checkEnvironment(真实环境冒烟,不 mock)', () => {
  it('返回结构完整的报告:checks 齐全、summary 一致、generatedAt 是 ISO', async () => {
    const report = await checkEnvironment({});
    const ids = report.checks.map((c) => c.id);
    for (const expected of [
      'jianying',
      'jianying-draft-root',
      'ffmpeg',
      'ffprobe',
      'python',
      'python-venv-packages',
      'dir-material',
      'dir-ending',
      'dir-draft',
      'disk',
      'runtime-portable',
      'jianying-version',
    ]) {
      assert.ok(ids.includes(expected), `缺少检查项 ${expected}`);
    }
    for (const check of report.checks) {
      assert.ok(['pass', 'warn', 'fail'].includes(check.status), JSON.stringify(check));
      assert.equal(typeof check.detail, 'string');
      assert.ok(check.label);
    }
    assert.equal(
      report.summary.pass + report.summary.warn + report.summary.fail,
      report.checks.length,
    );
    assert.ok(['pass', 'warn', 'fail'].includes(report.summary.worst));
    assert.ok(!Number.isNaN(Date.parse(report.generatedAt)));
    assert.ok(Array.isArray(report.blocking));
  });
});

describe('createEnvProvider: 每次运行只体检一次', () => {
  const fakeCheck = (calls) => async () => {
    calls.n += 1;
    return {
      checks: [],
      summary: { pass: 0, warn: 0, fail: 0, worst: 'pass' },
      blocking: [],
      generatedAt: new Date().toISOString(),
    };
  };

  it('同一指纹连续调用只跑一次，返回同一份报告', async () => {
    const calls = { n: 0 };
    const provider = createEnvProvider({ check: fakeCheck(calls) });
    const first = await provider.get({ materialDir: 'D:\\a' });
    const second = await provider.get({ materialDir: 'D:\\a' });
    assert.equal(calls.n, 1);
    assert.equal(first, second);
  });

  it('并发调用共用一个 in-flight 检测', async () => {
    const calls = { n: 0 };
    const provider = createEnvProvider({ check: fakeCheck(calls) });
    const [a, b] = await Promise.all([
      provider.get({ materialDir: 'D:\\a' }),
      provider.get({ materialDir: 'D:\\a' }),
    ]);
    assert.equal(calls.n, 1);
    assert.equal(a, b);
  });

  it('配置指纹变化 / force / invalidate 都会重新检测', async () => {
    const calls = { n: 0 };
    const provider = createEnvProvider({ check: fakeCheck(calls) });
    await provider.get({ materialDir: 'D:\\a' });
    await provider.get({ materialDir: 'D:\\b' });
    assert.equal(calls.n, 2);
    await provider.get({ materialDir: 'D:\\b' }, true);
    assert.equal(calls.n, 3);
    provider.invalidate();
    await provider.get({ materialDir: 'D:\\b' });
    assert.equal(calls.n, 4);
    assert.ok(provider.peek());
  });
});

describe('分级: 只有阻塞项会拦住生成', () => {
  it('剪映未装 / 剪映版本 / 磁盘 都是提醒，不算阻塞', () => {
    const report = { checks: [
      { id: 'jianying', status: 'fail' },
      { id: 'jianying-version', status: 'fail' },
      { id: 'jianying-draft-root', status: 'fail' },
      { id: 'disk', status: 'fail' },
      { id: 'runtime-portable', status: 'warn' },
      { id: 'ffmpeg', status: 'fail' },
      { id: 'python', status: 'warn' },
      { id: 'dir-material', status: 'fail' },
    ] };
    assert.deepEqual(getBlockingFailures(report).map((c) => c.id), ['ffmpeg', 'dir-material']);
    assert.deepEqual(getAdvisoryFailures(report).map((c) => c.id), [
      'jianying', 'jianying-version', 'jianying-draft-root', 'disk',
    ]);
  });
});
