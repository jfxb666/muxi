import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { normalizePoint, upsertPoint, removePoint } = require('./point-store.cjs');

const baseDoc = () => ({
  provider_id: 'openai/gpt-4o',
  prompt_hash: 'sha256:abc',
  points: [
    { point_id: 'hp_1', episode: 1, start_ms: 1000, end_ms: 2000, type: 'highlight', score: 0.9 },
  ],
});

describe('point-store: 点级标记纯函数', () => {
  it('手动点补足 point_id / source / is_ai，已有字段不丢', () => {
    const point = normalizePoint({
      episode: 2, start_ms: 3000, end_ms: 4500, type: 'hook',
      description: '这里断', end_point_reason: '真相将揭',
    }, baseDoc());
    assert.match(point.point_id, /^hk_/);
    assert.equal(point.source, 'manual');
    assert.equal(point.is_ai, false);
    assert.equal(point.end_point_reason, '真相将揭');
    assert.equal(point.episode, 2);
  });

  it('upsert 新增点不改 provider_id / prompt_hash', () => {
    const next = upsertPoint(baseDoc(), {
      point_id: 'hk_9', episode: 3, start_ms: 9000, end_ms: 10000,
      type: 'hook', score: 0.8, source: 'manual',
    });
    assert.equal(next.provider_id, 'openai/gpt-4o');
    assert.equal(next.prompt_hash, 'sha256:abc');
    assert.equal(next.points.length, 2);
    assert.equal(next.points.find((p) => p.point_id === 'hp_1').score, 0.9);
  });

  it('upsert 同 point_id 覆盖而不是追加重复点', () => {
    const doc = baseDoc();
    const once = upsertPoint(doc, { point_id: 'hp_1', episode: 1, start_ms: 1200, end_ms: 2200, type: 'highlight', score: 0.99 });
    const twice = upsertPoint(once, { point_id: 'hp_1', episode: 1, start_ms: 1300, end_ms: 2300, type: 'highlight', score: 1 });
    assert.equal(twice.points.length, 1);
    assert.equal(twice.points[0].start_ms, 1300);
    assert.equal(twice.points[0].score, 1);
    assert.equal(doc.points[0].start_ms, 1000, '入参文档不能被就地修改');
  });

  it('removePoint 只删指定 id，删不到时返回 removed=false', () => {
    const doc = baseDoc();
    doc.points.push({ point_id: 'hk_2', episode: 2, start_ms: 5000, end_ms: 6000, type: 'hook' });
    const next = removePoint(doc, 'hk_2');
    assert.deepEqual(next.points.map((p) => p.point_id), ['hp_1']);
    assert.equal(removePoint(next, 'not-exist').points.length, 1);
  });
});

describe('point-store: v2 钩子字段透传 (W2.1)', () => {
  it('新点带 hook_type/hook_score 原样透传，不丢不改', () => {
    const point = normalizePoint({
      episode: 1, start_ms: 100, end_ms: 4000, type: 'hook',
      hook_type: 'suspense', hook_score: 87,
    }, baseDoc());
    assert.equal(point.hook_type, 'suspense');
    assert.equal(point.hook_score, 87);
  });

  it('旧工程数据缺 hook 字段：undefined 不报错、不补默认值', () => {
    const point = normalizePoint({
      point_id: 'hk_1', episode: 1, start_ms: 0, end_ms: 3000, type: 'hook', score: 0.7,
    }, baseDoc());
    assert.equal(point.hook_type, undefined);
    assert.equal(point.hook_score, undefined);
    assert.ok(!('hook_type' in point), '缺省字段不应落 key');
    assert.ok(!('hook_score' in point), '缺省字段不应落 key');
  });

  it('hook_score 越界收敛到 0~100，非有限数值丢弃', () => {
    assert.equal(normalizePoint({ type: 'hook', hook_score: 150 }, baseDoc()).hook_score, 100);
    assert.equal(normalizePoint({ type: 'hook', hook_score: -5 }, baseDoc()).hook_score, 0);
    assert.equal(normalizePoint({ type: 'hook', hook_score: 'x' }, baseDoc()).hook_score, undefined);
    assert.equal(normalizePoint({ type: 'hook', hook_score: Number.NaN }, baseDoc()).hook_score, undefined);
  });

  it('hook_type 保留任意字符串（旧自由文本兼容），非字符串丢弃', () => {
    const legacy = normalizePoint({ type: 'hook', hook_type: '悬念断点' }, baseDoc());
    assert.equal(legacy.hook_type, '悬念断点');
    const bad = normalizePoint({ type: 'hook', hook_type: 42 }, baseDoc());
    assert.equal(bad.hook_type, undefined);
    assert.ok(!('hook_type' in bad), '非法 hook_type 不应落 key');
  });
});

describe('point-store: v3.1 模型自评置信度', () => {
  it('保留有限 confidence 并收敛到 0~1', () => {
    assert.equal(normalizePoint({ type: 'highlight', confidence: 0.42 }, baseDoc()).confidence, 0.42);
    assert.equal(normalizePoint({ type: 'highlight', confidence: 1.2 }, baseDoc()).confidence, 1);
    assert.equal(normalizePoint({ type: 'highlight', confidence: -0.1 }, baseDoc()).confidence, 0);
  });

  it('字符串/bool/NaN/Infinity 和旧点缺省都不生成 confidence', () => {
    for (const confidence of ['0.8', true, Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
      const point = normalizePoint({ type: 'highlight', confidence }, baseDoc());
      assert.ok(!('confidence' in point), `非法值不应落 key: ${String(confidence)}`);
    }
  });

  it('upsert 保留 confidence 与其他点元数据', () => {
    const next = upsertPoint(baseDoc(), {
      point_id: 'hp_1', type: 'highlight', confidence: 0.42,
      description: '保留', hook_weight: 1.2, custom_note: '人工备注',
    });
    assert.equal(next.points[0].confidence, 0.42);
    assert.equal(next.points[0].hook_weight, 1.2);
    assert.equal(next.points[0].custom_note, '人工备注');
    assert.equal(next.provider_id, 'openai/gpt-4o');
  });
});

describe('point-store: 点级 IPC', () => {
  it('upsert/delete 两个 handler 落盘且不丢元数据', async () => {
    const { registerProjectRoutes } = require('./ipc/project-routes.cjs');
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-points-'));
    try {
      fs.writeFileSync(path.join(work, 'ai_highlight.json'), JSON.stringify({
        provider_id: 'openai/gpt-4o', prompt_hash: 'sha256:abc', points: [],
      }), 'utf-8');
      const handlers = {};
      const ipcMain = { handle: (name, fn) => { handlers[name] = fn; } };
      const store = { get: () => ({ project: {} }), patch: () => {} };
      registerProjectRoutes({
        ipcMain, getStore: () => store, repoRoot: 'R', resolveWorkDir: () => work,
        secretsFile: () => path.join(work, 'secrets.json'), resolvePythonPath: () => 'python',
      });
      assert.equal(typeof handlers['desktop:ai-points-upsert'], 'function');
      assert.equal(typeof handlers['desktop:ai-points-delete'], 'function');

      const added = await handlers['desktop:ai-points-upsert']({}, {
        episode: 1, start_ms: 1000, end_ms: 2000, type: 'highlight', description: '手动加的',
      });
      assert.equal(added.ok, true);
      const afterAdd = JSON.parse(fs.readFileSync(path.join(work, 'ai_highlight.json'), 'utf-8'));
      assert.equal(afterAdd.provider_id, 'openai/gpt-4o');
      assert.equal(afterAdd.prompt_hash, 'sha256:abc');
      assert.equal(afterAdd.points.length, 1);
      assert.equal(afterAdd.points[0].source, 'manual');

      const removed = await handlers['desktop:ai-points-delete']({}, added.pointId);
      assert.equal(removed.ok, true);
      assert.equal(removed.removed, true);
      const afterDel = JSON.parse(fs.readFileSync(path.join(work, 'ai_highlight.json'), 'utf-8'));
      assert.equal(afterDel.points.length, 0);
      assert.equal(afterDel.provider_id, 'openai/gpt-4o');
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  });
});
