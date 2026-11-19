'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  normalizeProjectConfig, applyPresetConfig, buildSpecOverrides, unknownKeys,
  PARAM_SCHEMA, GROUPS, PRESETS,
} = require('../project-config.cjs');
const {
  readProviders, activeIdOf, saveProviderState, providerTestTarget, newProviderId,
} = require('../llm-providers.cjs');
const pointStore = require('../point-store.cjs');
const { buildMaterialTags, parseSubsTsv } = require('../material-tags.cjs');
const llmMeter = require('../llm-meter.cjs');
const { projectProgressEvent, jobPatchFromEvent } = require('../job-events.cjs');
const { openJobLog, jobLogPath } = require('../job-log.cjs');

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
/**
 * 组合预估 CLI 参数装配（纯函数，供 desktop:combo-estimate 与测试共用）。
 * v3.1 候选三态：pointIds 未传=全部点（旧行为）；传（含 []）=显式过滤集，绝不回退；
 * 非法输入返回可读 error，不产出 CLI 参数。
 */
const comboEstimateArgs = ({ work, configPath, overrides, pointIds }) => {
  const args = ['--estimate', '--work', work, '--config', configPath];
  if (overrides && typeof overrides === 'object' && !Array.isArray(overrides)
    && Object.keys(overrides).length) {
    args.push('--override', JSON.stringify(overrides));
  }
  if (pointIds !== undefined) {
    if (!Array.isArray(pointIds)
      || pointIds.some((id) => typeof id !== 'string' || !id.trim())) {
      return { error: '候选过滤参数无效：pointIds 必须是非空字符串数组。' };
    }
    args.push('--point-ids', JSON.stringify(pointIds));
  }
  return { args };
};

const registerProjectRoutes = ({
  ipcMain, getStore, repoRoot, resolveWorkDir, secretsFile, resolvePythonPath,
  readSecret, writeSecret, getRegistry,
  readProviderKey, writeProviderKey,
  sendProgress,
  jobs,
  /** PRD P0:Job 日志目录(userData/jobs) */
  logDir,
}) => {
  const workDirOf = resolveWorkDir;

  /**
   * PRD I0-B:AI 分析按批推进,整条链路只有一个阶段 llm-batch(§9.2 权重 100)。
   * Job 先落 queued,界面在等第一批回话期间就有凭据。
   */
  const createAiJob = () => {
    if (!jobs || typeof jobs.create !== 'function') return null;
    try {
      const current = typeof getRegistry === 'function' ? getRegistry()?.current?.() : null;
      const id = `ai-${(current && current.id) || 'project'}-${Date.now()}`;
      return jobs.create({
        id,
        kind: 'ai-analyze',
        projectId: (current && current.id) || '',
        label: 'AI 分析',
        stages: ['llm-batch'],
        unit: 'batch',
        // PRD P0:log_path 绝对路径,界面可一键打开
        logPath: jobLogPath(logDir, id),
      });
    } catch {
      return null;
    }
  };

  const advanceAiJob = (job, event) => {
    if (!jobs || !job) return;
    try {
      jobs.update(job, jobPatchFromEvent(event));
    } catch {
      /* Job 落盘失败不挡分析 */
    }
  };

  const settleAiJob = (job, { ok = false, canceled = false, error = '', reason = '' } = {}) => {
    if (!jobs || !job) return;
    try {
      if (ok) jobs.settle(job, { status: 'done', message: reason });
      else if (canceled) jobs.settle(job, { status: 'cancelled', message: reason || 'AI 分析已取消', canceled: true });
      else jobs.settle(job, { status: 'failed', error: error || reason || 'AI 分析失败' });
    } catch {
      /* 同上 */
    }
  };

  // 默认退回旧明文文件；main.cjs 注入 safeStorage 加密读写（PRD F11）
  const readLegacyLlmKey = () => {
    if (typeof readSecret === 'function') return String(readSecret() || '');
    return String(readJsonSafe(secretsFile(), {}).apiKey || '');
  };

  /** AI 分析/产线用的 Key：优先当前激活供应商的独立加密 Key，回落旧单 Key 域。
   *  Key 仍只经 spawn env(MUXI_LLM_API_KEY) 下发，不进 config/日志/快照。 */
  const readLlmKey = () => {
    const project = getStore().get().project || {};
    const list = readProviders(project);
    if (list.length) {
      const activeId = activeIdOf(project);
      const active = list.find((item) => item.id === activeId) || list[0];
      const key = readProvKey(active.id);
      if (key) return key;
    }
    return readLegacyLlmKey();
  };

  /** 进行中的 AI 分析(llm_hooks)控制器：ai-analyze-cancel 用来杀进程树 */
  const aiAnalyzeController = { current: null };

  /** 多供应商 Key 读写：main.cjs 注入 ProviderKeyStore；测试环境给读写器即可 */
  const readProvKey = (providerId) => {
    if (typeof readProviderKey === 'function') return String(readProviderKey(providerId) || '');
    return '';
  };
  const writeProvKey = (providerId, key) => {
    if (typeof writeProviderKey === 'function') writeProviderKey(providerId, key);
  };

  /** 供应商清单响应：清单 + 激活项 + 各供应商 Key 掩码（Key 本体不出主进程） */
  const providersResponse = () => {
    const project = getStore().get().project || {};
    const list = readProviders(project);
    return {
      ok: true,
      providers: list.map((item) => ({ ...item, keyMasked: maskedKey(readProvKey(item.id)) })),
      activeProviderId: activeIdOf(project),
    };
  };

  const projectResponse = () => ({
    config: normalizeProjectConfig(getStore().get().project || {}),
    schema: PARAM_SCHEMA,
    groups: GROUPS,
    presets: PRESETS,
  });

  /** 把参数中心配置落成 workDir/project.json（Key 不写入）。
   *  force=false 时已有文件不重写：combo-estimate / ai-analyze 只读，临时 override 绝不落盘；
   *  只有设置页保存配置（project-config-set / project-preset）才 force=true 刷新。 */
  const ensureProjectJson = (workDir, force = false) => {
    const cfg = normalizeProjectConfig(getStore().get().project || {});
    const target = path.join(workDir, 'project.json');
    if (!force && fs.existsSync(target)) {
      // 内容一致就不碰盘（临时 override 绝不落盘）；配置变了才同步一次，
      // 避免 store 已更新而 work/project.json 仍是旧的、Python 读到过期配置。
      const existing = readJsonSafe(target, null);
      if (existing && JSON.stringify(normalizeProjectConfig(existing)) === JSON.stringify(cfg)) return cfg;
    }
    try {
      fs.mkdirSync(workDir, { recursive: true });
      fs.writeFileSync(target, JSON.stringify(cfg, null, 2), 'utf-8');
    } catch (error) {
      console.warn('[project] 写 project.json 失败:', error && error.message);
    }
    return cfg;
  };

  /** ai-analyze 早退分支也保持返回体形状一致（评审 Major 1） */
  const EMPTY_BATCH_STATS = { batchesTotal: 0, batchesCached: 0, batchesCalled: 0, episodes: [] };

  const runPy = (scriptName, args, { onProgress, signal, onLog } = {}) => new Promise((resolve) => {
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
    let lineBuf = '';
    const finish = (code, message) => {
      if (settled) return;
      settled = true;
      resolve({ code, out, err: message ? `${err}\n${message}`.trim() : err });
    };
    /** 子进程 stdout 的进度行协议：一行一个 JSON（{"progress":..., "percent":...,...}）。
     *  解析失败当普通日志；成功则经 sendProgress 推 desktop:progress 给渲染层。 */
    const handleStdoutChunk = (chunk) => {
      const text = String(chunk);
      out += text;
      if (typeof onProgress !== 'function') return;
      lineBuf += text;
      let nl;
      while ((nl = lineBuf.indexOf('\n')) >= 0) {
        const line = lineBuf.slice(0, nl).trim();
        lineBuf = lineBuf.slice(nl + 1);
        if (!line.startsWith('{')) continue;
        try {
          const doc = JSON.parse(line);
          if (doc && doc.progress) {
            onProgress({
              task: String(doc.progress || scriptName),
              phase: ['start', 'probing', 'run', 'done', 'error'].includes(doc.phase) ? doc.phase : 'run',
              percent: Math.min(100, Math.max(0, Number(doc.percent) || 0)),
              current: Number(doc.current) || 0,
              total: Number(doc.total) || 0,
            });
          }
        } catch { /* 非 JSON 行当日志 */ }
      }
    };
    let proc;
    try {
      proc = spawn(py, [script, ...args], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      finish(-1, String((error && error.message) || error));
      return;
    }
    // 取消 = 杀整棵进程树(taskkill),llm_hooks 拉的批处理子进程一并结束
    const killTree = () => {
      if (!proc.pid) return;
      if (process.platform === 'win32') {
        const taskkillExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
        const tk = spawn(taskkillExe, ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true });
        tk.on('error', () => { try { proc.kill('SIGKILL'); } catch { /* 已退出则忽略 */ } });
      } else {
        try { proc.kill('SIGKILL'); } catch { /* 已退出则忽略 */ }
      }
    };
    if (signal) {
      if (signal.aborted) killTree();
      else signal.addEventListener('abort', killTree, { once: true });
    }
    proc.stdout.on('data', (chunk) => {
      if (typeof onLog === 'function') { try { onLog({ stream: 'stdout', chunk }); } catch { /* 落盘失败不挡分析 */ } }
      handleStdoutChunk(chunk);
    });
    proc.stderr.on('data', (chunk) => {
      if (typeof onLog === 'function') { try { onLog({ stream: 'stderr', chunk }); } catch { /* 同上 */ } }
      err += String(chunk);
    });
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

  /** 点级写入：保留 ai_highlight.json 的其它顶层字段，并同步刷新旁白产物 */
  const writePointDoc = (work, doc, cfg) => {
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(path.join(work, 'ai_highlight.json'), JSON.stringify(doc, null, 2), 'utf-8');
    const items = (Array.isArray(doc.points) ? doc.points : [])
      .filter((p) => p && p.assigned_narration)
      .map((p) => ({ point_id: p.point_id, text: p.assigned_narration }));
    fs.writeFileSync(path.join(work, 'ai_narration.json'), JSON.stringify({
      style_id: (cfg && cfg.narrationStyle) || '', items,
    }, null, 2), 'utf-8');
  };

  /** probe 产物形状不固定：只认能明确给出时长的数据，取不到就交给纯函数返回 null */
  const readProbeMap = (work) => {
    const raw = readJsonSafe(path.join(work, 'probe.json'), {});
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw.episodes) ? raw.episodes : []);
    const out = {};
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const ep = Number(item.episode ?? item.n);
      // 只认明确的 durationSec：猜别的字段可能落错误时长，宁可返回 null
      const sec = Number(item.durationSec);
      if (Number.isFinite(ep) && Number.isFinite(sec) && sec > 0) {
        out[Math.trunc(ep)] = { durationSec: sec };
      }
    }
    return out;
  };

  ipcMain.handle('desktop:project-config-get', () => projectResponse());

  ipcMain.handle('desktop:project-config-set', (_event, patch) => {
    const ignored = unknownKeys(patch || {});
    const clean = normalizeProjectConfig(patch, getStore().get().project || {});
    getStore().patch({ project: clean });
    ensureProjectJson(workDirOf(), true);
    return { ...projectResponse(), ignored };
  });

  ipcMain.handle('desktop:project-preset', (_event, name) => {
    const clean = applyPresetConfig(name);
    getStore().patch({ project: clean });
    ensureProjectJson(workDirOf(), true);
    return projectResponse();
  });

  ipcMain.handle('desktop:llm-key-masked', () => maskedKey(readLlmKey()));

  ipcMain.handle('desktop:llm-key-set', (_event, key) => {
    try {
      const value = String(key || '').trim();
      if (typeof writeSecret === 'function') {
        const result = writeSecret(value) || {};
        return { ok: true, masked: maskedKey(value), encrypted: Boolean(result.encrypted) };
      }
      const dir = path.dirname(secretsFile());
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(secretsFile(), JSON.stringify({ apiKey: value }), { encoding: 'utf-8', mode: 0o600 });
      return { ok: true, masked: maskedKey(value), encrypted: false };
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
    // 接口地址只认参数中心的值：渲染层不得指定任意主机，否则会带着真实 Key 发往外部地址
    const base = String(cfg.llmBaseUrl || '').trim().replace(/\/+$/, '');
    const model = String(cfg.llmModel || payload?.modelId || '').trim();
    if (!base) return { ok: false, message: '请先在设置里填写接口地址（Base URL）。', models: [] };
    let target;
    try { target = new URL(base); } catch {
      return { ok: false, message: '接口地址格式不对，请填完整的 http(s) 地址。', models: [] };
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return { ok: false, message: '接口地址只能用 http 或 https。', models: [] };
    }
    if (target.username || target.password) {
      return { ok: false, message: '接口地址里不能带账号密码。', models: [] };
    }
    const host = target.hostname.toLowerCase();
    if (host === '169.254.169.254' || host === 'metadata.google.internal'
        || host.endsWith('.metadata.google.internal')) {
      return { ok: false, message: '这个接口地址不允许使用。', models: [] };
    }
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

  // ---- 多供应商接入（Cherry Studio 式自定义供应商）----

  /** 清单 + 激活项 + Key 掩码；浏览器 mock 也走同一返回形状 */
  ipcMain.handle('desktop:llm-providers-get', () => providersResponse());

  /** 保存清单与激活项；激活项 baseUrl/model 同步进 llmBaseUrl/llmModel（Python 契约不变）。
   *  payload.providers 条目可带临时 _key 字段（新增/改 Key），主进程写完即剥除，绝不落 config。 */
  ipcMain.handle('desktop:llm-providers-set', (_event, payload = {}) => {
    try {
      const providers = Array.isArray(payload?.providers) ? payload.providers : [];
      const activeProviderId = String(payload?.activeProviderId || '');
      const result = saveProviderState({
        currentProject: getStore().get().project || {},
        providers,
        activeProviderId,
        readKey: readProvKey,
        writeKey: writeProvKey,
      });
      const badKey = result.keyResults.find((r) => !r.ok);
      if (badKey) {
        return { ok: false, error: `供应商 ${badKey.id} 的 Key 没存上：${badKey.error || '未知错误'}`, ...providersResponse() };
      }
      getStore().patch({ project: result.project });
      ensureProjectJson(workDirOf(), true);
      return { ok: true, ...providersResponse() };
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error), ...providersResponse() };
    }
  });

  /** 供应商连通性测试：baseUrl 只认清单内该条目的登记值（或编辑中的草稿地址），Key 只发给同一供应商的地址。
   *  渲染层不得指定任意主机（防带真实 Key 外发），也不得传 Key（Key 只从加密存储按 providerId 读）。 */
  ipcMain.handle('desktop:llm-provider-test', async (_event, payload = {}) => {
    const providerId = String(payload?.providerId || '');
    // draft 仅接受 baseUrl/model：让「获取模型/测试连接」在保存前也能用当前填写的地址
    const draft = {
      baseUrl: String(payload?.draft?.baseUrl || ''),
      model: String(payload?.draft?.model || ''),
    };
    const target = providerTestTarget({
      project: getStore().get().project || {},
      providerId,
      readKey: readProvKey,
      draft,
    });
    if (!target.ok) return { ok: false, message: target.message, models: [] };
    const base = target.baseUrl;
    const key = target.key;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const resp = await fetch(base + '/models', {
        headers: key ? { Authorization: 'Bearer ' + key } : {},
        signal: controller.signal,
      });
      if (!resp.ok) {
        return { ok: false, message: `接口返回 HTTP ${resp.status}${key ? '' : '（未配置 API Key）'}`, models: [] };
      }
      const data = await resp.json();
      const raw = (data && (data.data || data.models)) || [];
      const models = (Array.isArray(raw) ? raw : [])
        .map((m) => (typeof m === 'string' ? m : String(m?.id || m?.name || '')))
        .filter(Boolean).slice(0, 100);
      const model = draft.model || target.entry.model;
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
        warnings: [], ...EMPTY_BATCH_STATS,
      };
    }
    const cfg = normalizeProjectConfig(getStore().get().project || {});
    if (!cfg.llmEnabled) {
      return {
        ok: true, used: false, cacheHit: false, points: readPoints(work),
        reason: '已在设置中关闭 AI 语义分析，使用现有标记点。', warnings: [], ...EMPTY_BATCH_STATS,
      };
    }
    // AI 分析可取消：runPy 的 kill signal 由本 controller 持有，cancel 时杀整棵 python 树
    const controller = new AbortController();
    aiAnalyzeController.current = controller;
    // PRD I0-B:AI 分析也落 Job(阶段 llm-batch,按批推进),界面能显示「第几批/共几批」
    const job = createAiJob();
    // PRD P0:llm_hooks 的原始输出落 <userData>/jobs/<job_id>.log(不含 Key)
    const log = job ? openJobLog({
      dir: logDir,
      jobId: job.id,
      header: { kind: 'ai-analyze', label: job.label, projectId: job.projectId, workDir: work },
    }) : null;
    let result;
    try {
      result = await runPy('llm_hooks.py', ['--work', work, '--config', configPath], {
        signal: controller.signal,
        onLog: log ? (entry) => (entry && entry.stream === 'stderr' ? log.writeStderr(entry.chunk) : log.writeStdout(entry.chunk)) : undefined,
        // 批次级进度：llm_hooks 每完成一批输出一行 JSON，这里转 desktop:progress(task='ai-analyze')
        onProgress: (payload) => {
          const event = projectProgressEvent(payload, { kind: 'ai-analyze', taskId: job ? job.id : '' });
          advanceAiJob(job, event);
          if (typeof sendProgress !== 'function') return;
          try {
            sendProgress({ ...payload, ...event });
          } catch {
            /* 进度发送失败不影响分析 */
          }
        },
      });
    } finally {
      aiAnalyzeController.current = null;
    }
    if (log) log.close({ note: `结束 exit=${result && result.code} canceled=${controller.signal.aborted}` });
    if (controller.signal.aborted) {
      settleAiJob(job, { canceled: true, reason: 'AI 分析已取消。' });
      return {
        ok: false, used: false, cacheHit: false, canceled: true, points: readPoints(work),
        reason: 'AI 分析已取消。', warnings: [], ...EMPTY_BATCH_STATS,
      };
    }
    if (result.code !== 0) {
      settleAiJob(job, { error: `AI 分析未执行（exit ${result.code}）` });
      return {
        ok: false, used: false, cacheHit: false, points: readPoints(work),
        reason: `AI 分析未执行（exit ${result.code}）：${String(result.err || '').slice(0, 300)}`,
        warnings: [], ...EMPTY_BATCH_STATS,
      };
    }
    const status = readJsonSafe(path.join(work, 'ai_status.json'), { used: false, reason: '未写出状态' });
    settleAiJob(job, { ok: true, reason: String(status.reason || 'AI 分析完成') });
    // W4.5 成本仪表盘:本次分析的真实 token/耗时按剧落账(仅 used 时计;坏字段 meter 侧自防御)
    if (status.used) {
      const current = getRegistry()?.current?.();
      llmMeter.recordLlmUsage(llmMeter.usageFileOf(getStore), {
        projectId: current?.id || work,
        projectTitle: current?.title || '',
        model: status.usage_model,
        promptTokens: status.usage_prompt_tokens,
        completionTokens: status.usage_completion_tokens,
        durationMs: status.usage_duration_ms,
        batches: status.usage_batches,
      });
    }
    return {
      ok: true,
      used: Boolean(status.used),
      cacheHit: Boolean(status.cache_hit),
      reason: String(status.reason || (status.used ? '分析完成' : '未使用 LLM，已回退规则候选')),
      points: readPoints(work),
      warnings: Array.isArray(status.warnings) ? status.warnings : [],
      batchesTotal: Number(status.batches_total) || 0,
      batchesCached: Number(status.batches_cached) || 0,
      batchesCalled: Number(status.batches_called) || 0,
      episodes: Array.isArray(status.episodes) ? status.episodes : [],
    };
  });

  // 取消进行中的 AI 分析：abort → runPy 杀整棵 python 进程树
  const cancelAiAnalyze = () => {
    if (aiAnalyzeController.current) {
      aiAnalyzeController.current.abort();
      return true;
    }
    return false;
  };
  ipcMain.handle('desktop:ai-analyze-cancel', cancelAiAnalyze);

  ipcMain.handle('desktop:ai-points-get', () => readPoints(workDirOf()));

  ipcMain.handle('desktop:ai-points-set', (_event, points) => {
    const work = workDirOf();
    if (!Array.isArray(points)) return false;
    try {
      const cfg = normalizeProjectConfig(getStore().get().project || {});
      const existing = readJsonSafe(path.join(work, 'ai_highlight.json'), {});
      writePointDoc(work, {
        ...existing,
        provider_id: existing.provider_id || 'manual',
        prompt_hash: existing.prompt_hash || '',
        points,
      }, cfg);
      return true;
    } catch (error) {
      console.warn('[ai-points] 保存失败:', error && error.message);
      return false;
    }
  });

  // 点级标记：未来时间轴打点只改一个点，不整份覆盖（整份会冲掉手动点与 provider 元数据）
  ipcMain.handle('desktop:ai-points-upsert', (_event, rawPoint) => {
    if (!rawPoint || typeof rawPoint !== 'object' || Array.isArray(rawPoint)) {
      return { ok: false, error: '标记点格式不对', points: [] };
    }
    const work = workDirOf();
    try {
      const existing = readJsonSafe(path.join(work, 'ai_highlight.json'), {});
      const doc = { ...existing, points: Array.isArray(existing.points) ? existing.points : [] };
      const point = pointStore.normalizePoint(rawPoint, doc);
      const cfg = normalizeProjectConfig(getStore().get().project || {});
      writePointDoc(work, pointStore.upsertPoint(doc, point), cfg);
      return { ok: true, pointId: point.point_id, points: readPoints(work) };
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error), points: [] };
    }
  });

  ipcMain.handle('desktop:ai-points-delete', (_event, rawId) => {
    const pointId = typeof rawId === 'string' ? rawId.trim() : '';
    if (!pointId) return { ok: false, removed: false, error: '缺少标记点编号', points: [] };
    const work = workDirOf();
    try {
      const existing = readJsonSafe(path.join(work, 'ai_highlight.json'), {});
      const doc = { ...existing, points: Array.isArray(existing.points) ? existing.points : [] };
      const before = doc.points.length;
      const cfg = normalizeProjectConfig(getStore().get().project || {});
      const next = pointStore.removePoint(doc, pointId);
      writePointDoc(work, next, cfg);
      return { ok: true, removed: next.points.length < before, points: readPoints(work) };
    } catch (error) {
      return { ok: false, removed: false, error: String((error && error.message) || error), points: [] };
    }
  });

  // 素材打标聚合：单页工作台的分集网格直接消费这份数据，缺台词表如实报错
  ipcMain.handle('desktop:material-tags', () => {
    const work = workDirOf();
    const subsPath = path.join(work, 'subs_abs.tsv');
    if (!fs.existsSync(subsPath)) {
      return { ok: false, reason: '尚未运行产线，缺少 subs_abs.tsv 台词表。', episodes: [], totalPoints: 0 };
    }
    try {
      const rows = parseSubsTsv(fs.readFileSync(subsPath, 'utf-8'));
      const doc = readJsonSafe(path.join(work, 'ai_highlight.json'), {});
      const points = Array.isArray(doc.points) ? doc.points : [];
      const tags = buildMaterialTags(rows, points, readProbeMap(work));
      return { ok: true, ...tags, generatedAt: new Date().toISOString() };
    } catch (error) {
      return { ok: false, reason: String((error && error.message) || error), episodes: [], totalPoints: 0 };
    }
  });

  ipcMain.handle('desktop:combo-estimate', async (_event, payload) => {
    const work = workDirOf();
    ensureProjectJson(work);
    const configPath = path.join(work, 'project.json');
    // 临时覆盖只进内存，不写 project.json；供 UI 滑块随调随变
    const overrides = payload && typeof payload === 'object'
      && payload.overrides && typeof payload.overrides === 'object'
      && !Array.isArray(payload.overrides) ? payload.overrides : null;
    // v3.1 候选三态：pointIds 未传=全部点；[] =显式空集，绝不回退全部点
    const pointIds = payload && typeof payload === 'object' ? payload.pointIds : undefined;
    const built = comboEstimateArgs({ work, configPath, overrides, pointIds });
    const fallback = {
      total: 0, available: 0, headQuota: 0, tailQuota: 0,
      warnings: ['尚未生成可用组合：请先跑产线并完成 AI 高光识别。'], combos: [],
    };
    if (built.error) return { ...fallback, warnings: [built.error] };
    const result = await runPy('combo_planner.py', built.args);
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
      // W5.1 结构库:给题材时组合器回传结构建议(题材/开场/钩子序列/卡点建议)
      structure: data.structure && typeof data.structure === 'object' ? data.structure : undefined,
    };
  });

  // W4.5 成本仪表盘:本剧/累计 token/费用/耗时 + 单剧均价(驾驶舱成本卡数据源)
  ipcMain.handle('desktop:llm-usage-summary', () => {
    const current = getRegistry()?.current?.();
    const summary = llmMeter.llmUsageSummary(llmMeter.usageFileOf(getStore), current?.id || '');
    return {
      ok: true,
      project: summary.project,
      total: summary.total,
      hasData: summary.total.calls > 0,
    };
  });

  return { readLlmKey, ensureProjectJson };
  // PRD I0-B:Job 取消按 jobId 找到链路,这里把取消句柄交回 main.cjs
  return { cancelAiAnalyze };
};

module.exports = { registerProjectRoutes, comboEstimateArgs };
