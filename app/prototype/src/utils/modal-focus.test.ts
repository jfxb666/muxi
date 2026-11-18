/**
 * 弹窗开关必须把焦点交还给触发按钮。
 * 现网风险:点遮罩关闭走 onClose 时,鼠标 mousedown 已经把 activeElement 移走,
 * 若 restoreFocus 依赖"当前焦点仍在弹窗内"再回焦,键盘用户会落到 <body>。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createModalFocusSession } from '../components/lumen/modal-focus';

function makeSession() {
  const calls: string[] = [];
  const trigger = { focus: () => calls.push('trigger') } as unknown as HTMLElement;
  const dialog = { querySelectorAll: () => [], focus: () => calls.push('dialog') } as unknown as HTMLElement;
  const session = createModalFocusSession(dialog, trigger);
  return { calls, session };
}

test('打开时先聚焦弹窗', () => {
  const { calls } = makeSession();
  assert.deepEqual(calls, ['dialog']);
});

test('关闭时回焦到触发按钮,不管当前焦点在哪', () => {
  const { calls, session } = makeSession();
  calls.length = 0;
  // 模拟点遮罩:焦点已被移出弹窗(甚至已落到 <body>)
  (globalThis as { document?: unknown }).document = {
    activeElement: { focus: () => calls.push('body') },
    body: { focus: () => calls.push('body') },
  };
  session.restoreFocus();
  assert.deepEqual(calls, ['trigger'], '焦点必须回到触发按钮,而不是让给 <body>');
  delete (globalThis as { document?: unknown }).document;
});

test('每次关闭都回焦到触发按钮', () => {
  const { calls, session } = makeSession();
  calls.length = 0;
  session.restoreFocus();
  session.restoreFocus();
  assert.deepEqual(calls, ['trigger', 'trigger']);
});