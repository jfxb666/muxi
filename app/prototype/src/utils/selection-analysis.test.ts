import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProjectSummary } from '../desktop/bridge';
import {
  createProjectWithMode,
  filterAndOrderProjects,
  runProjectAnalysis,
  scanModeConfig,
} from './selection-analysis';

const project = (id: string, title: string, sourceDir = `E:/${id}`): ProjectSummary => ({
  id,
  title,
  sourceDir,
  stage: 1,
  canvas: null,
  rightsConfirmedAt: null,
  workDir: `C:/work/${id}`,
});

test('project search is case-insensitive, trims empty input, and keeps current project first', () => {
  const projects = [project('a', 'Alpha'), project('b', 'Beta'), project('c', 'alphabet')];
  assert.deepEqual(filterAndOrderProjects(projects, 'b', '').map((p) => p.id), ['b', 'a', 'c']);
  assert.deepEqual(filterAndOrderProjects(projects, 'c', 'ALPHA').map((p) => p.id), ['c', 'a']);
  assert.deepEqual(filterAndOrderProjects(projects, null, 'e:/b').map((p) => p.id), ['b']);
  assert.deepEqual(filterAndOrderProjects(projects, null, 'missing'), []);
});

test('scan modes persist the real backend switch without calling quick mode cloud AI', () => {
  assert.deepEqual(scanModeConfig('deep'), { llmEnabled: true });
  assert.deepEqual(scanModeConfig('quick'), { llmEnabled: false });
});

test('createProjectWithMode runs create, config, open in order and returns the opened project', async () => {
  const calls: string[] = [];
  const created = project('new', '新剧');
  const result = await createProjectWithMode({
    projectCreate: async () => { calls.push('create'); return { ok: true, project: created }; },
    setProjectConfig: async (patch) => {
      calls.push(`config:${String(patch.llmEnabled)}`);
      return { config: {}, schema: [], groups: [], presets: {} };
    },
    projectOpen: async ({ projectId }) => { calls.push(`open:${projectId}`); return { ok: true, project: created }; },
  }, { sourceDir: 'E:/new', title: '新剧', mode: 'deep' });
  assert.deepEqual(calls, ['create', 'config:true', 'open:new']);
  assert.equal(result.ok, true);
  assert.equal(result.project?.id, 'new');
});

test('createProjectWithMode stops after a failed create or config and never starts analysis', async () => {
  const calls: string[] = [];
  const failedCreate = await createProjectWithMode({
    projectCreate: async () => ({ ok: false, project: null, error: '目录不存在' }),
    setProjectConfig: async () => { calls.push('config'); return { config: {}, schema: [], groups: [], presets: {} }; },
    projectOpen: async () => { calls.push('open'); return { ok: true, project: project('bad', 'bad') }; },
  }, { sourceDir: 'missing', mode: 'quick' });
  assert.equal(failedCreate.ok, false);
  assert.equal(failedCreate.error, '目录不存在');
  assert.equal(calls.length, 0);

  await assert.rejects(() => createProjectWithMode({
    projectCreate: async () => ({ ok: true, project: project('new', 'new') }),
    setProjectConfig: async () => { throw new Error('配置写入失败'); },
    projectOpen: async () => { calls.push('open-after-config'); return { ok: true, project: null }; },
  }, { sourceDir: 'E:/new', mode: 'quick' }), /配置写入失败/);
  assert.deepEqual(calls, []);
});

test('runProjectAnalysis repairs missing subtitles before AI analysis and preserves real failures', async () => {
  const calls: string[] = [];
  const repaired = await runProjectAnalysis({
    materialTags: async () => ({ ok: false, reason: '缺少 subs_abs.tsv', episodes: [], totalPoints: 0 }),
    analysisRun: async () => { calls.push('analysis'); return { ok: true, reason: '', points: [] }; },
    aiAnalyze: async () => {
      calls.push('ai');
      return { ok: true, used: true, reason: '', points: [], cacheHit: false, warnings: [] };
    },
  });
  assert.deepEqual(calls, ['analysis', 'ai']);
  assert.equal(repaired.ok, true);
  assert.equal(repaired.ranPreparation, true);

  const failed = await runProjectAnalysis({
    materialTags: async () => ({ ok: false, reason: '缺少台词表', episodes: [], totalPoints: 0 }),
    analysisRun: async () => ({ ok: false, canceled: true, reason: '用户取消', points: [] }),
    aiAnalyze: async () => { calls.push('unexpected-ai'); return { ok: true, used: true, reason: '', points: [], cacheHit: false, warnings: [] }; },
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.canceled, true);
  assert.equal(failed.reason, '用户取消');
  assert.equal(calls.includes('unexpected-ai'), false);
});
