import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openJobLog, readJobLogTail, jobLogPath, logFileName } from './job-log.cjs';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-joblog-'));

describe('Job 日志落盘(PRD P0 log_path)', () => {
  test('首行是 JSON 头,随后原样追加 stdout/stderr 与主进程标注', async () => {
    const dir = tmpDir();
    const log = openJobLog({
      dir,
      jobId: 'm1-123',
      header: { kind: 'pipeline', label: '出片', command: 'python.exe', args: ['run_pipeline.py'] },
    });
    assert.equal(log.enabled, true);
    assert.equal(log.path, path.join(path.resolve(dir), 'm1-123.log'));
    log.writeStdout('第 1 集 done\n');
    log.writeStderr('警告: 低置信度\n');
    log.mark('render 已开始');
    log.close({ note: '结束 exit=0' });
    // 等待 stream 落盘
    await new Promise((resolve) => setTimeout(resolve, 50));

    const text = fs.readFileSync(log.path, 'utf-8');
    const lines = text.trim().split('\n');
    assert.match(lines[0], /^\[muxi\] .+ 开始 \{"jobId":"m1-123"/);
    assert.ok(lines[0].includes('"kind":"pipeline"'));
    assert.ok(text.includes('第 1 集 done'));
    assert.ok(text.includes('警告: 低置信度'));
    assert.ok(text.includes('render 已开始'));
    assert.ok(text.includes('结束 exit=0'));
    // Key 绝不进日志
    assert.ok(!/sk-|api[_-]?key/i.test(text));
  });

  test('多字节字符被 chunk 劈开也不出乱码(StringDecoder)', async () => {
    const dir = tmpDir();
    const log = openJobLog({ dir, jobId: 'j-chunk' });
    const buf = Buffer.from('字幕识别失败：第 7 集\n', 'utf8');
    // 故意在「失」字中间切开
    const cut = buf.indexOf(Buffer.from('失', 'utf8')) + 1;
    log.writeStdout(buf.subarray(0, cut));
    log.writeStdout(buf.subarray(cut));
    log.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const text = fs.readFileSync(log.path, 'utf-8');
    assert.ok(text.includes('字幕识别失败：第 7 集'));
  });

  test('没给目录 = 不落盘,写操作全变空操作', () => {
    const log = openJobLog({ dir: '', jobId: 'x', header: { a: 1 } });
    assert.equal(log.enabled, false);
    assert.equal(log.path, '');
    log.writeStdout('whatever');
    log.close();
    assert.equal(log.bytes(), 0);
  });

  test('jobId 先过安全字符白名单,不会穿越目录', () => {
    assert.equal(logFileName('../../etc/passwd'), 'etc-passwd.log');
    assert.equal(jobLogPath('C:/x', 'a/b'), path.join(path.resolve('C:/x'), 'a-b.log'));
    assert.equal(jobLogPath('', 'a'), '');
  });

  test('超过上限先滚动成 .1,再追加', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'big.log');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, 'x'.repeat(9 * 1024 * 1024), 'utf-8');
    const log = openJobLog({ dir, jobId: 'big' });
    log.mark('新一轮');
    log.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(fs.existsSync(`${file}.1`));
    const fresh = fs.readFileSync(file, 'utf-8');
    assert.ok(fresh.includes('新一轮'));
    assert.ok(fresh.length < 1024);
  });

  test('readJobLogTail 只读尾部并报截断', () => {
    const dir = tmpDir();
    const file = path.join(dir, 't.log');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n'), 'utf-8');
    const tail = readJobLogTail(file, 3);
    assert.equal(tail.ok, true);
    assert.equal(tail.text.split('\n').length, 3);
    assert.ok(tail.text.endsWith('line 499'));
    const missing = readJobLogTail(path.join(dir, 'nope.log'), 3);
    assert.equal(missing.ok, false);
  });
});