/**
 * ffprobe 比例描述:实测宽高 → 真实比值,不再按「宽>=高」贴 16:9/9:16 二元标签。
 * 运行:cd muxi && node --test app/electron/lib/media.test.mjs
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const media = require('./media.cjs');

describe('describeAspect', () => {
  it('已导出为纯函数', () => {
    assert.equal(typeof media.describeAspect, 'function');
  });

  it('1882×1080 → 真实比值 ≈1.74:1,不含二元标签', () => {
    const aspect = media.describeAspect(1882, 1080);
    assert.match(aspect, /1\.74/);
    assert.doesNotMatch(aspect, /16:9|9:16/);
  });

  it('1080×1920 → ≈0.56:1,不含二元标签', () => {
    const aspect = media.describeAspect(1080, 1920);
    assert.match(aspect, /0\.56/);
    assert.doesNotMatch(aspect, /16:9|9:16/);
  });

  it('1920×1080 → ≈1.78:1(真值描述,不是硬编码标签)', () => {
    const aspect = media.describeAspect(1920, 1080);
    assert.match(aspect, /1\.78/);
    assert.doesNotMatch(aspect, /16:9|9:16/);
  });

  it('无效尺寸 → 空串,不造结论', () => {
    assert.equal(media.describeAspect(null, 0), '');
    assert.equal(media.describeAspect(0, 0), '');
    assert.equal(media.describeAspect(1882, null), '');
    assert.equal(media.describeAspect('1882', '1080'), '');
  });
});

describe('parseProbeResult:aspect 字段来自实测', () => {
  it('不再写死 16:9 / 9:16', () => {
    const payload = {
      streams: [{ codec_type: 'video', width: 1882, height: 1080, avg_frame_rate: '30/1' }],
      format: { duration: '120' },
    };
    const result = media.parseProbeResult(payload, 'C:\\素材\\1.mp4');
    assert.equal(result.widthHeightText, '1882×1080');
    assert.equal(result.aspect, media.describeAspect(1882, 1080));
    assert.doesNotMatch(result.aspect, /16:9|9:16/);
  });
});
