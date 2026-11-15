'use strict';
/**
 * llm-meter.cjs — W4.5 LLM 成本仪表盘:按剧累计 token/费用/耗时。
 * 数据源 = ai_status.json 的批次统计 + 本次调用耗时;落盘 userData/llm-usage.json:
 *   { version, total: {calls,promptTokens,completionTokens,cost,durationMs,batches},
 *     projects: [{projectId,projectTitle,calls,promptTokens,completionTokens,cost,durationMs,batches,lastAt}] }
 * 单价表内置常用模型;未知模型费用记 null(tokensOnly),不编价。
 * 纯 node(fs),零第三方依赖;所有函数纯/幂等,错误折进返回值不抛。
 */

const fs = require('node:fs');
const path = require('node:path');

/** 单价表(元 / 千 token):覆盖项目文档与常见中转;未列出的模型不编价(费用 null) */
const PRICING = {
  'glm-5.3-flash': { prompt: 0.002, completion: 0.008 },
  'glm-5.3': { prompt: 0.01, completion: 0.03 },
  'deepseek-v3': { prompt: 0.002, completion: 0.008 },
  'deepseek-r1': { prompt: 0.004, completion: 0.016 },
  'qwen-plus': { prompt: 0.0008, completion: 0.002 },
  'qwen-max': { prompt: 0.0024, completion: 0.0096 },
  'gpt-4o-mini': { prompt: 0.0011, completion: 0.0044 },
  'gpt-4o': { prompt: 0.02, completion: 0.08 },
};

const toCount = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

const normTokens = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** 一次调用的费用(元);未知模型/非法 token → null(不计费但 token 照计) */
const estimateCost = ({ model, promptTokens, completionTokens } = {}) => {
  const price = PRICING[String(model || '').trim()];
  if (!price) return null;
  const p = Number(promptTokens);
  const c = Number(completionTokens);
  if (!Number.isFinite(p) || p < 0 || !Number.isFinite(c) || c < 0) return null;
  return (p * price.prompt + c * price.completion) / 1000;
};

const EMPTY_TOTAL = () => ({ calls: 0, promptTokens: 0, completionTokens: 0, cost: 0, durationMs: 0, batches: 0 });

const readDoc = (file) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.projects)) return parsed;
  } catch {
    // 缺失/损坏都走重建
  }
  return { version: 1, total: EMPTY_TOTAL(), projects: [] };
};

/** 记一笔 LLM 调用(按剧归账);坏字段按 0 计,调用本身照记(真跑了一次) */
const recordLlmUsage = (file, entry) => {
  try {
    const doc = readDoc(file);
    const data = entry && typeof entry === 'object' ? entry : {};
    const projectId = String(data.projectId || '').trim();
    if (!projectId) return { ok: false, error: 'projectId 为空' };
    const promptTokens = normTokens(data.promptTokens);
    const completionTokens = normTokens(data.completionTokens);
    const durationMs = normTokens(data.durationMs);
    const batches = toCount(data.batches);
    const cost = estimateCost({ model: data.model, promptTokens, completionTokens });
    const now = new Date().toISOString();

    let project = doc.projects.find((p) => p && p.projectId === projectId);
    if (!project) {
      project = {
        projectId,
        projectTitle: String(data.projectTitle || projectId),
        calls: 0, promptTokens: 0, completionTokens: 0, cost: null, durationMs: 0, batches: 0, lastAt: '',
      };
      doc.projects.push(project);
    }
    if (data.projectTitle) project.projectTitle = String(data.projectTitle);
    project.calls += 1;
    project.promptTokens += promptTokens;
    project.completionTokens += completionTokens;
    project.durationMs += durationMs;
    project.batches += batches;
    project.cost = cost === null ? project.cost : Math.round(((project.cost || 0) + cost) * 1e6) / 1e6;
    project.lastAt = now;

    doc.total = doc.total && typeof doc.total === 'object' ? doc.total : EMPTY_TOTAL();
    doc.total.calls = (doc.total.calls || 0) + 1;
    doc.total.promptTokens = (doc.total.promptTokens || 0) + promptTokens;
    doc.total.completionTokens = (doc.total.completionTokens || 0) + completionTokens;
    doc.total.durationMs = (doc.total.durationMs || 0) + durationMs;
    doc.total.batches = (doc.total.batches || 0) + batches;
    doc.total.cost = cost === null ? (doc.total.cost || 0) : Math.round(((doc.total.cost || 0) + cost) * 1e6) / 1e6;
    doc.version = 1;

    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(doc, null, 2), 'utf-8');
    return { ok: true, cost };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
};

/** 读累计账本;缺失/损坏 → {ok:false, total:空, projects:[]} 不抛 */
const loadLlmUsage = (file) => {
  let doc = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.projects)) doc = parsed;
  } catch {
    doc = null;
  }
  return {
    ok: doc !== null,
    total: { ...EMPTY_TOTAL(), ...(doc?.total && typeof doc.total === 'object' ? doc.total : {}) },
    projects: doc ? doc.projects.filter((p) => p && p.projectId) : [],
  };
};

/** 汇总:累计 + 本剧(单剧均价 = 费用 / 千 token);无数据/无该剧 → 空结构不抛 */
const llmUsageSummary = (file, projectId) => {
  const loaded = loadLlmUsage(file);
  const project = loaded.projects.find((p) => p.projectId === projectId) || {
    projectId: projectId || '', projectTitle: '', calls: 0, promptTokens: 0,
    completionTokens: 0, cost: null, durationMs: 0, batches: 0, lastAt: '',
  };
  const projectTokens = project.promptTokens + project.completionTokens;
  const totalTokens = loaded.total.promptTokens + loaded.total.completionTokens;
  return {
    ok: loaded.ok,
    project: {
      ...project,
      costPerKToken: project.cost !== null && projectTokens > 0 ? (project.cost / projectTokens) * 1000 : 0,
    },
    total: {
      ...loaded.total,
      costPerKToken: loaded.total.cost > 0 && totalTokens > 0 ? (loaded.total.cost / totalTokens) * 1000 : 0,
    },
  };
};

/** 账本落盘位置:userData 根(与 llm-secrets.json 同层);由 main 注入 userData 路径 */
let usageFilePath = '';
const setUsageFilePath = (file) => { usageFilePath = String(file || ''); };
/** 默认账本路径解析:优先显式注入,否则从 store 的配置根推导(测试/兜底) */
const usageFileOf = (getStore) => {
  if (usageFilePath) return usageFilePath;
  try {
    const cfg = getStore?.()?.get?.() || {};
    if (cfg.__userDataDir) return path.join(cfg.__userDataDir, 'llm-usage.json');
  } catch {
    // store 不可用时走相对兜底(仅测试环境可达)
  }
  return path.join(process.cwd(), 'llm-usage.json');
};

module.exports = { PRICING, estimateCost, recordLlmUsage, loadLlmUsage, llmUsageSummary, setUsageFilePath, usageFileOf };
