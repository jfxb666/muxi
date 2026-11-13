/**
 * probe-directory 成功后必须把真实素材目录回写 materialRoot,否则 media:// 白名单
 * 四个根全空 → desktop:media-url 永远返回 empty-roots,导入页接上播放器也播不了。
 * 运行:cd muxi && node --test app/electron/lib/media-root.test.mjs
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { applyProbeRoot, resolveProbeTarget } = require('./media-root.cjs');
const { isAllowedMediaPath } = require('./media-protocol.cjs');

/** 与当前进程同盘符的绝对路径(白名单 drive-mismatch 校验用) */
const root = path.join(path.parse(process.cwd()).root, 'MUXI-preview-fixture');
const file = path.join(root, '1.mp4');

describe('applyProbeRoot:只用主进程列出的真实目录回写,不造根', () => {
  it('探测成功且 dir 非空 → 返回 materialRoot patch', () => {
    const config = { paths: { materialRoot: '', endingRoot: 'D:\\endings' } };
    assert.deepEqual(applyProbeRoot(config, { ok: true, dir: root }), {
      paths: { materialRoot: root },
    });
  });

  it('纯函数:不修改传入 config', () => {
    const config = { paths: { materialRoot: '' } };
    applyProbeRoot(config, { ok: true, dir: root });
    assert.deepEqual(config, { paths: { materialRoot: '' } });
  });

  it('失败 / 空 dir / 空白 dir / 非对象 → null(不写空值、不伪造根)', () => {
    assert.equal(applyProbeRoot({}, { ok: false, dir: '' }), null);
    assert.equal(applyProbeRoot({}, { ok: true, dir: '' }), null);
    assert.equal(applyProbeRoot({}, { ok: true, dir: '   ' }), null);
    assert.equal(applyProbeRoot({}, null), null);
    assert.equal(applyProbeRoot(null, { ok: true, dir: root }), null);
  });
});

describe('resolveProbeTarget:两代渲染入参规范化(legacy 字符串 / { path, adopt? })', () => {
  it('legacy 目录字符串 → dir 原样透传、adopt 缺省(现状不变)', () => {
    assert.deepEqual(resolveProbeTarget('D:\\剧\\EP01'), { dir: 'D:\\剧\\EP01', adopt: undefined });
    assert.deepEqual(resolveProbeTarget(''), { dir: '', adopt: undefined });
  });

  it('新契约对象 → 取 path 与 adopt,不掺默认值(缺省/true/false 如实透传)', () => {
    assert.deepEqual(resolveProbeTarget({ path: 'D:\\a', adopt: false }), { dir: 'D:\\a', adopt: false });
    assert.deepEqual(resolveProbeTarget({ path: 'D:\\a', adopt: true }), { dir: 'D:\\a', adopt: true });
    assert.deepEqual(resolveProbeTarget({ path: 'D:\\a' }), { dir: 'D:\\a', adopt: undefined });
  });

  it('数组 / null / undefined → 原样透传,沿用 listEpisodes 既有口径', () => {
    assert.deepEqual(resolveProbeTarget(null), { dir: null, adopt: undefined });
    assert.deepEqual(resolveProbeTarget(undefined), { dir: undefined, adopt: undefined });
    assert.deepEqual(resolveProbeTarget(['D:\\x']), { dir: ['D:\\x'], adopt: undefined });
  });
});

describe('与 media:// 白名单联动:回写前后行为必须不同', () => {
  it('未回写(roots 为空)→ empty-roots', () => {
    const result = isAllowedMediaPath(file, []);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'empty-roots');
  });

  it('回写后分集文件通过白名单', () => {
    const patch = applyProbeRoot({}, { ok: true, dir: root });
    const result = isAllowedMediaPath(file, [patch.paths.materialRoot]);
    assert.equal(result.ok, true);
    assert.ok(result.normalized);
  });
});
