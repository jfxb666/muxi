/**
 * 快捷键解析器测试(Task 8 / v5 创新 1):纯函数,不依赖 DOM。
 * 固定互斥前提:输入聚焦只吞普通键(Esc 关闭类放行,P2-2)、模态开启只认 Esc 与 ?、生成中锁交互(P1-1)。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveShortcut, type ShortcutEnv } from './shortcuts';

const env = (patch: Partial<ShortcutEnv> = {}): ShortcutEnv => ({
  inputFocused: false,
  modalOpen: false,
  stage: 2,
  stageUnlocked: true,
  generating: false,
  ...patch,
});

const ev = (key: string, patch: Record<string, unknown> = {}) => ({ key, ...patch });

test('数字 1/2/3 切换阶段(解锁且非生成中)', () => {
  assert.equal(resolveShortcut(ev('1'), env({ stage: 2 })), 'stage-1');
  assert.equal(resolveShortcut(ev('2'), env({ stage: 1 })), 'stage-2');
  assert.equal(resolveShortcut(ev('3'), env({ stage: 1 })), 'stage-3');
});

test('阶段未解锁时数字不生效', () => {
  assert.equal(resolveShortcut(ev('2'), env({ stageUnlocked: false })), null);
  assert.equal(resolveShortcut(ev('3'), env({ stageUnlocked: false })), null);
});

test('生成中(识别/合成)锁阶段切换', () => {
  assert.equal(resolveShortcut(ev('3'), env({ generating: true })), null);
});

test('输入聚焦时一律不拦截,含 Esc(P2-2 不吞 Esc)', () => {
  assert.equal(resolveShortcut(ev('Escape'), env({ inputFocused: true })), null);
  assert.equal(resolveShortcut(ev('2'), env({ inputFocused: true })), null);
  assert.equal(resolveShortcut(ev(' '), env({ inputFocused: true })), null);
  assert.equal(resolveShortcut(ev('h'), env({ inputFocused: true })), null);
});

test('输入聚焦时 Esc 放行关闭弹层,其余仍被吞(M3)', () => {
  assert.equal(resolveShortcut(ev('Escape'), env({ inputFocused: true, modalOpen: true })), 'close-overlay');
  assert.equal(resolveShortcut(ev('Escape'), env({ inputFocused: true })), null);
  assert.equal(resolveShortcut(ev('?'), env({ inputFocused: true, modalOpen: true })), null);
  assert.equal(resolveShortcut(ev('2'), env({ inputFocused: true, modalOpen: true })), null);
});

test('模态开启时 Esc 关闭、? 开关本帮助,其余不拦截(M4)', () => {
  assert.equal(resolveShortcut(ev('Escape'), env({ modalOpen: true })), 'close-overlay');
  assert.equal(resolveShortcut(ev('?'), env({ modalOpen: true })), 'help');
  assert.equal(resolveShortcut(ev('2'), env({ modalOpen: true })), null);
  assert.equal(resolveShortcut(ev('h'), env({ modalOpen: true })), null);
  assert.equal(resolveShortcut(ev(' '), env({ modalOpen: true })), null);
});

test('? 打开帮助(非模态时)', () => {
  assert.equal(resolveShortcut(ev('?'), env()), 'help');
  assert.equal(resolveShortcut(ev('/'), env()), null);
});

test('第二阶段 H/K 加高光/钩子', () => {
  assert.equal(resolveShortcut(ev('h'), env({ stage: 3 })), 'add-highlight');
  assert.equal(resolveShortcut(ev('H'), env({ stage: 3 })), 'add-highlight');
  assert.equal(resolveShortcut(ev('k'), env({ stage: 3 })), 'add-hook');
  assert.equal(resolveShortcut(ev('K'), env({ stage: 3 })), 'add-hook');
});

test('非第二阶段 H/K 不生效', () => {
  assert.equal(resolveShortcut(ev('h'), env({ stage: 1 })), null);
  assert.equal(resolveShortcut(ev('k'), env({ stage: 4 })), null);
});

test('第二阶段 Delete/Backspace 删点,生成中锁定', () => {
  assert.equal(resolveShortcut(ev('Delete'), env({ stage: 3 })), 'delete-point');
  assert.equal(resolveShortcut(ev('Backspace'), env({ stage: 3 })), 'delete-point');
  assert.equal(resolveShortcut(ev('Delete'), env({ stage: 3, generating: true })), null);
});

test('Ctrl/Cmd+Z 撤销(③打点 / ④⑤组合,生成中锁定)', () => {
  assert.equal(resolveShortcut(ev('z', { ctrlKey: true }), env({ stage: 3 })), 'undo');
  assert.equal(resolveShortcut(ev('z', { ctrlKey: true }), env({ stage: 4 })), 'undo');
  assert.equal(resolveShortcut(ev('z', { metaKey: true }), env({ stage: 5 })), 'undo');
  assert.equal(resolveShortcut(ev('z', { ctrlKey: true, shiftKey: true }), env({ stage: 4 })), null);
  assert.equal(resolveShortcut(ev('z', { ctrlKey: true }), env({ stage: 2 })), null);
});

test('空格 = 播放/暂停(第二、三阶段,生成中锁定)', () => {
  assert.equal(resolveShortcut(ev(' '), env({ stage: 3 })), 'toggle-play');
  assert.equal(resolveShortcut(ev(' '), env({ stage: 4 })), 'toggle-play');
  assert.equal(resolveShortcut(ev(' '), env({ stage: 1 })), null);
  assert.equal(resolveShortcut(ev(' '), env({ stage: 4, generating: true })), null);
});

test('Alt 组合不占用', () => {
  assert.equal(resolveShortcut(ev('2', { altKey: true }), env()), null);
  assert.equal(resolveShortcut(ev('h', { altKey: true }), env({ stage: 3 })), null);
});

test('无关按键返回 null', () => {
  assert.equal(resolveShortcut(ev('a'), env()), null);
  assert.equal(resolveShortcut(ev('F5'), env()), null);
});
