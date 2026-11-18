import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { comboEstimateArgs } = require('./ipc/project-routes.cjs');

const BASE = { work: 'W:/work', configPath: 'W:/work/project.json' };

describe('comboEstimateArgs: v3.1 候选三态的 CLI 参数契约', () => {
  it('未传 pointIds 不加 --point-ids,与旧行为完全一致', () => {
    const { args, error } = comboEstimateArgs({ ...BASE });
    assert.equal(error, undefined);
    assert.deepEqual(args, ['--estimate', '--work', BASE.work, '--config', BASE.configPath]);
  });

  it("pointIds ['hp_1'] 只序列化该 ID", () => {
    const { args, error } = comboEstimateArgs({ ...BASE, pointIds: ['hp_1'] });
    assert.equal(error, undefined);
    const i = args.indexOf('--point-ids');
    assert.ok(i > 0, '必须携带 --point-ids');
    assert.deepEqual(JSON.parse(args[i + 1]), ['hp_1']);
  });

  it('pointIds [] 保持显式空集,不回退全部点', () => {
    const { args, error } = comboEstimateArgs({ ...BASE, pointIds: [] });
    assert.equal(error, undefined);
    const i = args.indexOf('--point-ids');
    assert.ok(i > 0);
    assert.deepEqual(JSON.parse(args[i + 1]), []);
  });

  it('overrides 保持 --override 旧行为(白名单参数,不落盘)', () => {
    const { args, error } = comboEstimateArgs({ ...BASE, overrides: { minTotal: 120 } });
    assert.equal(error, undefined);
    const i = args.indexOf('--override');
    assert.ok(i > 0);
    assert.deepEqual(JSON.parse(args[i + 1]), { minTotal: 120 });
  });

  it('pointIds 非数组/含非字符串/空白串给可读错误,不产出 CLI 参数', () => {
    for (const bad of ['hp_1', [1, 2], ['  '], null, 42]) {
      const { args, error } = comboEstimateArgs({ ...BASE, pointIds: bad });
      assert.match(String(error), /pointIds/);
      assert.equal(args, undefined);
    }
  });
});
