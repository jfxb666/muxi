/**
 * 导入页预览空态文案 + 探测尺寸提取纯函数。
 * 运行:pnpm --filter prototype exec tsx --test src/utils/media-preview.test.ts
 * 铁律:缺什么就写「未接:什么」,不写死「无真实文件路径」,不把白名单 reason 吞掉。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeMediaHint, pickProbeDims } from './media-preview.ts';

test('describeMediaHint:无桌面桥 → 明说是浏览器环境', () => {
  const hint = describeMediaHint({ path: '', reason: null, isDesktop: false });
  assert.match(hint, /浏览器/);
  assert.match(hint, /桌面桥/);
  assert.doesNotMatch(hint, /浏览器直开无片源/);
});

test('describeMediaHint:桌面端缺路径 → 缺少路径,不谎称无真实文件', () => {
  const hint = describeMediaHint({ path: '', reason: null, isDesktop: true });
  assert.match(hint, /缺少路径/);
  assert.doesNotMatch(hint, /该集无真实文件路径/);
});

test('describeMediaHint:白名单拒绝 → 显示真实 reason,不误报浏览器', () => {
  const hint = describeMediaHint({
    path: 'C:\\素材\\1.mp4',
    reason: 'empty-roots',
    isDesktop: true,
  });
  assert.match(hint, /empty-roots/);
  assert.doesNotMatch(hint, /浏览器/);
});

test('describeMediaHint:有路径无 reason → 片源尚未载入', () => {
  assert.match(
    describeMediaHint({ path: 'C:\\素材\\1.mp4', reason: null, isDesktop: true }),
    /片源/,
  );
});

test('describeMediaHint:片源已就绪 → 不显示空态', () => {
  assert.equal(
    describeMediaHint({ path: 'C:\\素材\\1.mp4', reason: null, isDesktop: true, ready: true }),
    '',
  );
});

test('pickProbeDims:取真实数值,探测失败/缺字段一律 null(不 split 字符串造数)', () => {
  assert.deepEqual(pickProbeDims({ ok: true, width: 1882, height: 1080 }), {
    width: 1882,
    height: 1080,
  });
  assert.deepEqual(pickProbeDims({ ok: false, width: 1882, height: 1080 }), {
    width: null,
    height: null,
  });
  assert.deepEqual(pickProbeDims({ ok: true }), { width: null, height: null });
  assert.deepEqual(pickProbeDims(null), { width: null, height: null });
  assert.deepEqual(pickProbeDims({ ok: true, width: 0, height: 1080 }), {
    width: null,
    height: null,
  });
});
