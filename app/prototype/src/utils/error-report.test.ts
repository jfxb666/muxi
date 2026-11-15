/**
 * W6.3 错误边界与自愈:崩溃报告纯逻辑测试(测试先行)。
 * 运行:npx tsx --test src/utils/error-report.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildErrorReport,
  errorDigest,
  errorKind,
  ERROR_KIND_PIPELINE,
  ERROR_KIND_RENDERER,
  ERROR_KIND_UNKNOWN,
  MAX_STACK_CHARS,
  MAX_MESSAGE_CHARS,
  recentErrors,
  pushRecentError,
  resetRecentErrors,
} from './error-report';

const makeError = (message: string, stack?: string): Error => {
  const error = new Error(message);
  if (stack !== undefined) error.stack = stack;
  return error;
};

test('errorKind:产线阶段错误归 pipeline,组件错误归 renderer,其余 unknown', () => {
  assert.equal(errorKind(new Error('pipeline stage draft failed')), ERROR_KIND_PIPELINE);
  assert.equal(errorKind(new Error('渲染组件渲染崩溃')), ERROR_KIND_RENDERER);
  assert.equal(errorKind(makeError('some random failure')), ERROR_KIND_UNKNOWN);
  assert.equal(errorKind('裸字符串错误'), ERROR_KIND_UNKNOWN);
  assert.equal(errorKind(null), ERROR_KIND_UNKNOWN);
});

test('errorKind:错误对象携带 stage/runStage 时归产线(证据优先于关键词)', () => {
  const tagged = Object.assign(new Error('boom'), { stage: 'draft' });
  assert.equal(errorKind(tagged), ERROR_KIND_PIPELINE);
});

test('errorDigest:同一错误重复归并,不同错误分开;上限 20 条', () => {
  resetRecentErrors();
  const first = pushRecentError(makeError('产线建稿失败', 'Error: x\n at run (pipeline.js:1)'));
  const dup = pushRecentError(makeError('产线建稿失败', 'Error: x\n at run (pipeline.js:1)'));
  assert.equal(first.id, dup.id, '同 message+stack 指纹应复用同一条目');
  assert.equal(first.count, 2);
  pushRecentError(makeError('另一种错误'));
  assert.equal(recentErrors().length, 2);
  for (let i = 0; i < 30; i += 1) pushRecentError(makeError(`批量错误 ${i}`));
  assert.ok(recentErrors().length <= 20, '环形缓冲应封顶 20 条');
  resetRecentErrors();
  assert.equal(recentErrors().length, 0);
});

test('buildErrorReport:承载 kind/message/digest/time/page/stack 截断与 recent 摘要', () => {
  resetRecentErrors();
  const longStack = `Error: 产线未写出 result.json\n${Array.from({ length: 200 }, (_, i) => `    at fn${i} (pipeline.js:${i})`).join('\n')}`;
  const error = makeError('产线未写出 result.json', longStack);
  pushRecentError(error);
  const report = buildErrorReport({
    error,
    page: 'oneclick',
    projectName: '沈总的掌心宠',
    stage: 3,
    extra: { runStage: 'draft', runPercent: 60 },
  });
  assert.equal(report.kind, ERROR_KIND_PIPELINE);
  assert.ok(report.message.length <= MAX_MESSAGE_CHARS);
  assert.ok(report.stack.length <= MAX_STACK_CHARS, 'stack 应截断到上限');
  assert.equal(report.page, 'oneclick');
  assert.equal(report.projectName, '沈总的掌心宠');
  assert.equal(report.stage, 3);
  assert.deepEqual(report.extra, { runStage: 'draft', runPercent: 60 });
  assert.ok(report.digest.length > 0);
  assert.ok(report.occurredAt.length > 0);
  assert.equal(report.recent.length, 1);
  assert.equal(report.recent[0].count, 2, 'pushRecentError + buildErrorReport 各记一次,同指纹归并');
  // 纯函数:同一入参两次构建,message/digest 稳定(时间戳之外字段一致)
  const again = buildErrorReport({ error, page: 'oneclick', projectName: '沈总的掌心宠', stage: 3 });
  assert.equal(again.message, report.message);
  assert.equal(again.digest, report.digest);
  resetRecentErrors();
});

test('buildErrorReport:空工程名/无 stack/无 extra 也能生成完整可用报告', () => {
  resetRecentErrors();
  const bare = makeError('组件崩了');
  bare.stack = '';
  const report = buildErrorReport({ error: bare, page: 'start' });
  assert.equal(report.kind, ERROR_KIND_RENDERER);
  assert.equal(report.projectName, '');
  assert.equal(report.stage, null);
  assert.deepEqual(report.extra, {});
  assert.equal(report.stack, '');
  assert.equal(report.recent.length, 1);
  resetRecentErrors();
});
