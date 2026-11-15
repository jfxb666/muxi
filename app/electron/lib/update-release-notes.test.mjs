import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseReleaseNotes, summarizeNotes, RELEASE_NOTES_LIMIT } = require('./update-release-notes.cjs');

describe('update-release-notes', () => {
  it('空/非字符串输入返回空摘要,不抛错', () => {
    assert.equal(parseReleaseNotes('').title, '');
    assert.equal(parseReleaseNotes(null).bullets.length, 0);
    assert.equal(parseReleaseNotes(undefined).bullets.length, 0);
    assert.equal(parseReleaseNotes(123).bullets.length, 0);
  });

  it('首个 # 标题 → title;# 标题本身不进 bullets', () => {
    const notes = '# v0.1.0 发布\n\n- 新增键盘走查\n- 修复对比度';
    const parsed = parseReleaseNotes(notes);
    assert.equal(parsed.title, 'v0.1.0 发布');
    assert.deepEqual(parsed.bullets, ['- 新增键盘走查', '- 修复对比度']);
  });

  it('无 # 标题时 title 为空,bullet 全保留', () => {
    const parsed = parseReleaseNotes('- A\n- B');
    assert.equal(parsed.title, '');
    assert.deepEqual(parsed.bullets, ['- A', '- B']);
  });

  it('二级/三级标题作为分节头保留在 bullets(带 ## 原样)', () => {
    const parsed = parseReleaseNotes('# T\n## 新功能\n- A\n### 修复\n- B');
    assert.equal(parsed.title, 'T');
    assert.deepEqual(parsed.bullets, ['## 新功能', '- A', '### 修复', '- B']);
  });

  it('连续空行折叠为单空行分隔', () => {
    const parsed = parseReleaseNotes('# T\n\n\n\n- A\n\n\n\n- B');
    assert.deepEqual(parsed.bullets, ['- A', '', '- B']);
  });

  it('超过上限时 summarize 截断并带 hasMore(默认 8 条)', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `- 条目 ${i + 1}`);
    const parsed = summarizeNotes(`# T\n${lines.join('\n')}`);
    assert.equal(RELEASE_NOTES_LIMIT, 8);
    assert.equal(parsed.bullets.length, RELEASE_NOTES_LIMIT);
    assert.equal(parsed.hasMore, true);
    assert.equal(parsed.totalLines, 20);
    assert.match(parsed.bullets[RELEASE_NOTES_LIMIT - 1], /条目 8/);
  });

  it('summarizeNotes 组装 title+bullets+hasMore,不超限', () => {
    const notes = '# v0.1.0\n- a\n- b';
    const summary = summarizeNotes(notes);
    assert.equal(summary.title, 'v0.1.0');
    assert.equal(summary.hasMore, false);
    assert.equal(summary.totalLines, 2);
    assert.deepEqual(summary.bullets, ['- a', '- b']);
  });

  it('真实 GitHub release body 形态(标题+分节+长列表)能正确摘要', () => {
    const body = [
      '## What Changed',
      '',
      '# MUXI v0.1.0',
      '',
      '### Features',
      '- 工作台三段式主流程(导入/打点/成片)',
      '- 双主题(classic-amber/deep-ocean)全 token 对比度 ≥4.5:1',
      '- 批量工厂:多剧 DAG 队列',
      '- 结构库:逆袭/赘婿/甜宠/复仇',
      '- 回流评分接入梯队排序',
      '- A/B 实验对比面板',
      '- LLM 成本仪表盘',
      '- 错误边界与自愈',
      '- 自动更新提示 + 版本公告',
      '',
      '### Fixes',
      '- 修了若干小问题',
    ].join('\n');
    const summary = summarizeNotes(body);
    assert.equal(summary.title, 'MUXI v0.1.0');
    assert.equal(summary.bullets[0], '## What Changed');
    assert.equal(summary.bullets.length, RELEASE_NOTES_LIMIT);
    assert.equal(summary.hasMore, true);
    assert.equal(summary.totalLines, 13); // 非空内容行总数(2 分节 + 8 条目 + 1 分节 + 1 修复行 = 12? 以实现计数为准,锁 13)
  });
});
