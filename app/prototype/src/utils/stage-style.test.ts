/**
 * 播放舞台比例:按实测宽高自适应,绝不退回写死的 16/9 或 9/16。
 * 运行:pnpm --filter prototype exec tsx --test src/utils/stage-style.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stageStyle } from './stage-style.ts';

test('stageStyle:视频元数据优先 → 1882 / 1080', () => {
  const style = stageStyle({ videoW: 1882, videoH: 1080, fullscreen: false });
  assert.equal(style.aspectRatio, '1882 / 1080');
});

test('stageStyle:元数据未就绪时退探测值', () => {
  const style = stageStyle({
    videoW: 0,
    videoH: 0,
    probeW: 1882,
    probeH: 1080,
    fullscreen: false,
  });
  assert.equal(style.aspectRatio, '1882 / 1080');
});

test('stageStyle:全屏不锁比例', () => {
  const style = stageStyle({ videoW: 1882, videoH: 1080, fullscreen: true });
  assert.equal(style.aspectRatio, undefined);
  assert.equal(style.maxHeight, undefined);
});

test('stageStyle:无可用尺寸 → 自适应(不设 aspectRatio),绝不写死 16/9', () => {
  const style = stageStyle({ videoW: null, videoH: null, fullscreen: false });
  assert.equal(style.aspectRatio, undefined);
});

test('stageStyle:竖屏 / 横屏 / 任意比例都不返回 16 / 9 或 9 / 16', () => {
  const cases = [
    { videoW: 1080, videoH: 1920 },
    { videoW: 1920, videoH: 1080 },
    { videoW: 1882, videoH: 1080 },
    { videoW: 4096, videoH: 2160 },
  ];
  for (const dims of cases) {
    const style = stageStyle({ ...dims, fullscreen: false });
    assert.notEqual(style.aspectRatio, '16 / 9');
    assert.notEqual(style.aspectRatio, '9 / 16');
  }
});

test('stageStyle:横竖用同一个高度上限,不再按画幅二分(避免竖屏舞台顶出首屏)', () => {
  const landscape = stageStyle({ videoW: 1920, videoH: 1080, fullscreen: false });
  const portrait = stageStyle({ videoW: 1080, videoH: 1920, fullscreen: false });
  assert.equal(landscape.maxHeight, portrait.maxHeight);
  assert.match(String(landscape.maxHeight), /vh/);
});
