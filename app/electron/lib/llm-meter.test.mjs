'use strict';
// llm-meter.test.mjs — W4.5 LLM 成本仪表盘测试先行:
// ai_status.json 的批次/耗时按剧累计 token/费用;坏数据(缺字段/负数/非数)如实不计;
// 单价表未知模型 → tokensOnly(费用 null),前端如实显示「—」。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  estimateCost,
  recordLlmUsage,
  loadLlmUsage,
  llmUsageSummary,
} = require('./llm-meter.cjs');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'llm-meter-'));

test('estimateCost:已知模型按单价表计费;未知模型 → 费用 null(tokensOnly)', () => {
  // glm-5.3-flash: ¥0.002/千 tok(示例单价) → (1000+2000)/1000*0.002 = 0.006
  const cost = estimateCost({ model: 'glm-5.3-flash', promptTokens: 1000, completionTokens: 2000 });
  assert.ok(cost !== null && cost > 0);
  // 未知模型不编价:费用 null,token 仍计
  assert.equal(estimateCost({ model: 'not-a-model', promptTokens: 10, completionTokens: 5 }), null);
  // 非法 token 数 → null
  assert.equal(estimateCost({ model: 'glm-5.3-flash', promptTokens: -1, completionTokens: 0 }), null);
});

test('recordLlmUsage:一次调用 → 本剧与累计都落账;耗时/批次一并记录', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'llm-usage.json');
    recordLlmUsage(file, {
      projectId: 'proj-a', projectTitle: '剧A',
      model: 'glm-5.3-flash', promptTokens: 1000, completionTokens: 2000,
      durationMs: 3000, batches: 2, episodes: 3,
    });
    const loaded = loadLlmUsage(file);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.total.calls, 1);
    assert.equal(loaded.total.promptTokens, 1000);
    assert.equal(loaded.total.completionTokens, 2000);
    assert.equal(loaded.total.durationMs, 3000);
    assert.equal(loaded.total.batches, 2);
    assert.ok(loaded.total.cost > 0);
    const project = loaded.projects.find((p) => p.projectId === 'proj-a');
    assert.ok(project);
    assert.equal(project.calls, 1);
    assert.equal(project.promptTokens, 1000);
    assert.equal(project.durationMs, 3000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('recordLlmUsage:同一剧多次调用累计;不同剧分开统计', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'llm-usage.json');
    recordLlmUsage(file, { projectId: 'a', projectTitle: '剧A', model: 'glm-5.3-flash', promptTokens: 100, completionTokens: 200, durationMs: 1000, batches: 1, episodes: 2 });
    recordLlmUsage(file, { projectId: 'a', projectTitle: '剧A', model: 'glm-5.3-flash', promptTokens: 300, completionTokens: 400, durationMs: 2000, batches: 3, episodes: 2 });
    recordLlmUsage(file, { projectId: 'b', projectTitle: '剧B', model: 'not-a-model', promptTokens: 50, completionTokens: 60, durationMs: 500, batches: 1, episodes: 1 });
    const loaded = loadLlmUsage(file);
    assert.equal(loaded.total.calls, 3);
    assert.equal(loaded.total.promptTokens, 450);
    assert.equal(loaded.total.completionTokens, 660);
    assert.equal(loaded.total.durationMs, 3500);
    assert.equal(loaded.total.batches, 5);
    const a = loaded.projects.find((p) => p.projectId === 'a');
    const b = loaded.projects.find((p) => p.projectId === 'b');
    assert.equal(a.calls, 2);
    assert.equal(a.promptTokens, 400);
    assert.equal(b.calls, 1);
    // 未知模型:费用不计(null → 累计跳过),token 仍计
    assert.equal(b.cost, null);
    assert.equal(b.promptTokens, 50);
    // 累计费用 = 已知模型费用之和
    assert.equal(loaded.total.cost, a.cost);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('recordLlmUsage:坏数据不计(负数/非数/缺字段),不抛不污染', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'llm-usage.json');
    recordLlmUsage(file, { projectId: 'x', model: 'glm-5.3-flash', promptTokens: 'abc', completionTokens: -5, durationMs: NaN, batches: undefined });
    const loaded = loadLlmUsage(file);
    // token 非法 → 该次如实记 0 token、0 耗时,但调用次数照记(真跑了一次)
    assert.equal(loaded.total.calls, 1);
    assert.equal(loaded.total.promptTokens, 0);
    assert.equal(loaded.total.completionTokens, 0);
    assert.equal(loaded.total.durationMs, 0);
    // 完全坏输入不抛
    assert.doesNotThrow(() => recordLlmUsage(file, null));
    assert.doesNotThrow(() => recordLlmUsage(file, { projectId: '' }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loadLlmUsage:文件缺失/损坏 → ok:false + 空结构(不抛)', () => {
  const dir = tmpDir();
  try {
    const missing = loadLlmUsage(path.join(dir, 'nope.json'));
    assert.equal(missing.ok, false);
    assert.equal(missing.total.calls, 0);
    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, '{not json', 'utf-8');
    const loaded = loadLlmUsage(bad);
    assert.equal(loaded.ok, false);
    assert.deepEqual(loaded.projects, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('llmUsageSummary:本剧/累计/单剧均价(每千 token)一次算齐', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'llm-usage.json');
    recordLlmUsage(file, { projectId: 'a', projectTitle: '剧A', model: 'glm-5.3-flash', promptTokens: 1000, completionTokens: 1000, durationMs: 2000, batches: 1, episodes: 2 });
    const summary = llmUsageSummary(file, 'a');
    assert.equal(summary.total.calls, 1);
    assert.equal(summary.project.calls, 1);
    assert.ok(summary.project.cost > 0);
    assert.ok(summary.project.costPerKToken > 0);
    assert.ok(summary.total.cost >= summary.project.cost);
    // 无该剧行 → 均价 0,不抛
    const empty = llmUsageSummary(file, 'zzz');
    assert.equal(empty.project.calls, 0);
    assert.equal(empty.project.costPerKToken, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
