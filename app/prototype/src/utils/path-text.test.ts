/**
 * PathText 中置省略纯函数测试。
 * 运行:pnpm --filter prototype test
 * 语义:超长路径保留头尾、中间 …;省略号占 1 字符预算;不超长原样返回。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { middleTruncatePath } from '../components/ui/path-text.tsx';

test('middleTruncatePath: 短于预算原样返回', () => {
  assert.equal(middleTruncatePath('C:\\a\\b.mp4', 20), 'C:\\a\\b.mp4');
  assert.equal(middleTruncatePath('C:\\a\\b.mp4', 11), 'C:\\a\\b.mp4');
});

test('middleTruncatePath: 超长时头尾均分、省略号占 1 字符预算', () => {
  const out = middleTruncatePath('E:\\materials\\show\\EP01\\video.mp4', 15);
  assert.equal(out.length, 15);
  assert.ok(out.includes('…'));
  assert.ok(out.startsWith('E:\\materials'.slice(0, 7)));
  assert.ok(out.endsWith('mp4'));
});

test('middleTruncatePath: 预算 1 只剩省略号,预算 0/负数防御', () => {
  assert.equal(middleTruncatePath('anything', 1), '…');
  assert.equal(middleTruncatePath('anything', 0), '…');
  assert.equal(middleTruncatePath('anything', -3), '…');
});

test('middleTruncatePath: 预算 2 = 首字符 + 省略号(无尾段)', () => {
  const out = middleTruncatePath('abcdef', 2);
  assert.equal(out, 'a…');
});
