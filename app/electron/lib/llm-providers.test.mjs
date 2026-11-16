import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  sanitizeEntry, readProviders, saveProviderState, providerTestTarget, ProviderKeyStore, newProviderId,
} from './llm-providers.cjs';

const fakeSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`enc:${s}`, 'utf-8'),
  decryptString: (b) => b.toString('utf-8').replace(/^enc:/, ''),
};

test('sanitizeEntry 只保留五个白名单字段并裁长度', () => {
  const entry = sanitizeEntry({
    id: 'p1', name: ' 中转 A ', baseUrl: 'https://a.example.com/v1///', model: ' gpt-x ',
    apiKey: 'SHOULD-NOT-LEAK', _key: 'SECRET', hacker: true, createdAt: '2026-11-16T00:00:00Z',
  });
  assert.deepEqual(Object.keys(entry).sort(), ['baseUrl', 'createdAt', 'id', 'model', 'name']);
  assert.equal(entry.name, '中转 A');
  assert.equal(entry.baseUrl, 'https://a.example.com/v1');
  assert.equal(entry.model, 'gpt-x');
  assert.ok(!JSON.stringify(entry).includes('SHOULD-NOT-LEAK'));
});

test('readProviders 丢坏条目、裁超量，只认对象', () => {
  const providers = [
    { id: 'a', name: 'A', baseUrl: 'https://a/v1', model: 'm1', createdAt: 't' },
    null, 'junk', { name: 'no-id' }, { id: 'b' },
    { id: 'c', name: 'C' },
  ];
  const list = readProviders({ llmProviders: providers });
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 'a');
  assert.equal(list[1].id, 'c');
  assert.deepEqual(readProviders({}), []);
  assert.deepEqual(readProviders({ llmProviders: 'x' }), []);
});

test('saveProviderState：同步激活项到 llmBaseUrl/llmModel，激活项失效回退首个', () => {
  const providers = [
    { id: 'p1', name: '中转', baseUrl: 'https://relay.example.com/v1', model: 'glm-5.3-flash' },
    { id: 'p2', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
  ];
  const result = saveProviderState({
    currentProject: { llmModel: 'old' },
    providers,
    activeProviderId: 'p2',
    readKey: () => '',
    writeKey: () => {},
  });
  assert.equal(result.activeProviderId, 'p2');
  assert.equal(result.project.llmBaseUrl, 'https://api.openai.com/v1');
  assert.equal(result.project.llmModel, 'gpt-4o');
  assert.equal(result.project.llmProviders.length, 2);
  assert.ok(!JSON.stringify(result.project).includes('_key'));

  const fallback = saveProviderState({
    currentProject: {},
    providers,
    activeProviderId: 'ghost',
    readKey: () => '',
    writeKey: () => {},
  });
  assert.equal(fallback.activeProviderId, 'p1');
  assert.equal(fallback.project.llmBaseUrl, 'https://relay.example.com/v1');
});

test('saveProviderState：id 去重保首个；清单外条目的 _key 不落盘', () => {
  const providers = [
    { id: 'p1', name: 'A', baseUrl: 'https://a/v1', model: 'm' },
    { id: 'p1', name: 'A2', baseUrl: 'https://b/v1', model: 'm' },
    { id: 'p2', name: 'B', _key: 'sk-two' },
  ];
  const written = [];
  const result = saveProviderState({
    currentProject: {},
    providers,
    activeProviderId: 'p1',
    readKey: () => '',
    writeKey: (id, key) => written.push([id, key]),
  });
  assert.equal(result.providers.length, 2);
  assert.equal(result.providers[0].name, 'A');
  // 去重条目只写第一个出现的
  assert.deepEqual(written, [['p2', 'sk-two']]);
});

test('saveProviderState：writeKey 抛错时 keyResults 如实报错且不影响清单', () => {
  const result = saveProviderState({
    currentProject: {},
    providers: [{ id: 'p1', name: 'A', _key: 'k' }],
    activeProviderId: 'p1',
    readKey: () => '',
    writeKey: () => { throw new Error('disk full'); },
  });
  assert.equal(result.keyResults[0].ok, false);
  assert.match(result.keyResults[0].error, /disk full/);
  assert.equal(result.providers.length, 1);
});

test('providerTestTarget：只认清单内 baseUrl，安全规则与 llm-test 一致', () => {
  const project = { llmProviders: [{ id: 'p1', name: 'A', baseUrl: 'https://a.example.com/v1', model: 'm' }] };
  const ok = providerTestTarget({ project, providerId: 'p1', readKey: () => 'sk-1' });
  assert.equal(ok.ok, true);
  assert.equal(ok.baseUrl, 'https://a.example.com/v1');
  assert.equal(ok.key, 'sk-1');

  assert.equal(providerTestTarget({ project, providerId: 'nope', readKey: () => '' }).code, 'not-found');
  const bad = providerTestTarget({
    project: { llmProviders: [{ id: 'p1', name: 'A', baseUrl: 'http://169.254.169.254/v1', model: '' }] },
    providerId: 'p1', readKey: () => '',
  });
  assert.equal(bad.code, 'blocked-host');
  const creds = providerTestTarget({
    project: { llmProviders: [{ id: 'p1', name: 'A', baseUrl: 'https://user:pass@a.com/v1', model: '' }] },
    providerId: 'p1', readKey: () => '',
  });
  assert.equal(creds.code, 'credentials-in-url');
});

test('providerTestTarget：草稿地址允许保存前测试；Key 仍按 providerId 从存储读', () => {
  const project = { llmProviders: [{ id: 'p1', name: 'A', baseUrl: 'https://old.example.com/v1', model: 'm-old' }] };
  // 编辑中改了地址未保存：用草稿地址测试，Key 仍读 p1 的已存 Key
  const draft = providerTestTarget({
    project, providerId: 'p1', readKey: () => 'sk-saved',
    draft: { baseUrl: 'https://new.example.com/v1/', model: 'm-new' },
  });
  assert.equal(draft.ok, true);
  assert.equal(draft.baseUrl, 'https://new.example.com/v1');
  assert.equal(draft.entry.model, 'm-new');
  assert.equal(draft.key, 'sk-saved');
  // 新增未保存（清单里没有该 id）：有草稿地址就放行，Key 为空
  const fresh = providerTestTarget({
    project, providerId: 'prov-new', readKey: () => '',
    draft: { baseUrl: 'https://fresh.example.com/v1', model: '' },
  });
  assert.equal(fresh.ok, true);
  assert.equal(fresh.baseUrl, 'https://fresh.example.com/v1');
  assert.equal(fresh.key, '');
  // 没有草稿地址时，清单外 id 仍然拒绝
  assert.equal(providerTestTarget({ project, providerId: 'prov-new', readKey: () => '' }).code, 'not-found');
  // 草稿地址同样过安全规则
  const blocked = providerTestTarget({
    project, providerId: 'p1', readKey: () => '',
    draft: { baseUrl: 'http://169.254.169.254/v1', model: '' },
  });
  assert.equal(blocked.code, 'blocked-host');
});

test('ProviderKeyStore：每个供应商独立加密文件，互不串号', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-provkeys-'));
  try {
    const store = new ProviderKeyStore({ dir, safeStorage: fakeSafeStorage });
    store.write('prov-1', 'sk-one');
    store.write('prov-2', 'sk-two');
    assert.equal(store.read('prov-1'), 'sk-one');
    assert.equal(store.read('prov-2'), 'sk-two');
    // 文件确实分开
    assert.equal(fs.readdirSync(dir).filter((f) => f.includes('prov-1')).length, 1);
    // 非法字符被清洗，不落任意文件名
    store.write('../../evil', 'sk-evil');
    assert.equal(fs.readdirSync(dir).some((f) => f.includes('..')), false);
    assert.equal(store.read('../../evil'), 'sk-evil'); // 清洗后归并到 'evil' 域，读回一致
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('newProviderId 形如 prov-xxxx 且不重复', () => {
  const a = newProviderId();
  const b = newProviderId();
  assert.match(a, /^prov-[0-9a-f]{8}$/);
  assert.notEqual(a, b);
});
