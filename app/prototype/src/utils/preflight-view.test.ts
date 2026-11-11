/**
 * 预检四态视图决策:只有真实失败才阻断;「产线未跑」显示空态并给出出口。
 * 运行:pnpm --filter prototype exec tsx --test src/utils/preflight-view.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derivePreflightView } from './preflight-view.ts';

const readyReport = (fail = 0, warn = 0) => ({
  runState: 'ready' as const,
  summary: { pass: 10 - fail - warn, warn, fail, worst: 'warn' as const },
});

test('not-run 且无真实失败 → 不阻断,显示未运行空态与去跑产线出口', () => {
  const view = derivePreflightView({
    report: { runState: 'not-run', summary: { pass: 0, warn: 10, fail: 0, worst: 'warn' } },
    loading: false,
    offlineReason: null,
  });
  assert.equal(view.blocked, false);
  assert.equal(view.showEmpty, true);
  assert.equal(view.showGoRun, true);
  assert.match(view.footer, /尚未运行分析/);
  assert.doesNotMatch(view.footer, /存在失败项/);
});

test('真实 fail>0 → 阻断并提示处理', () => {
  const view = derivePreflightView({
    report: readyReport(1),
    loading: false,
    offlineReason: null,
  });
  assert.equal(view.blocked, true);
  assert.equal(view.showEmpty, false);
  assert.match(view.footer, /存在失败项/);
});

test('not-run 但出现真实失败 → 仍然阻断(真实失败优先)', () => {
  const view = derivePreflightView({
    report: { runState: 'not-run', summary: { pass: 0, warn: 9, fail: 1, worst: 'fail' } },
    loading: false,
    offlineReason: null,
  });
  assert.equal(view.blocked, true);
});

test('桌面桥缺失 → 如实标「未接」,不伪装成通过或失败', () => {
  const view = derivePreflightView({
    report: null,
    loading: false,
    offlineReason: '未接:浏览器预览没有桌面桥',
  });
  assert.equal(view.blocked, false);
  assert.match(view.footer, /未接/);
});

test('加载中 → 先不给继续', () => {
  const view = derivePreflightView({ report: null, loading: true, offlineReason: null });
  assert.equal(view.blocked, true);
  assert.match(view.footer, /计算中/);
});

test('ready 且只有警告 → 不阻断,且不谎称已自动处理', () => {
  const view = derivePreflightView({
    report: readyReport(0, 2),
    loading: false,
    offlineReason: null,
  });
  assert.equal(view.blocked, false);
  assert.match(view.footer, /不会自动处理/);
  assert.doesNotMatch(view.footer, /已自动处理|已按兜底执行/);
});

test('旧离线原因残留但已拿到真实报告 → 按报告判定,不再显示「未接」', () => {
  const view = derivePreflightView({
    report: {
      runState: 'not-run',
      summary: { pass: 0, warn: 10, fail: 0, worst: 'warn' },
      unrunCount: 5,
    },
    loading: false,
    offlineReason: '未接:上一次 IPC 失败',
  });
  assert.equal(view.showEmpty, true);
  assert.equal(view.showGoRun, true);
  assert.doesNotMatch(view.footer, /未接/);
});

test('runState=ready 但仍有未判定项 → 一样给出「去跑产线」出口', () => {
  const view = derivePreflightView({
    report: {
      runState: 'ready',
      summary: { pass: 5, warn: 5, fail: 0, worst: 'warn' },
      unrunCount: 5,
    },
    loading: false,
    offlineReason: null,
  });
  assert.equal(view.blocked, false);
  assert.equal(view.showEmpty, true);
  assert.equal(view.showGoRun, true);
});
