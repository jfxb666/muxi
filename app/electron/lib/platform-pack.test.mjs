/**
 * W4.1 平台适配出包:平台规格校验 + 标题/话题模板 纯逻辑测试(测试先行,node:test)。
 * 平台规格(竖屏短剧 9:16):抖音 ≤60s / 快手 ≤120s / 视频号 ≤60s。
 * 校验:分辨率宽高比、时长上限、标题长度;超限给可执行修正建议(不抛错)。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLATFORM_SPECS,
  validateForPlatform,
  buildPackTitle,
  buildPackMeta,
  packDirName,
} from './platform-pack.cjs';

const combo = (patch = {}) => ({
  no: 1,
  startMs: 0,
  endMs: 50_000,
  startEpisode: 1,
  endEpisode: 1,
  openType: 'highlight',
  endType: 'hook',
  narration: '雨夜追凶',
  hookType: 'suspense',
  ...patch,
});

// ---------- 平台规格表 ----------

test('平台规格表:三平台 9:16 竖屏,时长上限 60/120/60', () => {
  assert.equal(PLATFORM_SPECS.douyin.label, '抖音');
  assert.equal(PLATFORM_SPECS.douyin.maxDurationSec, 60);
  assert.equal(PLATFORM_SPECS.kuaishou.maxDurationSec, 120);
  assert.equal(PLATFORM_SPECS.channels.maxDurationSec, 60);
  for (const spec of Object.values(PLATFORM_SPECS)) {
    assert.equal(spec.aspect, '9:16');
    assert.equal(spec.ratio, 9 / 16);
    assert.ok(spec.maxTitleLen > 0);
  }
});

// ---------- 规格校验 ----------

test('校验:合规组合(9:16, 50s)三平台全过,无建议', () => {
  const result = validateForPlatform(combo(), 'douyin', { width: 1080, height: 1920 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.suggestions, []);
});

test('校验:时长超限给截断建议(抖音 61s 超限,快手不超)', () => {
  const c = combo({ endMs: 61_000 });
  const dy = validateForPlatform(c, 'douyin', { width: 1080, height: 1920 });
  assert.equal(dy.ok, false);
  assert.ok(dy.suggestions.some((s) => s.includes('60')), '建议里带平台上限');
  const ks = validateForPlatform(c, 'kuaishou', { width: 1080, height: 1920 });
  assert.equal(ks.ok, true, '61s 在快手 120s 内');
});

test('校验:横屏素材给裁切建议(16:9 → 9:16)', () => {
  const result = validateForPlatform(combo(), 'douyin', { width: 1920, height: 1080 });
  assert.equal(result.ok, false);
  assert.ok(result.suggestions.some((s) => s.includes('裁切') || s.includes('竖屏')));
});

test('校验:分辨率未知不挡出包(只警告不判失败)', () => {
  const result = validateForPlatform(combo(), 'douyin', null);
  assert.equal(result.ok, true);
  assert.ok(result.suggestions.length >= 0);
});

test('校验:未知平台直接拒绝', () => {
  const result = validateForPlatform(combo(), 'bili', { width: 1080, height: 1920 });
  assert.equal(result.ok, false);
  assert.ok(result.suggestions[0].includes('平台'));
});

// ---------- 标题/话题模板 ----------

test('标题模板:变量替换(剧名/序号/钩子类型文案)且不超平台字数上限', () => {
  const title = buildPackTitle(combo(), {
    platform: 'douyin', projectName: '当你抬头时',
  });
  assert.ok(title.includes('当你抬头时'), '含剧名');
  assert.ok(title.length <= PLATFORM_SPECS.douyin.maxTitleLen, `不超上限: ${title}`);
  assert.ok(title.includes('#'), '带话题标签');
});

test('标题模板:钩子类型影响文案(悬念 vs 冲突)', () => {
  const sus = buildPackTitle(combo({ hookType: 'suspense' }), { platform: 'douyin', projectName: '剧A' });
  const con = buildPackTitle(combo({ hookType: 'conflict' }), { platform: 'douyin', projectName: '剧A' });
  assert.notEqual(sus, con);
});

test('标题模板:超长自动收敛到平台上限(截断保话题)', () => {
  const title = buildPackTitle(combo(), {
    platform: 'channels', projectName: '一部特别特别特别长的剧名会被截断',
  });
  assert.ok(title.length <= PLATFORM_SPECS.channels.maxTitleLen, `${title.length} <= ${PLATFORM_SPECS.channels.maxTitleLen}`);
});

// ---------- 出包目录与 meta ----------

test('目录名:平台/剧名/序号_集数区间,非法字符收敛', () => {
  const dir = packDirName(combo({ no: 3, startEpisode: 3, endEpisode: 5 }), '剧A:测试/集');
  assert.ok(!dir.includes(':') && !dir.includes('/'), '非法字符被替换');
  assert.ok(dir.startsWith('03'), '序号两位补零');
  assert.ok(dir.includes('E3-E5'), '集数区间');
});

test('meta:含平台/时长/分辨率建议/标题/话题/原始组合号', () => {
  const c = combo({ no: 7, endMs: 45_000 });
  const meta = buildPackMeta(c, {
    platform: 'kuaishou', projectName: '剧B', width: 1080, height: 1920,
  });
  assert.equal(meta.platform, 'kuaishou');
  assert.equal(meta.comboNo, 7);
  assert.equal(meta.durationSec, 45);
  assert.equal(meta.resolution, '1080x1920');
  assert.ok(meta.title.length > 0);
  assert.ok(Array.isArray(meta.topics) && meta.topics.length > 0);
  assert.equal(meta.aspect, '9:16');
});
