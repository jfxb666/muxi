'use strict';

/**
 * 多供应商接入层（Cherry Studio 式「自定义供应商」）。
 *
 * - 供应商清单（名称 / Base URL / 模型名 / API Key）落 config.json 的 project.llmProviders，
 *   只存非敏感字段；Key 走 SecretStore 域 'llm-providers'，按 providerId 分别加密。
 * - 激活供应商(activeProviderId)保存时把它的 baseUrl/model 同步进 llmBaseUrl/llmModel，
 *   保持 Python 产线(llm_hooks.py)与 desktop:llm-test 的既有契约不变。
 * - Key 只能发往同一供应商条目里登记的 baseUrl：测试/连通性永远从清单取址，
 *   渲染层不得指定任意主机（防止带着真实 Key 发往外部地址）。
 *
 * 纯 CommonJS、不依赖 electron，可直接 node --test。
 */

const crypto = require('node:crypto');
const { SecretStore } = require('./secret-store.cjs');

const MAX_PROVIDERS = 20;
const PROVIDER_SECRET_DOMAIN = 'llm-providers';

/** 清单条目白名单：只保留这五个非敏感字段 */
const sanitizeEntry = (raw) => {
  const out = {
    id: String(raw?.id || '').slice(0, 64),
    name: String(raw?.name || '').trim().slice(0, 100),
    baseUrl: String(raw?.baseUrl || '').trim().slice(0, 500).replace(/\/+$/, ''),
    model: String(raw?.model || '').trim().slice(0, 200),
    createdAt: String(raw?.createdAt || '').slice(0, 40),
  };
  return out;
};

/** 读清单（忽略坏条目），并裁掉超量尾部 */
const readProviders = (project) => {
  const raw = project && Array.isArray(project.llmProviders) ? project.llmProviders : [];
  return raw
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    .map(sanitizeEntry)
    .filter((item) => item.id && item.name)
    .slice(0, MAX_PROVIDERS);
};

const activeIdOf = (project) => {
  const value = project && project.activeProviderId;
  return typeof value === 'string' ? value : '';
};

/** 供应商 Key 域：每个 provider 一把独立加密文件 */
class ProviderKeyStore {
  constructor({ dir, safeStorage }) {
    this.dir = dir;
    this.safeStorage = safeStorage || null;
    this.cache = new Map();
  }

  #storeOf(providerId) {
    const safeId = String(providerId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default';
    if (!this.cache.has(safeId)) {
      this.cache.set(safeId, new SecretStore({ dir: this.dir, safeStorage: this.safeStorage, name: `${PROVIDER_SECRET_DOMAIN}--${safeId}` }));
    }
    return this.cache.get(safeId);
  }

  read(providerId) {
    try { return this.#storeOf(providerId).read(); } catch { return ''; }
  }

  write(providerId, key) {
    return this.#storeOf(providerId).write(key);
  }

  encryptionAvailable() {
    try { return Boolean(this.safeStorage && this.safeStorage.isEncryptionAvailable()); } catch { return false; }
  }
}

/**
 * 保存供应商清单 + 激活项，并把激活项的 baseUrl/model 同步进参数中心键。
 * @param {object} args
 * @param {object} args.currentProject - store.project 现值
 * @param {Array} args.providers - 新清单（可含临时 _key 字段，写完即剥除）
 * @param {string} args.activeProviderId - 激活供应商 id
 * @param {(providerId: string) => string} args.readKey
 * @param {(providerId: string, key: string) => void} args.writeKey
 * @returns {{ project: object, providers: Array, activeProviderId: string, keyResults: Array }}
 */
const saveProviderState = ({ currentProject, providers, activeProviderId, readKey, writeKey }) => {
  const clean = (Array.isArray(providers) ? providers : [])
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    .filter((item) => String(item.id || '') && String(item.name || '').trim());
  // id 去重（渲染层并发新增可能撞 id，保首个），再裁长度与字段
  const seen = new Set();
  const unique = [];
  for (const item of clean) {
    const id = String(item.id);
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(sanitizeEntry(item));
    if (unique.length >= MAX_PROVIDERS) break;
  }
  const activeId = unique.some((item) => item.id === activeProviderId)
    ? activeProviderId
    : (unique[0]?.id || '');
  // Key 写入：只处理带 _key 字段且已入清单的条目（新增/改 Key）；空串=清除该供应商 Key。
  // 重复 id 只认第一个出现的；清单外条目一律不落 Key。
  const keyResults = [];
  const keySeen = new Set();
  for (const item of providers || []) {
    if (!item || typeof item !== 'object' || !item.id) continue;
    if (typeof item._key !== 'string') continue;
    if (!seen.has(item.id) || keySeen.has(item.id)) continue;
    keySeen.add(item.id);
    try {
      writeKey(item.id, item._key.trim());
      keyResults.push({ id: item.id, ok: true });
    } catch (error) {
      keyResults.push({ id: item.id, ok: false, error: String((error && error.message) || error) });
    }
  }
  const active = unique.find((item) => item.id === activeId);
  const nextProject = {
    ...(currentProject || {}),
    llmProviders: unique,
    activeProviderId: activeId,
    // 激活项同步进参数中心既有键，Python 产线契约不变
    llmBaseUrl: active?.baseUrl || '',
    llmModel: active?.model || '',
  };
  return { project: nextProject, providers: unique, activeProviderId: activeId, keyResults };
};

/**
 * 连通性测试（复用 desktop:llm-test 的安全规则）：
 * 只接受本清单内 providerId 对应的 baseUrl，绝不接受渲染层随手传的 URL。
 * draft.baseUrl 允许渲染层用「编辑中还没保存」的地址做连通测试（获取模型不强制先保存）；
 * 但 Key 仍只从加密存储按 providerId 读取，绝不接受渲染层传 Key。
 */
const providerTestTarget = ({ project, providerId, readKey, draft } = {}) => {
  const list = readProviders(project);
  const saved = list.find((item) => item.id === providerId);
  const draftBaseUrl = String(draft?.baseUrl || '').trim().replace(/\/+$/, '');
  // 没有草稿地址时必须已入清单；有草稿地址时允许「新增未保存」的临时测试
  const saved2 = saved || { id: providerId, name: '', baseUrl: '', model: '' };
  const entry = draftBaseUrl || saved ? { ...saved2, model: String(draft?.model || '').trim() || saved2.model } : null;
  if (!entry) return { ok: false, code: 'not-found', message: '供应商不存在或已被删除。' };
  const baseUrl = draftBaseUrl || entry.baseUrl;
  if (!baseUrl) return { ok: false, code: 'no-base-url', message: '该供应商还没填接口地址。' };
  let target;
  try { target = new URL(baseUrl); } catch {
    return { ok: false, code: 'bad-url', message: '接口地址格式不对，请填完整的 http(s) 地址。' };
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return { ok: false, code: 'bad-protocol', message: '接口地址只能用 http 或 https。' };
  }
  if (target.username || target.password) {
    return { ok: false, code: 'credentials-in-url', message: '接口地址里不能带账号密码。' };
  }
  const host = target.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal'
      || host.endsWith('.metadata.google.internal')) {
    return { ok: false, code: 'blocked-host', message: '这个接口地址不允许使用。' };
  }
  return { ok: true, entry: { ...entry, baseUrl }, baseUrl, key: String(readKey(providerId) || '') };
};

/** 新增供应商的默认 id：短随机，避免与既有条目冲突 */
const newProviderId = () => `prov-${crypto.randomBytes(4).toString('hex')}`;

module.exports = {
  MAX_PROVIDERS,
  PROVIDER_SECRET_DOMAIN,
  sanitizeEntry,
  readProviders,
  activeIdOf,
  ProviderKeyStore,
  saveProviderState,
  providerTestTarget,
  newProviderId,
};
