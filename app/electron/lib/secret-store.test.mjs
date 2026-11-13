import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SecretStore } from './secret-store.cjs';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-secret-'));

test('有 safeStorage 时写密文、不落明文，且能读回', () => {
  const dir = tmpDir();
  const fake = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc:${s}`, 'utf-8'),
    decryptString: (b) => b.toString('utf-8').replace(/^enc:/, ''),
  };
  const store = new SecretStore({ dir, safeStorage: fake });
  const result = store.write('sk-live-123');
  assert.equal(result.encrypted, true);
  assert.equal(fs.existsSync(path.join(dir, 'llm-secrets.json')), false);
  assert.equal(fs.existsSync(path.join(dir, 'llm-secrets.enc')), true);
  assert.equal(store.read(), 'sk-live-123');
  // 密文文件本身不含明文 Key
  const raw = fs.readFileSync(path.join(dir, 'llm-secrets.enc'), 'utf-8');
  assert.equal(raw.includes('sk-live-123'), false);
});

test('无 safeStorage 时退回明文，并提示未加密', () => {
  const dir = tmpDir();
  const store = new SecretStore({ dir, safeStorage: { isEncryptionAvailable: () => false } });
  const result = store.write('sk-plain');
  assert.equal(result.encrypted, false);
  assert.equal(store.read(), 'sk-plain');
});

test('历史明文文件在加密可用时仍可读，加密写后删除明文', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'llm-secrets.json'), JSON.stringify({ apiKey: 'legacy-key' }), 'utf-8');
  const fake = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc:${s}`, 'utf-8'),
    decryptString: (b) => b.toString('utf-8').replace(/^enc:/, ''),
  };
  const store = new SecretStore({ dir, safeStorage: fake });
  assert.equal(store.read(), 'legacy-key');
  store.write('new-key');
  assert.equal(fs.existsSync(path.join(dir, 'llm-secrets.json')), false);
  assert.equal(store.read(), 'new-key');
});

test('没有 Key 文件时返回空串', () => {
  const store = new SecretStore({ dir: tmpDir(), safeStorage: null });
  assert.equal(store.read(), '');
});
