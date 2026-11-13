import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createUpdateService } = require('./update-service.cjs');

const updaterOf = (overrides = {}) => ({
  on: () => {},
  ...overrides,
});

const createHarness = ({ packaged = true, updater = updaterOf() } = {}) => {
  const handlers = new Map();
  const logs = [];
  const service = createUpdateService({
    app: { isPackaged: packaged },
    logger: { info: (msg, data) => logs.push(['info', msg, data]), warn: (msg, data) => logs.push(['warn', msg, data]) },
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    updater,
  });
  return { service, handlers, logs };
};

describe('update-service', () => {
  it('electron-updater 不可用时静默降级，不注册假更新', () => {
    const { service, handlers } = createHarness({ packaged: false, updater: null });
    assert.equal(service.available(), false);
    assert.equal(handlers.has('desktop:update-check'), true);
  });

  it('启动检查失败只记录状态，不抛出阻断启动', async () => {
    const updater = updaterOf({
      checkForUpdates: async () => {
        throw new Error('network down');
      },
    });
    const previous = process.env.MUXI_AUTO_UPDATE;
    process.env.MUXI_AUTO_UPDATE = '1';
    try {
      const { service, logs } = createHarness({ packaged: true, updater });
      const status = await service.checkOnStartup();
      assert.equal(status.state, 'error');
      assert.match(status.message, /network down/);
      assert.equal(logs.some(([level]) => level === 'warn'), true);
    } finally {
      if (previous === undefined) delete process.env.MUXI_AUTO_UPDATE;
      else process.env.MUXI_AUTO_UPDATE = previous;
    }
  });

  it('开发态手动检查返回可读原因而不是抛出', async () => {
    const updater = updaterOf({ checkForUpdates: async () => ({ updateInfo: { version: '1.0.1' } }) });
    const { handlers } = createHarness({ packaged: false, updater });
    const result = await handlers.get('desktop:update-check')();
    assert.equal(result.ok, false);
    assert.match(result.reason, /开发态/);
  });

  it('打包态检查成功返回版本号', async () => {
    const updater = updaterOf({ checkForUpdates: async () => ({ updateInfo: { version: '0.0.27' } }) });
    const { handlers } = createHarness({ packaged: true, updater });
    const result = await handlers.get('desktop:update-check')();
    assert.equal(result.ok, true);
    assert.equal(result.version, '0.0.27');
  });
});
