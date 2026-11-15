/**
 * 白话文案测试(W3.3 E3/E2,测试先行):
 * 1) 错误码/关键词 → {人话, 自救动作} 映射(ffmpeg 缺失→一键配置;key 无效→去设置);
 * 2) 进度阶段文案「分析中 · 第 3/12 集」——进度不再只有百分比。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ERROR_CODE_MEANING,
  progressStageText,
  selfHelpFor,
  splitErrorCode,
} from '../components/settings/plain-copy';

test('ffmpeg/ffprobe/运行组件缺失 → 人话 + 一键配置(fix-env)', () => {
  for (const raw of [
    '没有找到 ffmpeg,无法处理视频',
    'FFprobe 未安装',
    '运行环境还没就绪: 视频处理组件、运行组件',
  ]) {
    const help = selfHelpFor(raw);
    assert.ok(help, raw);
    assert.equal(help!.action?.kind, 'fix-env', raw);
    assert.equal(help!.action?.label, '一键配置', raw);
    assert.ok(help!.text.length > 0, raw);
  }
});

test('API Key 无效/未配置 → 人话 + 去设置(open-settings)', () => {
  for (const raw of ['API Key 无效,请检查', 'key 未配置', '密钥已过期', 'LLM 鉴权失败(401)']) {
    const help = selfHelpFor(raw);
    assert.ok(help, raw);
    assert.equal(help!.action?.kind, 'open-settings', raw);
    assert.equal(help!.action?.label, '去设置', raw);
  }
});

test('E-7001 目录不可写 → 去设置目录,人话取错误码含义', () => {
  const help = selfHelpFor('该目录不可写(E-7001)');
  assert.equal(help?.action?.kind, 'open-settings');
  assert.equal(help?.action?.label, '去设置目录');
  assert.equal(help?.text, ERROR_CODE_MEANING['E-7001']);
});

test('E-7002 缺组件 → 一键配置;E-7003/E-7004 → 重试生成', () => {
  assert.equal(selfHelpFor('组件缺失(E-7002)')?.action?.kind, 'fix-env');
  assert.equal(selfHelpFor('上一步失败(E-7003)')?.action?.kind, 'retry');
  assert.equal(selfHelpFor('素材读取失败(E-7004)')?.action?.kind, 'retry');
});

test('未知错误 → 只回原文不给动作;空文本 → null', () => {
  const help = selfHelpFor('发生了未知错误');
  assert.equal(help?.text, '发生了未知错误');
  assert.equal(help?.action, undefined);
  assert.equal(selfHelpFor(''), null);
});

test('splitErrorCode 回归:E-7001 拆出 code 与含义(不改既有行为)', () => {
  const parsed = splitErrorCode('该目录不可写(E-7001)');
  assert.equal(parsed.code, 'E-7001');
  assert.equal(parsed.meaning, ERROR_CODE_MEANING['E-7001']);
  assert.ok(!parsed.text.includes('E-7001'));
});

test('progressStageText:分析中 · 第 3/12 集', () => {
  assert.equal(progressStageText({ label: '分析中', current: 3, total: 12 }), '分析中 · 第 3/12 集');
});

test('progressStageText:0 进度不带「第」,超界收敛,无总数只给阶段名,单位可换', () => {
  assert.equal(progressStageText({ label: '分析中', current: 0, total: 12 }), '分析中 · 0/12 集');
  assert.equal(progressStageText({ label: '分析中', current: 15, total: 12 }), '分析中 · 第 12/12 集');
  assert.equal(progressStageText({ label: '分析中', current: 0, total: 0 }), '分析中');
  assert.equal(progressStageText({ label: '识别字幕', current: 2, total: 5, unit: '批' }), '识别字幕 · 第 2/5 批');
});
