/**
 * 画布显示口径:只认实测宽高,不写死 1280×720 / 16:9。
 * 运行:pnpm --filter prototype exec tsx --test src/utils/canvas-display.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAspect,
  modeOf,
  resolveCanvasDisplay,
  mixHint,
} from './canvas-display.ts';

test('formatAspect:1882×1080 是 ≈1.74:1,不是 16:9', () => {
  const aspect = formatAspect(1882, 1080);
  assert.match(aspect, /1\.74/);
  assert.doesNotMatch(aspect, /16:9|9:16/);
});

test('formatAspect:实测恰为 16:9 时可化简出 16:9(真值,非硬编码标签)', () => {
  assert.match(formatAspect(1920, 1080), /16:9/);
  assert.match(formatAspect(1280, 720), /16:9/);
});

test('formatAspect:无效尺寸 → 未接', () => {
  assert.equal(formatAspect(0, 0), '未接');
  assert.equal(formatAspect(null, null), '未接');
  assert.equal(formatAspect(1882, null), '未接');
});

test('modeOf:取众数,同票数取高最大/宽最大(与 whMode / pick_canvas_fps 同口径)', () => {
  assert.deepEqual(
    modeOf([
      { width: 1882, height: 1080 },
      { width: 1882, height: 1080 },
      { width: 1920, height: 1080 },
    ]),
    { width: 1882, height: 1080 },
  );
  assert.deepEqual(
    modeOf([
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
    ]),
    { width: 1920, height: 1080 },
  );
  assert.equal(modeOf([]), null);
  assert.equal(modeOf([{ width: null, height: null }]), null);
});

test('resolveCanvasDisplay:优先产线 spec_draft.json 画布并标注来源', () => {
  const result = resolveCanvasDisplay({
    specCanvas: { width: 1882, height: 1080 },
    probeDims: [],
  });
  assert.equal(result.width, 1882);
  assert.equal(result.height, 1080);
  assert.match(result.source, /spec_draft\.json/);
  assert.match(result.aspect, /1\.74/);
});

test('resolveCanvasDisplay:无产物时退探测众数并注明尚未运行产线', () => {
  const result = resolveCanvasDisplay({
    specCanvas: null,
    probeDims: [
      { width: 1882, height: 1080 },
      { width: 1882, height: 1080 },
      { width: 1920, height: 1080 },
    ],
  });
  assert.equal(result.width, 1882);
  assert.equal(result.height, 1080);
  assert.match(result.source, /探测表众数/);
  assert.match(result.source, /未取得 spec_draft\.json/);
  // 不能断言产线状态:可能已跑过,只是产物尚未加载/缺失
  assert.doesNotMatch(result.source, /尚未运行产线/);
});

test('resolveCanvasDisplay:全无数据 → 留「未接/待探测」,不显示任何数字', () => {
  const result = resolveCanvasDisplay({ specCanvas: null, probeDims: [] });
  assert.equal(result.width, null);
  assert.equal(result.height, null);
  assert.equal(result.aspect, '未接');
  assert.match(result.source, /未接/);
});

test('mixHint:混档只提示不阻断,不写无执行代码支撑的结论', () => {
  const hint = mixHint([
    { width: 1882, height: 1080 },
    { width: 1920, height: 1080 },
  ]);
  assert.match(hint, /2 档/);
  assert.match(hint, /仅提示/);
  assert.match(hint, /不阻断/);
  assert.doesNotMatch(hint, /统一输出到|letterbox|不缩放|不裁切/);
});

test('mixHint:单档也如实说明', () => {
  assert.match(mixHint([{ width: 1882, height: 1080 }]), /单档|1 档/);
});
