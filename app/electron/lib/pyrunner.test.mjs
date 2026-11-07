import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProgressLine, stderrTail, runPipelineProcess } from './pyrunner.cjs';

// ---------- parseProgressLine ----------

test('parseProgressLine: 正常 PROGRESS 行 → 解析出 payload 对象', () => {
  const line =
    'PROGRESS {"task":"ocr","phase":"run","percent":30,"current":3,"total":10,"file":"2.mp4"}';
  assert.deepEqual(parseProgressLine(line), {
    task: 'ocr',
    phase: 'run',
    percent: 30,
    current: 3,
    total: 10,
    file: '2.mp4',
  });
});

test('parseProgressLine: 普通日志行/空行/缺空格前缀 → null', () => {
  assert.equal(parseProgressLine('[info] ocr step started'), null);
  assert.equal(parseProgressLine(''), null);
  assert.equal(parseProgressLine('PROGRESS'), null); // 缺「 」和 JSON
  assert.equal(parseProgressLine('progress {"task":"x"}'), null); // 前缀大小写敏感
});

test('parseProgressLine: 坏 JSON → null', () => {
  assert.equal(parseProgressLine('PROGRESS {"task":'), null);
  assert.equal(parseProgressLine('PROGRESS {oops}'), null);
});

test('parseProgressLine: JSON 非对象(数字/字符串/数组/null)→ null', () => {
  assert.equal(parseProgressLine('PROGRESS 123'), null);
  assert.equal(parseProgressLine('PROGRESS "ok"'), null);
  assert.equal(parseProgressLine('PROGRESS [1,2,3]'), null);
  assert.equal(parseProgressLine('PROGRESS null'), null);
});

// ---------- stderrTail ----------

test('stderrTail: 空数组 → 空字符串', () => {
  assert.equal(stderrTail([]), '');
});

test('stderrTail: 3 行取末 2 行 → join("\\n")', () => {
  assert.equal(stderrTail(['a', 'b', 'c'], 2), 'b\nc');
});

test('stderrTail: 默认 n=200,超出只留末 200 行', () => {
  const lines = Array.from({ length: 205 }, (_, i) => `line-${i + 1}`);
  const tail = stderrTail(lines).split('\n');
  assert.equal(tail.length, 200);
  assert.equal(tail[0], 'line-6');
  assert.equal(tail[tail.length - 1], 'line-205');
});

// ---------- runPipelineProcess ----------

test('runPipelineProcess: PROGRESS 行走 onEvent,普通日志留在 stdout,退出码 0', async () => {
  const events = [];
  const result = await runPipelineProcess({
    command: process.execPath,
    args: [
      '-e',
      `console.log('PROGRESS {"task":"probe","phase":"run","percent":10}'); console.log('[info] 普通日志行'); console.log('PROGRESS {"task":"ocr","percent":50,"current":3,"total":10}');`,
    ],
    onEvent: (payload) => events.push(payload),
  });
  assert.deepEqual(events, [
    { task: 'probe', phase: 'run', percent: 10 },
    { task: 'ocr', percent: 50, current: 3, total: 10 },
  ]);
  assert.equal(result.code, 0);
  assert.equal(result.ok, true);
  // 普通日志行留在 stdout,PROGRESS 原始行也累积进去
  assert.ok(result.stdout.includes('[info] 普通日志行'));
  assert.ok(result.stdout.includes('PROGRESS {"task":"probe"'));
  assert.equal(result.error, undefined);
  assert.equal(result.canceled, undefined);
});

test('runPipelineProcess: 非零退出 + stderr → ok false,stderrTail 含错误行,onError 实时收到', async () => {
  const errLines = [];
  const result = await runPipelineProcess({
    command: process.execPath,
    args: ['-e', `console.error('boom: ocr crashed'); process.exit(3);`],
    onError: (line) => errLines.push(line),
  });
  assert.equal(result.code, 3);
  assert.equal(result.ok, false);
  assert.ok(result.stderrTail.includes('boom: ocr crashed'));
  assert.deepEqual(errLines, ['boom: ocr crashed']);
});

test('runPipelineProcess: spawn 不存在的命令 → resolve(不 reject),ok false 带 error', async () => {
  const result = await runPipelineProcess({
    command: 'Z:\\no\\such\\dir\\definitely-missing.exe',
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, null);
  assert.ok(typeof result.error === 'string' && result.error.length > 0);
});

test('runPipelineProcess: 300ms 后 abort → taskkill 杀进程树,canceled true', { timeout: 15000 }, async () => {
  const ac = new AbortController();
  const events = [];
  const startedAt = Date.now();
  const runPromise = runPipelineProcess({
    command: process.execPath,
    // 30s 后才会自己退出;若远早于此就返回且无事件,说明树真被杀了
    args: ['-e', `setTimeout(() => { console.log('PROGRESS {"task":"ocr","percent":99}'); }, 30000);`],
    signal: ac.signal,
    onEvent: (payload) => events.push(payload),
  });
  setTimeout(() => ac.abort(), 300);
  const result = await runPromise;
  assert.ok(Date.now() - startedAt < 14000);
  assert.equal(result.canceled, true);
  assert.equal(result.ok, false);
  assert.equal(result.code, null);
  assert.deepEqual(events, []);
});

test('runPipelineProcess: env 整体替换,缺 PYTHONIOENCODING 时自动补 utf-8', async () => {
  const envWithout = { ...process.env };
  delete envWithout.PYTHONIOENCODING;
  const result = await runPipelineProcess({
    command: process.execPath,
    args: ['-e', `console.log('PYIO=' + process.env.PYTHONIOENCODING);`],
    env: envWithout,
  });
  assert.equal(result.ok, true);
  assert.ok(result.stdout.includes('PYIO=utf-8'));
});

test('runPipelineProcess: env 已带 PYTHONIOENCODING 时不覆盖', async () => {
  const result = await runPipelineProcess({
    command: process.execPath,
    args: ['-e', `console.log('PYIO=' + process.env.PYTHONIOENCODING);`],
    env: { ...process.env, PYTHONIOENCODING: 'gbk' },
  });
  assert.ok(result.stdout.includes('PYIO=gbk'));
});

test('runPipelineProcess: 半行缓冲——无换行 chunk 与后续 chunk 拼成完整行仍解析', async () => {
  const events = [];
  const result = await runPipelineProcess({
    command: process.execPath,
    args: [
      '-e',
      `process.stdout.write('PROGRESS {"task":"a","percent":1}'); setTimeout(() => { process.stdout.write('\\nPROGRESS {"task":"b","percent":2}\\n'); }, 80);`,
    ],
    onEvent: (payload) => events.push(payload),
  });
  assert.deepEqual(events, [
    { task: 'a', percent: 1 },
    { task: 'b', percent: 2 },
  ]);
  assert.equal(result.ok, true);
});

test('runPipelineProcess: 最后一行没有换行符(EOF 残余半行)也解析', async () => {
  const events = [];
  const result = await runPipelineProcess({
    command: process.execPath,
    args: ['-e', `process.stdout.write('PROGRESS {"task":"eof","percent":100}');`],
    onEvent: (payload) => events.push(payload),
  });
  assert.deepEqual(events, [{ task: 'eof', percent: 100 }]);
  assert.equal(result.ok, true);
});

test('runPipelineProcess: onEvent 回调抛异常 → 不炸宿主进程,任务照常结算,首错记进 callbackError', { timeout: 15000 }, async () => {
  const result = await runPipelineProcess({
    command: process.execPath,
    args: ['-e', `process.stdout.write('PROGRESS {"task":"a","percent":1}\\nPROGRESS {"task":"b","percent":2}\\n');`],
    onEvent: () => {
      throw new Error('渲染层已销毁');
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.code, 0);
  assert.match(String(result.callbackError), /渲染层已销毁/);
});

test('runPipelineProcess: onError 回调抛异常 → 同样吞掉并记 callbackError', { timeout: 15000 }, async () => {
  const result = await runPipelineProcess({
    command: process.execPath,
    args: ['-e', `process.stderr.write('boom\\n'); process.exit(3);`],
    onError: () => {
      throw new Error('日志接收方坏了');
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 3);
  assert.match(String(result.callbackError), /日志接收方坏了/);
});

test('runPipelineProcess: env 未传时也补 PYTHONIOENCODING=utf-8(继承 process.env)', { timeout: 15000 }, async () => {
  const result = await runPipelineProcess({
    command: process.execPath,
    args: ['-e', `process.stdout.write('PYIO=' + (process.env.PYTHONIOENCODING || '') + '\\n');`],
  });
  assert.equal(result.ok, true);
  assert.match(result.stdout, /PYIO=utf-8/);
});
