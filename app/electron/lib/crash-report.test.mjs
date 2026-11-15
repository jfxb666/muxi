'use strict';
// crash-report.test.mjs — W6.3 产线崩溃自愈:crash-report 纯逻辑测试(测试先行)。
// 产线失败(非取消、非 env 闸门)→ 记一条崩溃档案(落 userData/diagnostics/crashes/),
// 供诊断包与恢复页「最近产线错误」展示;写档失败绝不影响产线结果本身。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { recordPipelineCrash, readRecentCrashes, crashFingerprint } = require('./crash-report.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-crash-'));

test('recordPipelineCrash:产线失败写 JSON 档案,含 kind/stage/error/workDir/时间戳', () => {
  const dir = tmp();
  try {
    const entry = recordPipelineCrash({
      dir,
      error: '产线未写出 result.json',
      stage: 'draft',
      workDir: 'E:/work/job-1',
      draftName: '测试草稿',
      stderrTail: 'Traceback ...',
    });
    assert.equal(entry.kind, 'pipeline');
    assert.equal(entry.stage, 'draft');
    assert.equal(entry.error, '产线未写出 result.json');
    assert.equal(entry.workDir, 'E:/work/job-1');
    assert.match(entry.id, /^crash-/);
    assert.ok(entry.occurredAt.length > 0);
    const file = path.join(dir, 'crashes', `${entry.id}.json`);
    assert.ok(fs.existsSync(file), '崩溃档案应落盘');
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf-8'));
    assert.equal(onDisk.error, entry.error);
    assert.equal(onDisk.draftName, '测试草稿');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('recordPipelineCrash:同指纹(stage+error)重复崩溃归并计数,不无限堆文件', () => {
  const dir = tmp();
  try {
    const first = recordPipelineCrash({ dir, error: '产线未写出 result.json', stage: 'draft' });
    const again = recordPipelineCrash({ dir, error: '产线未写出 result.json', stage: 'draft' });
    assert.equal(first.id, again.id, '同指纹复用同一档案');
    assert.equal(again.count, 2);
    const other = recordPipelineCrash({ dir, error: '写 spec.json 失败', stage: 'prepare' });
    assert.notEqual(other.id, first.id);
    const files = fs.readdirSync(path.join(dir, 'crashes'));
    assert.equal(files.length, 2);
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'crashes', `${first.id}.json`), 'utf-8'));
    assert.equal(onDisk.count, 2, '计数应回写进档案');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('readRecentCrashes:按时间倒序返回,上限 20 条;空目录返回 []', () => {
  const dir = tmp();
  try {
    assert.deepEqual(readRecentCrashes(dir), []);
    for (let i = 0; i < 25; i += 1) {
      recordPipelineCrash({ dir, error: `错误 ${i}`, stage: 'draft' });
    }
    const list = readRecentCrashes(dir);
    assert.equal(list.length, 20, '封顶 20 条');
    assert.ok(list[0].occurredAt >= list[list.length - 1].occurredAt, '最新在前');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('recordPipelineCrash:dir 不可写/缺参 → 返回 null 不抛(旁路不阻断产线)', () => {
  assert.equal(recordPipelineCrash({ dir: '', error: 'x', stage: 'draft' }), null);
  const dir = tmp();
  try {
    // error 为空也如实记录(message 兜底 '未知错误')
    const entry = recordPipelineCrash({ dir, error: '', stage: '' });
    assert.equal(entry.error, '未知错误');
    assert.equal(entry.stage, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('crashFingerprint:同 stage+error 同指纹;workDir 不参与指纹(每次运行目录都不同)', () => {
  const a = crashFingerprint('draft', '产线未写出 result.json');
  const b = crashFingerprint('draft', '产线未写出 result.json');
  const c = crashFingerprint('prepare', '产线未写出 result.json');
  assert.equal(a, b);
  assert.notEqual(a, c);
});
