import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createUpdateService, compareVersions } = require('./update-service.cjs');

/** 构造被测服务：fetchLatestImpl 注入假 release 数据，绕开真实网络 */
const createHarness = ({ packaged = true, version = '0.0.27', token = '', fetchLatestImpl } = {}) => {
  const handlers = new Map();
  const logs = [];
  const patched = [];
  let fetchCalls = 0;
  const service = createUpdateService({
    app: { isPackaged: packaged, getVersion: () => version, getPath: () => 'C:/tmp/userData' },
    logger: { info: (msg, data) => logs.push(['info', msg, data]), warn: (msg, data) => logs.push(['warn', msg, data]) },
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    getMainWindow: () => null,
    getStore: () => ({ get: () => ({}), patch: (p) => patched.push(p) }),
    getGithubToken: () => token,
    setGithubToken: () => {},
    fetchLatestImpl:
      fetchLatestImpl ||
      (() => {
        fetchCalls += 1;
        return Promise.resolve({
          version: '0.0.28', tagName: 'v0.0.28', name: 'Release v0.0.28', notes: '',
          htmlUrl: 'https://example.com/release', asset: { id: 1, name: 'muxi-Setup-0.0.28.exe', size: 100, url: 'https://api.example.com/asset/1' },
        });
      }),
  });
  return { service, handlers, logs, fetchCalls: () => fetchCalls, patched };
};

describe('update-service', () => {
  it('compareVersions: 容忍 v 前缀与缺段，按语义比较', () => {
    assert.equal(compareVersions('v0.0.28', '0.0.27'), 1);
    assert.equal(compareVersions('0.0.27', 'v0.0.27'), 0);
    assert.equal(compareVersions('0.0.9', '0.0.10'), -1);
    assert.equal(compareVersions('1.0', '0.9.9'), 1);
  });

  it('开发态不做启动检查', async () => {
    const { service, fetchCalls } = createHarness({ packaged: false });
    assert.equal(await service.checkOnStartup(), null);
    assert.equal(fetchCalls(), 0);
  });

  it('启动检查失败只记录状态，不抛出阻断启动', async () => {
    const { handlers, logs } = createHarness({ packaged: true, fetchLatestImpl: () => Promise.reject(new Error('network down')) });
    const result = await handlers.get('desktop:update-check')();
    assert.equal(result.ok, true);
    assert.equal(result.state.state, 'error');
    assert.match(result.state.message, /network down/);
    assert.equal(logs.some(([level]) => level === 'warn'), true);
  });

  it('打包态检查发现新版本：available + 版本号', async () => {
    const { handlers } = createHarness({ packaged: true, version: '0.0.27' });
    const result = await handlers.get('desktop:update-check')();
    assert.equal(result.ok, true);
    assert.equal(result.state.state, 'available');
    assert.equal(result.state.latestVersion, '0.0.28');
    assert.equal(result.state.currentVersion, '0.0.27');
  });

  it('已是最新版本时返回 latest', async () => {
    const { handlers } = createHarness({
      packaged: true,
      version: '0.0.27',
      fetchLatestImpl: () => Promise.resolve({ version: '0.0.27', tagName: 'v0.0.27', name: '', notes: '', htmlUrl: '', asset: { id: 1, name: 'muxi-Setup-0.0.27.exe', size: 1, url: 'u' } }),
    });
    const result = await handlers.get('desktop:update-check')();
    assert.equal(result.state.state, 'latest');
  });

  it('release 里没有安装包时给出可读错误', async () => {
    const { handlers } = createHarness({ packaged: true, fetchLatestImpl: () => Promise.reject(new Error('最新 release 里没有 Windows 安装包')) });
    const result = await handlers.get('desktop:update-check')();
    assert.equal(result.state.state, 'error');
    assert.match(result.state.message, /没有 Windows 安装包/);
  });

  it('GitHub Token 掩码：只露前 6 后 4', async () => {
    const { handlers } = createHarness({ token: 'ghp_abcdef1234567890abcdef' });
    const result = await handlers.get('desktop:github-token-masked')();
    assert.equal(result.masked, 'ghp_ab••••••cdef');
  });

  it('自动检查开关写入 config.autoUpdate.enabled', async () => {
    const { handlers, patched } = createHarness({});
    const result = await handlers.get('desktop:update-config-set')(null, { autoCheck: false });
    assert.equal(result.autoCheck, false);
    assert.deepEqual(patched, [{ autoUpdate: { enabled: false } }]);
  });
});
