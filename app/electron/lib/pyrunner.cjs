'use strict';

const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');

/** 产线 Python 进度行的固定前缀(注意尾部有一个空格) */
const PROGRESS_PREFIX = 'PROGRESS ';

/**
 * 解析进度行协议:以「PROGRESS 」开头、后跟 JSON 对象的行。
 * 非 PROGRESS 行 / 坏 JSON / 解析出非对象(数字、字符串、数组、null)一律返回 null,
 * 调用方把 null 当普通日志行处理。
 */
const parseProgressLine = (line) => {
  if (typeof line !== 'string' || !line.startsWith(PROGRESS_PREFIX)) return null;
  let parsed;
  try {
    parsed = JSON.parse(line.slice(PROGRESS_PREFIX.length));
  } catch {
    return null;
  }
  // 数组在 JS 里 typeof 也是 'object',但协议约定 payload 必须是键值对象
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed;
};

/**
 * 取行数组末 n 行(默认 200)合并成一段文本;
 * stderr 可能很长,失败摘要只留尾部够定位即可。
 */
const stderrTail = (lines, n = 200) =>
  (Array.isArray(lines) ? lines : []).slice(-n).join('\n');

/**
 * 行缓冲器:stdout/stderr 是字节流,一次 data 可能只来半行。
 * chunk 先经 StringDecoder 解码(防 UTF-8 多字节字符被 chunk 边界劈开),
 * 再按 \r?\n 切行,末段残余前缀留到下一个 chunk 或 EOF 时补齐。
 */
const createLineSplitter = (onLine) => {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  return {
    push(chunk) {
      buffer += decoder.write(chunk);
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() || '';
      for (const part of parts) onLine(part);
    },
    end() {
      buffer += decoder.end();
      if (buffer) onLine(buffer); // 最后一行没有换行符也要给出去
      buffer = '';
    },
  };
};

/**
 * 通用子进程运行器(调用方传可执行文件全路径,如 venv python;测试用 node 自身):
 * - stdout 逐行过 PROGRESS 协议,非空 payload 回调 onEvent;原始行全量累积进 stdout
 * - stderr 逐行累积,可选 onError 实时透出做日志;结束时取末 200 行当 stderrTail
 * - 统一 resolve 不 reject:非零退出 / 中止 / spawn 失败都走结果对象,调用方好接
 */
const runPipelineProcess = ({
  command,
  args = [],
  cwd,
  env,
  signal,
  onEvent,
  onError,
} = {}) =>
  new Promise((resolve) => {
    if (signal && signal.aborted) {
      // 进来前就已取消:不 spawn,避免白启动一个产线进程
      resolve({ code: null, ok: false, canceled: true, stdout: '', stderrTail: '' });
      return;
    }

    // env 传了就整体替换(合并 process.env 是调用方的事),没传就继承当前进程环境;
    // 无论哪种都兜底补编码,保证 Python 往管道里写的是 UTF-8,Windows 默认 GBK 会出乱码
    let spawnEnv = { ...(env || process.env) };
    if (!Object.prototype.hasOwnProperty.call(spawnEnv, 'PYTHONIOENCODING')) {
      spawnEnv.PYTHONIOENCODING = 'utf-8';
    }

    const stdoutLines = [];
    const stderrLines = [];
    let killed = false;
    let settled = false;
    let callbackError = null;

    // 回调是调用方(最终是渲染层转发)的地盘,它坏了不该连累产线任务:
    // 吞掉异常、记下首错,任务照常结算
    const safeInvoke = (callback, arg) => {
      if (typeof callback !== 'function') return;
      try {
        callback(arg);
      } catch (error) {
        if (!callbackError) callbackError = error;
      }
    };

    const child = spawn(command, args, {
      cwd,
      env: spawnEnv,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutSplitter = createLineSplitter((line) => {
      stdoutLines.push(line);
      const payload = parseProgressLine(line);
      if (payload) safeInvoke(onEvent, payload);
    });
    const stderrSplitter = createLineSplitter((line) => {
      stderrLines.push(line);
      safeInvoke(onError, line);
    });
    if (child.stdout) child.stdout.on('data', (chunk) => stdoutSplitter.push(chunk));
    if (child.stderr) child.stderr.on('data', (chunk) => stderrSplitter.push(chunk));

    const tail = () => stderrTail(stderrLines);

    // 只结算一次:error 和 close 在某些失败场景会先后到达
    const settle = (result) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      if (callbackError) result.callbackError = callbackError;
      resolve(result);
    };

    const killTree = () => {
      if (killed || !child.pid) return;
      killed = true;
      if (process.platform === 'win32') {
        // Windows 上 child.kill() 只杀得了直接子进程,产线 python 会拉 ffmpeg 等孙进程,
        // 得用 taskkill 连整棵进程树一起强杀;error 事件必须有人接,否则会炸宿主
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
          .on('error', () => {});
      } else {
        child.kill('SIGKILL');
      }
    };

    function onAbort() {
      killTree();
    }

    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    child.on('error', (error) => {
      // spawn 失败(路径不存在等):按错误结果 resolve,不抛异常
      settle({
        code: null,
        ok: false,
        error: String((error && error.message) || error),
        stderrTail: tail(),
      });
    });

    child.on('close', (code) => {
      // close 在 stdio 流全部收完后触发,此刻冲刷残余半行是安全的
      stdoutSplitter.end();
      stderrSplitter.end();
      if (killed) {
        settle({
          code: null,
          ok: false,
          canceled: true,
          stdout: stdoutLines.join('\n'),
          stderrTail: tail(),
        });
        return;
      }
      settle({
        code,
        ok: code === 0,
        stdout: stdoutLines.join('\n'),
        stderrTail: tail(),
      });
    });
  });

module.exports = {
  parseProgressLine,
  stderrTail,
  runPipelineProcess,
};
