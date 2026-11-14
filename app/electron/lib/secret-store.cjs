'use strict';

/**
 * LLM Key 加密落盘（PRD F11）。
 * - 优先 Electron safeStorage（Windows 走 DPAPI），密文写 llm-secrets.enc；
 * - safeStorage 不可用时退回明文 llm-secrets.json（仅限开发环境），并在返回值里告知；
 * - 兼容历史明文文件：读取时自动回退，写入加密后删除旧文件。
 * 模块不 import electron：safeStorage 由 main.cjs 注入，便于单测用假实现。
 */

const fs = require('node:fs');
const path = require('node:path');

const readJsonSafe = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) || fallback;
  } catch {
    return fallback;
  }
};

class SecretStore {
  /**
   * @param {object} opts
   * @param {string} opts.dir - userData 目录
   * @param {{isEncryptionAvailable: () => boolean, encryptString: (s: string) => Buffer, decryptString: (b: Buffer) => string}} [opts.safeStorage]
   * @param {string} [opts.name] - 密钥域：llm(默认,兼容历史文件名 llm-secrets.*) / github 等各自独立文件
   */
  constructor({ dir, safeStorage, name = 'llm' } = {}) {
    if (!dir) throw new Error('SecretStore: dir 必填');
    this.dir = dir;
    const base = name === 'llm' ? 'llm-secrets' : `${name}-secrets`;
    this.encFile = path.join(dir, `${base}.enc`);
    this.legacyFile = path.join(dir, `${base}.json`);
    this.safeStorage = safeStorage || null;
  }

  encryptionAvailable() {
    try {
      return Boolean(this.safeStorage && this.safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  read() {
    // 加密文件优先
    if (fs.existsSync(this.encFile) && this.encryptionAvailable()) {
      try {
        const doc = readJsonSafe(this.encFile, {});
        const buf = Buffer.from(String(doc.cipher || ''), 'base64');
        return String(this.safeStorage.decryptString(buf) || '');
      } catch {
        return '';
      }
    }
    // 历史明文兼容
    const legacy = readJsonSafe(this.legacyFile, {});
    return String(legacy.apiKey || '');
  }

  write(key) {
    const value = String(key || '').trim();
    fs.mkdirSync(this.dir, { recursive: true });
    if (this.encryptionAvailable()) {
      const cipher = this.safeStorage.encryptString(value);
      const tmp = `${this.encFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, cipher: Buffer.from(cipher).toString('base64') }), 'utf-8');
      fs.renameSync(tmp, this.encFile);
      // 迁移成功后删明文，避免两份并存
      try { fs.rmSync(this.legacyFile, { force: true }); } catch { /* 忽略 */ }
      return { encrypted: true };
    }
    fs.writeFileSync(this.legacyFile, JSON.stringify({ apiKey: value }), { encoding: 'utf-8', mode: 0o600 });
    return { encrypted: false };
  }
}

module.exports = { SecretStore };
