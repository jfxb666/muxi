'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  normalizeProjectConfig, applyPresetConfig, buildSpecOverrides, unknownKeys,
  PARAM_SCHEMA, GROUPS, PRESETS,
} = require('../project-config.cjs');

// ---------------------------------------------------------------- 域内小工具(自 registerIpc 平移)

const readJsonSafe = (file, fallback) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
};

const maskedKey = (key) => {
  if (!key) return '';
  if (key.length <= 8) return `${key.slice(0, 2)}****`;
  return `${key.slice(0, 4)}****${key.slice(-4)}`;
};

/**
 * @param {{
 *   ipcMain: Pick<import('electron').IpcMain, 'handle'>,
 *   getStore: () => { get: () => any, patch: (p: any) => any },
 *   repoRoot: string, // repo 根(skills/muxi-pipeline 所在)
 *   repoRoot: string,
 *   resolveWorkDir: () => string, // workDir/pipeline/current 兜底推导
 *   resolveWorkDir: () => string,
 *   secretsFile: () => string, // userData 下的 llm-secrets.json 读写器
 *   secretsFile: () => string,
 *   resolvePythonPath: (args: { configPythonPath?: string, repoRoot: string }) => string, // python 路径解析(打包态注入)
 *   resolvePythonPath: (args: { configPythonPath?: string, repoRoot: string }) => string,
 * }} deps
 */
const registerProjectRoutes = ({
  ipcMain, getStore, repoRoot, resolveWorkDir, secretsFile, resolvePythonPath,
}) => {
  const workDirOf = resolveWorkDir;

  const readLlmKey = () => String(readJsonSafe(secretsFile(), {}).apiKey || '');

  const projectResponse = () => ({
    config: normalizeProjectConfig(getStore().get().project || {}),
    schema: PARAM_SCHEMA,
    groups: GROUPS,
    presets: PRESETS,
  });

  /** 把参数中心配置落成 workDir/project.json，供 Python 侧读取（Key 不写入） */
  const ensureProjectJson = (workDir) => {
    const cfg = normalizeProjectConfig(getStore().get().project || {});
    try {
      fs.mkdirSync(workDir, { recursive: true });
      fs.writeFileSync(path.join(workDir, 'project.json'), JSON.stringify(cfg, null, 2), 'utf-8');
    } catch (error) {
      console.warn('[project] 写 project.json 失败:', error && error.message);
    }
    return cfg;
  };

  const runPy = (scriptName, args) => new Promise((resolve) => {
    const cfg = getStore().get();
    const py = resolvePythonPath({
      configPythonPath: cfg.pipeline?.pythonPath,
      repoRoot,
    });
    const script = path.join(repoRoot, 'skills', 'muxi-pipeline', scriptName);
    const env = { ...process.env };
    const key = readLlmKey();
    if (key) env.MUXI_LLM_API_KEY = key;
    let out = '';
    let err = '';
    let settled = false;
    const finish = (code, message) => {
      if (settled) return;
      settled = true;
      resolve({ code, out, err: message ? `${err}\n${message}`.trim() : err });
    };
    let proc;
    try {
      proc = spawn(py, [script, ...args], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      finish(-1, String((error && error.message) || error));
      return;
    }
    proc.stdout.on('data', (chunk) => { out += String(chunk); });
    proc.stderr.on('data', (chunk) => { err += String(chunk); });
    proc.on('error', (error) => finish(-1, String((error && error.message) || error)));
    proc.on('close', (code) => finish(code, ''));
  });

  const readPoints = (workDir) => {
    const highlight = readJsonSafe(path.join(workDir, 'ai_highlight.json'), { points: [] });
    const narration = readJsonSafe(path.join(workDir, 'ai_narration.json'), { items: [] });
    const byId = new Map((narration.items || []).map((n) => [n.point_id, n]));
    return (Array.isArray(highlight.points) ? highlight.points : []).map((p) => {
      const n = byId.get(p.point_id);
      return n ? { ...p, assigned_narration: n.text || p.assigned_narration } : p;
    });
  };

  ipcMain.handle('desktop:project-config-get', () => projectResponse());

  ipcMain.handle('desktop:project-config-set', (_event, patch) => {
    const ignored = unknownKeys(patch || {});
    const clean = normalizeProjectConfig(patch, getStore().get().project || {});
    getStore().patch({ project: clean });
    ensureProjectJson(workDirOf());
    return { ...projectResponse(), ignored };
  });

  ipcMain.handle('desktop:project-preset', (_event, name) => {
    const clean = applyPresetConfig(name);
    getStore().patch({ project: clean });
    ensureProjectJson(workDirOf());
    return projectResponse();
  });

  ipcMain.handle('desktop:llm-key-masked', () => maskedKey(readLlmKey()));

  ipcMain.handle('desktop:llm-key-set', (_event, key) => {
    try {
      const value = String(key || '').trim();
      const dir = path.dirname(secretsFile());
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(secretsFile(), JSON.stringify({ apiKey: value }), { encoding: 'utf-8', mode: 0o600 });
      return { ok: true, masked: maskedKey(value) };
    } catch (error) {
      return { ok: false, masked: '', error: String((error && error.message) || error) };
    }
  });

  ipcMain.handle('desktop:sample-frames', async (_event, opts = {}) => {
    const work = workDirOf();
    const count = Math.max(1, Math.min(12, Number(opts?.count) || 6));
    const draft = readJsonSafe(path.join(work, 'spec_draft.json'), null);
    if (!draft || !Array.isArray(draft.rows) || !draft.rows.length) {
      return { ok: false, reason: '尚未生成切点表，请先在「理解」步骤运行产线。', frames: [] };
    }
    const cfg = getStore().get();
    const ff = cfg.ffmpeg?.ffmpegPath || 'ffmpeg';
    const material = draft.source_dir || cfg.paths?.materialRoot || '';
    const outDir = path.join(work, 'sample_frames');
    try { fs.mkdirSync(outDir, { recursive: true }); } catch { /* 忽略，下面逐条报错 */ }
    const frames = [];
    for (const row of draft.rows.slice(0, count)) {
      const n = row?.start?.file;
      const at = Math.max(0, Number(row?.start?.at_s || 0));
      if (!n || !material) { frames.push({ no: row?.idx, ok: false, reason: '切点缺少素材定位' }); continue; }
      const src = path.join(material, String(n) + '.mp4');
      if (!fs.existsSync(src)) {
        frames.push({ no: row.idx, ok: false, episode: Number(n), reason: `找不到素材 ${n}.mp4` });
        continue;
      }
      const out = path.join(outDir, `frame_${row.idx}.png`);
      const code = await new Promise((resolve) => {
        let p;
        try {
          p = spawn(ff, ['-ss', String(at), '-i', src, '-frames:v', '1',
                         '-vf', 'scale=480:-2', '-y', out],
                    { windowsHide: true, stdio: 'ignore' });
        } catch { resolve(-1); return; }
        p.on('error', () => resolve(-1));
        p.on('close', (c) => resolve(c));
      });
      if (code !== 0 || !fs.existsSync(out)) {
        frames.push({ no: row.idx, ok: false, episode: Number(n), reason: `抽帧失败 (exit ${code})` });
        continue;
      }
      frames.push({
        no: row.idx, ok: true, at, episode: Number(n),
        url: 'data:image/png;base64,' + fs.readFileSync(out).toString('base64'),
      });
    }
    return {
      ok: frames.some((f) => f.ok),
      reason: frames.some((f) => f.ok) ? '' : '没有成功抽出任何帧，请检查素材目录与 ffmpeg 路径。',
      frames,
    };
  });

  ipcMain.handle('desktop:llm-test', async (_event, payload = {}) => {
    const cfg = normalizeProjectConfig(getStore().get().project || {});
    const base = String(payload?.baseUrl || cfg.llmBaseUrl || '').trim().replace(/\/+$/, '');
    const model = String(payload?.modelId || cfg.llmModel || '').trim();
    if (!base) return { ok: false, message: '请先填写接口地址（Base URL）。', models: [] };
    const key = readLlmKey();
    const headers = key ? { Authorization: 'Bearer ' + key } : {};
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const resp = await fetch(base + '/models', { headers, signal: controller.signal });
      if (!resp.ok) {
        return { ok: false, message: `接口返回 HTTP ${resp.status}${key ? '' : '（未配置 API Key）'}`,
                 models: [] };
      }
      const data = await resp.json();
      const raw = (data && (data.data || data.models)) || [];
      const models = (Array.isArray(raw) ? raw : [])
        .map((m) => (typeof m === 'string' ? m : String(m?.id || m?.name || '')))
        .filter(Boolean).slice(0, 100);
      return {
        ok: true,
        models,
        message: model
          ? (models.includes(model)
              ? `连接正常，模型 ${model} 可用（共 ${models.length} 个）。`
              : `连接正常，共 ${models.length} 个模型；但当前填写的「${model}」不在列表中，请核对模型名。`)
          : `连接正常，共 ${models.length} 个模型。`,
      };
    } catch (error) {
      return { ok: false, message: `连接失败：${String((error && error.message) || error)}`, models: [] };
    } finally {
      clearTimeout(timer);
    }
  });

  ipcMain.handle('desktop:ai-analyze', async () => {
    const work = workDirOf();
    ensureProjectJson(work);
    const configPath = path.join(work, 'project.json');
    const subs = path.join(work, 'subs_abs.tsv');
    if (!fs.existsSync(subs)) {
      return {
        ok: false, used: false, cacheHit: false, points: [],
        reason: '尚未运行产线，缺少 subs_abs.tsv 台词表。请先完成「理解」步骤再分析。',
        warnings: [],
      };
    }
    const cfg = normalizeProjectConfig(getStore().get().project || {});
    if (!cfg.llmEnabled) {
      return {
        ok: true, used: false, cacheHit: false, points: readPoints(work),
        reason: '已在设置中关闭 AI 语义分析，使用现有标记点。', warnings: [],
      };
    }
    const result = await runPy('llm_hooks.py', ['--work', work, '--config', configPath]);
    if (result.code !== 0) {
      return {
        ok: false, used: false, cacheHit: false, points: readPoints(work),
        reason: `AI 分析未执行（exit ${result.code}）：${String(result.err || '').slice(0, 300)}`,
        warnings: [],
      };
    }
    const status = readJsonSafe(path.join(work, 'ai_status.json'), { used: false, reason: '未写出状态' });
    return {
      ok: true,
      used: Boolean(status.used),
      cacheHit: Boolean(status.cache_hit),
      reason: String(status.reason || (status.used ? '分析完成' : '未使用 LLM，已回退规则候选')),
      points: readPoints(work),
      warnings: Array.isArray(status.warnings) ? status.warnings : [],
    };
  });

  ipcMain.handle('desktop:ai-points-get', () => readPoints(workDirOf()));

  ipcMain.handle('desktop:ai-points-set', (_event, points) => {
    const work = workDirOf();
    if (!Array.isArray(points)) return false;
    try {
      fs.mkdirSync(work, { recursive: true });
      const cfg = normalizeProjectConfig(getStore().get().project || {});
      const existing = readJsonSafe(path.join(work, 'ai_highlight.json'), {});
      fs.writeFileSync(path.join(work, 'ai_highlight.json'), JSON.stringify({
        ...existing,
        provider_id: existing.provider_id || 'manual',
        prompt_hash: existing.prompt_hash || '',
        points,
      }, null, 2), 'utf-8');
      const narrations = points
        .filter((p) => p.assigned_narration)
        .map((p) => ({ point_id: p.point_id, text: p.assigned_narration }));
      fs.writeFileSync(path.join(work, 'ai_narration.json'), JSON.stringify({
        style_id: cfg.narrationStyle, items: narrations,
      }, null, 2), 'utf-8');
      return true;
    } catch (error) {
      console.warn('[ai-points] 保存失败:', error && error.message);
      return false;
    }
  });

  ipcMain.handle('desktop:combo-estimate', async () => {
    const work = workDirOf();
    ensureProjectJson(work);
    const configPath = path.join(work, 'project.json');
    const result = await runPy('combo_planner.py', [
      '--estimate', '--work', work, '--config', configPath,
    ]);
    const fallback = {
      total: 0, available: 0, headQuota: 0, tailQuota: 0,
      warnings: ['尚未生成可用组合：请先跑产线并完成 AI 高光识别。'], combos: [],
    };
    if (result.code !== 0) {
      return { ...fallback, warnings: [`组合预估未完成：${String(result.err || '').slice(0, 200)}`] };
    }
    const file = path.join(work, 'combo_estimate.json');
    const data = readJsonSafe(file, null);
    if (!data) return { ...fallback, warnings: ['组合器未写出预估结果。'] };
    return {
      total: Number(data.total) || 0,
      available: Number(data.available) || 0,
      headQuota: Number(data.head_quota) || 0,
      tailQuota: Number(data.tail_quota) || 0,
      warnings: Array.isArray(data.warnings) ? data.warnings : [],
      combos: Array.isArray(data.combos) ? data.combos : [],
    };
  });

  return { readLlmKey, ensureProjectJson };
};

module.exports = { registerProjectRoutes };
