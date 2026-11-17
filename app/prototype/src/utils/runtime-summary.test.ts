import assert from 'node:assert/strict';
import test from 'node:test';
import { runtimeSummaryText } from './runtime-summary';

const pass = { worst: 'pass' as const, warn: 0, fail: 0 };

test('环境 pass 且无分析任务 → 可以出片', () => {
  assert.equal(
    runtimeSummaryText({ env: pass, analyze: null }),
    '环境就绪 · 可以出片',
  );
});

test('分析中带真实进度 → 显示 current/total，不含虚构剩余时间', () => {
  const text = runtimeSummaryText({
    env: pass,
    analyze: { current: 3, total: 5 },
  });
  assert.equal(text, '环境就绪 · 分析 3/5 集');
  assert.doesNotMatch(text, /分钟|秒|剩/);
});

test('env 有 warn/fail → 提示建议修复项数', () => {
  const text = runtimeSummaryText({
    env: { worst: 'warn', warn: 2, fail: 1 },
    analyze: null,
  });
  assert.equal(text, '环境就绪 · 3 项建议修复');
});

test('字段缺失 → 保守默认，不编造', () => {
  assert.equal(runtimeSummaryText({ env: null, analyze: null }), '正在准备运行环境…');
});

test('分析进度 total 为 0 时退化为仅状态，不显示 0/0', () => {
  const text = runtimeSummaryText({
    env: pass,
    analyze: { current: 0, total: 0 },
  });
  assert.equal(text, '环境就绪 · 可以出片');
});

test('env fail 时用严肃措辞', () => {
  const text = runtimeSummaryText({
    env: { worst: 'fail', warn: 1, fail: 2 },
    analyze: null,
  });
  assert.equal(text, '环境待修复 · 3 项建议修复');
});

test('优先级：环境有问题时先报问题，分析进度让位', () => {
  const text = runtimeSummaryText({
    env: { worst: 'warn', warn: 1, fail: 0 },
    analyze: { current: 3, total: 5 },
  });
  assert.equal(text, '环境就绪 · 1 项建议修复');
});
