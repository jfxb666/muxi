'use strict';

/**
 * Job 日志落盘(PRD P0: `log_path` 绝对路径,界面可一键打开)。
 *
 * 为什么是独立文件而不是只留内存里的最近两条:
 * - 0.6.0「跑不通」的断点要靠完整日志定位,I0-A 的第一步就是「跑一次并留完整日志」;
 * - 关掉应用、第二天回来,日志仍要在 `<userData>/jobs/<job_id>.log`(方案 B:与 Job 同寿命,
 *   不随 workDir 被重建/清理而消失);
 * - 首行写一行 JSON 头(kind / 启动时间 / 命令 / cwd / python 版本),后面是子进程原样输出,
 *   不带任何密钥(env 里的 Key 绝不进日志)。
 *
 * 纯 node 文件系统 + 可注入的 stream 工厂,不 import electron,便于单测。
 */

const fs = require('node:fs');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');

/** 单个 Job 日志上限(超过后滚动成 `.1`,只留两份,防磁盘被无限日志吃掉) */
const MAX_LOG_BYTES = 8 * 1024 * 1024;

/** §P0 job_id 只是可读短 id,文件名仍要过一次安全字符白名单 */
const sanitizeLogId = (jobId, fallback = 'job') =>
  String(jobId ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || fallback;

const logFileName = (jobId) => `${sanitizeLogId(jobId)}.log`;

/** null = 不落盘(测试/无目录);返回'file'表示走真实文件 */
const jobLogPath = (dir, jobId) => (dir ? path.join(path.resolve(dir), logFileName(jobId)) : '');

/**
 * 打开一条 Job 日志。
 * opts:
 *   dir      日志目录(userData/jobs)
 *   jobId    Job id
 *   header   {kind, label, command, args, cwd, projectId, ...} 写成首行 JSON
 *   createStream  (file, opts) => Writable  —— 测试注入用,默认 fs.createWriteStream
 *   返回 {path, write(text), writeStdout(chunk), writeStderr(chunk), mark(text), close(), bytes()}
 */
const openJobLog = ({ dir = '', jobId = '', header = {}, createStream } = {}) => {
  const file = jobLogPath(dir, jobId);
  const disabled = !file;
  let stream = null;
  let bytes = 0;
  let closed = false;
  const stdoutDecoder = new StringDecoder('utf8');
  const stderrDecoder = new StringDecoder('utf8');

  const open = () => {
    if (closed || stream || disabled) return stream;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // 超上限先滚动,再以追加模式打开:进程崩了也不会丢已写内容
      try {
        const size = fs.statSync(file).size;
        if (size >= MAX_LOG_BYTES) fs.renameSync(file, `${file}.1`);
      } catch {
        /* 文件还不存在,没什么可滚动的 */
      }
      const factory = typeof createStream === 'function' ? createStream : fs.createWriteStream;
      stream = factory(file, { flags: 'a', encoding: 'utf-8' });
      if (stream && typeof stream.on === 'function') {
        // 磁盘不可写不挡任务:写失败悄悄停,任务本身的错误仍走 result/Job
        stream.on('error', () => {
          stream = null;
        });
      }
    } catch {
      stream = null;
    }
    return stream;
  };

  const raw = (text) => {
    if (!text || closed) return;
    const target = open();
    if (!target || typeof target.write !== 'function') return;
    try {
      const line = String(text);
      target.write(line);
      bytes += Buffer.byteLength(line, 'utf8');
    } catch {
      stream = null;
    }
  };

  /** 带时间戳的一行:子进程输出原样写,主进程自己的标注加 `[muxi]` 前缀便于区分 */
  const write = (text) => raw(`${String(text || '').replace(/\r?\n$/, '')}\n`);

  const mark = (text) => write(`[muxi] ${new Date().toISOString()} ${String(text || '')}`);

  const writeHeader = () => {
    const head = {
      jobId: String(jobId || ''),
      logPath: file,
      createdAt: new Date().toISOString(),
      ...(header && typeof header === 'object' ? header : {}),
    };
    mark(`开始 ${JSON.stringify(head)}`);
  };

  const writeStdout = (chunk) => {
    // 字节流按 UTF-8 解码后再写:中文日志在 chunk 边界被劈开也不会出乱码
    raw(stdoutDecoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))));
  };

  const writeStderr = (chunk) => {
    raw(stderrDecoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))));
  };

  const close = ({ note = '' } = {}) => {
    if (closed) return;
    // 收尾行必须在 closed=true 之前写,否则被 raw() 的守卫吞掉
    if (note) mark(note);
    const tail = stdoutDecoder.end();
    const errTail = stderrDecoder.end();
    if (tail) raw(tail);
    if (errTail) raw(errTail);
    closed = true;
    try {
      if (stream && typeof stream.end === 'function') stream.end();
    } catch {
      /* 关闭失败不影响任务 */
    }
    stream = null;
  };

  if (!disabled) writeHeader();

  return {
    path: file,
    enabled: !disabled,
    write,
    writeStdout,
    writeStderr,
    mark,
    close,
    bytes: () => bytes,
    closed: () => closed,
  };
};

/** 读日志尾:界面「查看日志」用,只读最后 n 行(30+ 集跑到 render 时日志可能上百 KB) */
const readJobLogTail = (file, lines = 200, maxBytes = 256 * 1024) => {
  if (!file) return { ok: false, error: '没有日志路径' };
  let handle;
  try {
    const stat = fs.statSync(file);
    handle = fs.openSync(file, 'r');
    const size = stat.size;
    const start = Math.max(0, size - maxBytes);
    const buffer = Buffer.alloc(size - start);
    fs.readSync(handle, buffer, 0, buffer.length, start);
    const text = buffer.toString('utf8');
    const all = text.split(/\r?\n/);
    const tail = all.slice(-Math.max(1, Number(lines) || 200)).join('\n');
    return { ok: true, path: file, size, truncated: start > 0, text: tail };
  } catch (error) {
    return { ok: false, path: file, error: String((error && error.message) || error) };
  } finally {
    if (handle !== undefined) {
      try {
        fs.closeSync(handle);
      } catch {
        /* 已关闭 */
      }
    }
  }
};

module.exports = { MAX_LOG_BYTES, sanitizeLogId, logFileName, jobLogPath, openJobLog, readJobLogTail };