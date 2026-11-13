'use strict';

/**
 * 轻量结构化日志（PRD 非功能「日志」）。
 * 按天写 userData/logs/app-YYYY-MM-DD.log，单行 JSON；不写 Key、不写素材内容。
 * 同时兜住未捕获异常/未处理 rejection，保证崩溃有据可查。
 */

const fs = require('node:fs');
const path = require('node:path');

const dayKey = () => new Date().toISOString().slice(0, 10);

class Logger {
  constructor({ dir } = {}) {
    this.dir = dir ? path.join(dir, 'logs') : '';
    this.stream = null;
    this.file = '';
  }

  ensure() {
    if (!this.dir) return false;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const file = path.join(this.dir, `app-${dayKey()}.log`);
      if (this.stream && file === this.file) return true;
      if (this.stream) this.stream.end();
      this.file = file;
      this.stream = fs.createWriteStream(file, { flags: 'a', encoding: 'utf-8' });
      return true;
    } catch {
      return false;
    }
  }

  write(level, message, meta) {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      message: String(message || ''),
      ...(meta && typeof meta === 'object' ? { meta } : {}),
    });
    if (this.ensure() && this.stream) this.stream.write(line + '\n');
    if (level === 'error') console.error(line);
  }

  info(message, meta) { this.write('info', message, meta); }
  warn(message, meta) { this.write('warn', message, meta); }
  error(message, meta) { this.write('error', message, meta); }

  tail(lines = 300) {
    try {
      const content = fs.readFileSync(this.file, 'utf-8');
      return content.split(/\r?\n/).slice(-lines).join('\n');
    } catch {
      return '';
    }
  }

  installProcessHandlers() {
    process.on('uncaughtException', (error) => {
      this.error('uncaughtException', { message: String(error && error.message), stack: String(error && error.stack).slice(0, 4000) });
    });
    process.on('unhandledRejection', (reason) => {
      this.error('unhandledRejection', { reason: String(reason).slice(0, 2000) });
    });
  }

  close() {
    if (this.stream) this.stream.end();
    this.stream = null;
  }
}

module.exports = { Logger };
