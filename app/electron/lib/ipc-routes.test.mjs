'use strict';
// ipc-routes.test.mjs — 频道注册回归测试:
// 拆分前 main.cjs 内联注册 35 个频道(33 个 ipcMain.handle + 2 个 ipcMain.on);
// 原注释记 37 个,但 EXPECTED 集合实际已有 40 个(后续新增频道没同步注释),以集合为准。
// 2026-11-12 一键成片数据层再增 3 个(ai-points-upsert / ai-points-delete / material-tags);
// 2026-11-15/16 再增 2 个(system-specs / llm-usage-summary);
// 2026-11-16 多供应商接入再增 3 个(llm-providers-get / llm-providers-set / llm-provider-test),
// 现为 48 个(handle 46 + on 2)。
// 本测试用假 ipcMain 断言五个域路由 + 协议处理器注册后的频道集合与基准完全一致。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// 频道基准(handle 47 + on 2:config-sync、set-page)
const EXPECTED = new Set([
  'desktop:system-specs', 'desktop:llm-usage-summary',
  'desktop:ai-analyze', 'desktop:ai-analyze-cancel', 'desktop:ai-points-get', 'desktop:ai-points-set',
  'desktop:ai-points-upsert', 'desktop:ai-points-delete', 'desktop:material-tags',
  'desktop:app-info',
  'desktop:check-directory', 'desktop:combo-estimate', 'desktop:config-get', 'desktop:config-set',
  'desktop:config-sync', 'desktop:draft-inspect', 'desktop:env-check', 'desktop:ffmpeg-set-path',
  'desktop:ffmpeg-status', 'desktop:list-episodes', 'desktop:llm-key-masked', 'desktop:llm-key-set',
  'desktop:env-fix', 'desktop:llm-test', 'desktop:llm-providers-get', 'desktop:llm-providers-set',
  'desktop:llm-provider-test', 'desktop:media-url', 'desktop:open-path', 'desktop:open-url',
  'desktop:pick-directory',
  'desktop:pick-file', 'desktop:pipeline-artifacts', 'desktop:pipeline-cancel',
  'desktop:pipeline-preflight', 'desktop:pipeline-run', 'desktop:pipeline-snapshots',
  'desktop:probe-directory', 'desktop:probe-media', 'desktop:project-config-get',
  'desktop:project-config-set', 'desktop:project-preset', 'desktop:sample-frames',
  'desktop:set-page', 'desktop:state-load', 'desktop:state-save',
  'desktop:template-delete', 'desktop:template-import', 'desktop:template-list',
]);

/** 记录 handle/on 调用的假 ipcMain(deps 注入用,不引 electron) */
const fakeIpcMain = () => {
  const calls = { handle: [], on: [] };
  const api = {
    handle: (channel, fn) => { calls.handle.push(channel); },
    on: (channel, fn) => { calls.on.push(channel); },
  };
  return { api, calls };
};

const noop = () => {};

test('拆分后注册的频道集合与基准 48 频道完全一致', () => {
  const { api, calls } = fakeIpcMain();
  const getStore = () => ({ get: () => ({}), patch: noop });
  const shared = {
    ipcMain: api,
    getStore,
    repoRoot: process.cwd(),
    resolveWorkDir: () => '/tmp/workdir',
    secretsFile: () => '/tmp/llm-secrets.json',
  };
  require('../lib/ipc/config-routes.cjs').registerConfigRoutes({ ipcMain: api, getStore });
  require('../lib/ipc/media-routes.cjs').registerMediaRoutes({
    ipcMain: api, dialog: {}, shell: {}, getMainWindow: () => null, getStore,
    collectMediaRoots: () => [],
    sendProgress: noop,
  });
  require('../lib/ipc/system-routes.cjs').registerSystemRoutes({
    ipcMain: api, app: {}, getMainWindow: () => null, getStore,
    appName: '幕析', devUrl: '',
  });
  require('../lib/ipc/project-routes.cjs').registerProjectRoutes({ ...shared, resolvePythonPath: () => 'python' });
  require('../lib/ipc/template-routes.cjs').registerTemplateRoutes({
    ipcMain: api, dialog: {}, repoRoot: process.cwd(),
  });
  require('../lib/ipc/pipeline-routes.cjs').registerPipelineRoutes({
    ...shared,
    pipelineService: { run: noop, cancel: noop },
    readLlmKey: () => '',
    setCurrentSender: noop,
  });

  const registered = new Set([...calls.handle, ...calls.on]);
  // 集合一致性:双向 diff 均为空
  const missing = [...EXPECTED].filter((c) => !registered.has(c));
  const extra = [...registered].filter((c) => !EXPECTED.has(c));
  assert.deepEqual(missing, [], '拆分后丢失的频道');
  assert.deepEqual(extra, [], '拆分后多出的频道');
  assert.equal(registered.size, 49);
  assert.equal(calls.handle.length, 47);
  assert.equal(calls.on.length, 2);
});

test('media-routes: adopt===false 只探测列举不改写 materialRoot,缺省维持现状', async () => {
  const os = require('node:os');
  const fs = require('node:fs');
  const nodePath = require('node:path');
  const tmp = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'muxi-adopt-'));
  try {
    fs.writeFileSync(nodePath.join(tmp, 'EP01.mp4'), 'x');
    const handlers = new Map();
    const recordingIpcMain = { handle: (channel, fn) => handlers.set(channel, fn), on: () => {} };
    let config = { paths: { materialRoot: 'KEEP' } };
    const getStore = () => ({
      get: () => config,
      patch: (p) => {
        config = { ...config, ...p, paths: { ...config.paths, ...(p.paths || {}) } };
      },
    });
    require('../lib/ipc/media-routes.cjs').registerMediaRoutes({
      ipcMain: recordingIpcMain, dialog: {}, shell: {}, getMainWindow: () => null,
      getStore, collectMediaRoots: () => [], sendProgress: () => {},
    });

    // legacy 字符串入参 = 现状:成功即回写
    const legacy = await handlers.get('desktop:list-episodes')(null, tmp);
    assert.equal(legacy.ok, true);
    assert.equal(config.paths.materialRoot, tmp);

    // 新契约 adopt:false:只列举,materialRoot 不动
    const skipped = await handlers.get('desktop:list-episodes')(null, { path: tmp, adopt: false });
    assert.equal(skipped.ok, true);
    assert.equal(config.paths.materialRoot, tmp);

    // probe-directory adopt:false:跳过 applyProbeRoot(ffprobe 指到 node.exe,探测失败不影响断言)
    config = { paths: { materialRoot: 'KEEP' }, ffmpeg: { ffmpegPath: process.execPath, ffprobePath: process.execPath } };
    const probed = await handlers.get('desktop:probe-directory')({ sender: null }, { path: tmp, adopt: false });
    assert.equal(probed.ok, true);
    assert.equal(probed.episodes.length, 1);
    assert.equal(config.paths.materialRoot, 'KEEP');

    // adopt 缺省(对象入参)= 现状:回写真实 dir
    const defaulted = await handlers.get('desktop:probe-directory')({ sender: null }, { path: tmp });
    assert.equal(defaulted.ok, true);
    assert.equal(config.paths.materialRoot, tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('media-protocol-handler 不注册任何 ipcMain 频道(走 protocol.handle)', () => {
  const { api, calls } = fakeIpcMain();
  require('../lib/ipc/media-protocol-handler.cjs').registerMediaProtocol({
    protocol: { handle: noop },
    net: {},
    getConfig: () => ({}),
    collectMediaRoots: () => [],
  });
  assert.equal(calls.handle.length + calls.on.length, 0);
});

test('pipeline-run: 参数中心 project 随运行下发给产线服务(U1)', async () => {
  const handlers = new Map();
  const recordingIpcMain = { handle: (channel, fn) => handlers.set(channel, fn), on: () => {} };
  const config = { project: { llmModel: 'glm-5.3-flash', minTotal: 150, maxTotal: 300, maxOverlapPct: 60 } };
  const getStore = () => ({ get: () => config, patch: () => {} });
  let captured = null;
  require('../lib/ipc/pipeline-routes.cjs').registerPipelineRoutes({
    ipcMain: recordingIpcMain,
    getStore,
    repoRoot: process.cwd(),
    resolveWorkDir: () => '/tmp/workdir',
    pipelineService: {
      run: async (spec, options) => { captured = { spec, options }; return { ok: true }; },
      cancel: () => {},
    },
    readLlmKey: () => 'test-key',
    setCurrentSender: () => {},
  });

  const result = await handlers.get('desktop:pipeline-run')(
    { sender: {} },
    { allowUnready: true, jobId: 'j1', draftName: 'd', materialDir: 'D:/m' },
  );
  assert.equal(result.ok, true);
  assert.equal(captured.options.llmKey, 'test-key');
  // projectConfig 来自参数中心(store.project),随运行选项下发
  assert.equal(captured.options.projectConfig.llmModel, 'glm-5.3-flash');
  assert.equal(captured.options.projectConfig.minTotal, 150);
  assert.equal(captured.options.projectConfig.maxOverlapPct, 60);
  // 不占 spec 字段:由 service 从 options 注入,IPC 白名单不放宽
  assert.equal(captured.spec.projectConfig, undefined);
});
