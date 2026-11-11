import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectSnapshots } from './snapshots.cjs';

// ---------------------------------------------------------------------------
// 夹具:与 Python 侧 run_pipeline.py snapshot 步骤同构
// <workDir>/snapshot/<draftName>/** + <workDir>/snapshot/plan.tsv
// ---------------------------------------------------------------------------

let tmpRoot = '';

const makeWorkDir = () => {
  const workDir = path.join(tmpRoot, 'work');
  fs.mkdirSync(workDir, { recursive: true });
  return workDir;
};

/** 造一个快照目录;files 是 {相对文件名: 内容} */
const makeSnapshot = (workDir, draftName, files) => {
  const dir = path.join(workDir, 'snapshot', draftName);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content, 'utf-8');
  }
  return dir;
};

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-snapshots-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('collectSnapshots(workDir/snapshot 真实快照)', () => {
  test('workDir 缺失或空串 → ok:false + reason,不抛', () => {
    for (const workDir of ['', '   ', undefined, null, 123]) {
      const result = collectSnapshots(workDir);
      assert.equal(result.ok, false);
      assert.deepEqual(result.items, []);
      assert.match(result.reason, /workDir/);
    }
  });

  test('没有 snapshot 目录 → ok:false + reason 指路径,不抛', () => {
    const workDir = makeWorkDir();
    const result = collectSnapshots(workDir);
    assert.equal(result.ok, false);
    assert.equal(result.workDir, workDir);
    assert.deepEqual(result.items, []);
    assert.match(result.reason, /尚未产出快照/);
    assert.match(result.reason, /snapshot/);
  });

  test('snapshot 是普通文件(不是目录) → ok:false + reason,不抛', () => {
    const workDir = makeWorkDir();
    fs.writeFileSync(path.join(workDir, 'snapshot'), 'not a directory', 'utf-8');
    const result = collectSnapshots(workDir);
    assert.equal(result.ok, false);
    assert.deepEqual(result.items, []);
    assert.match(result.reason, /不是目录/);
  });

  test('snapshot 目录在但没有草稿快照 → ok:false + reason', () => {
    const workDir = makeWorkDir();
    fs.mkdirSync(path.join(workDir, 'snapshot'), { recursive: true });
    fs.writeFileSync(path.join(workDir, 'snapshot', 'plan.tsv'), 'no\tstart\tend\n', 'utf-8');
    const result = collectSnapshots(workDir);
    assert.equal(result.ok, false);
    assert.deepEqual(result.items, []);
    assert.match(result.reason, /没有草稿快照/);
  });

  test('一个真实快照 → 名字/mtime/大小/plan.tsv 全对上', () => {
    const workDir = makeWorkDir();
    const dir = makeSnapshot(workDir, '短剧切片_2026_v1', {
      'draft_content.json': '{"tracks":[]}',
      'draft_meta_info.json': '{"id":"x"}',
    });
    const planPath = path.join(workDir, 'snapshot', 'plan.tsv');
    fs.writeFileSync(planPath, 'no\tstart\tend\ttail\ttitle\topen\tendq\n', 'utf-8');

    const result = collectSnapshots(workDir);
    assert.equal(result.ok, true);
    assert.equal(result.workDir, workDir);
    assert.deepEqual(result.missing, []);

    const item = result.items[0];
    assert.equal(item.id, '短剧切片_2026_v1');
    assert.equal(item.label, '短剧切片_2026_v1');
    assert.equal(item.dirPath, dir);
    assert.equal(item.hasPlan, true);
    assert.equal(Number.isNaN(Date.parse(item.createdAt)), false);
    assert.ok(item.mtimeMs > 0);
    assert.equal(item.sizeBytes, fs.statSync(path.join(dir, 'draft_content.json')).size
      + fs.statSync(path.join(dir, 'draft_meta_info.json')).size);
    assert.deepEqual(
      item.files.map((file) => file.name),
      ['draft_content.json', 'draft_meta_info.json'],
    );
    assert.deepEqual(
      item.files.map((file) => file.path),
      [path.join(dir, 'draft_content.json'), path.join(dir, 'draft_meta_info.json')],
    );

    assert.equal(result.plan.name, 'plan.tsv');
    assert.equal(result.plan.path, planPath);
    assert.ok(result.plan.size > 0);
  });

  test('缺 plan.tsv → 快照仍成立,hasPlan=false 且 missing 记 plan.tsv', () => {
    const workDir = makeWorkDir();
    makeSnapshot(workDir, 'v1', { 'draft_content.json': '{}' });
    const result = collectSnapshots(workDir);
    assert.equal(result.ok, true);
    assert.equal(result.plan, null);
    assert.equal(result.items[0].hasPlan, false);
    assert.deepEqual(result.missing, ['plan.tsv']);
  });

  test('坏条目/子目录/散文件都不抛:只列顶层普通文件,散文件不成项', () => {
    const workDir = makeWorkDir();
    const dir = makeSnapshot(workDir, 'v1', { 'draft_content.json': '{}' });
    fs.mkdirSync(path.join(dir, 'materials'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'materials', 'a.mp4'), 'fake', 'utf-8');
    // snapshot 根下混入一个散文件:既不是快照项,也不影响扫描
    fs.writeFileSync(path.join(workDir, 'snapshot', 'README.txt'), 'noise', 'utf-8');
    // 空目录:顶多是 0 文件的快照项,不抛
    fs.mkdirSync(path.join(workDir, 'snapshot', 'empty_draft'), { recursive: true });

    const result = collectSnapshots(workDir);
    assert.equal(result.ok, true);
    const labels = result.items.map((item) => item.label).sort();
    assert.deepEqual(labels, ['empty_draft', 'v1']);
    const v1 = result.items.find((item) => item.label === 'v1');
    assert.deepEqual(v1.files.map((file) => file.name), ['draft_content.json']);
    const empty = result.items.find((item) => item.label === 'empty_draft');
    assert.deepEqual(empty.files, []);
    assert.equal(empty.sizeBytes, 0);
  });

  test('多个快照按 mtime 倒序(新在前)', () => {
    const workDir = makeWorkDir();
    const older = makeSnapshot(workDir, 'v1', { 'draft_content.json': '{}' });
    const newer = makeSnapshot(workDir, 'v2', { 'draft_content.json': '{}' });
    fs.utimesSync(older, new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'));
    fs.utimesSync(newer, new Date('2026-02-01T00:00:00Z'), new Date('2026-02-01T00:00:00Z'));

    const result = collectSnapshots(workDir);
    assert.equal(result.ok, true);
    assert.deepEqual(result.items.map((item) => item.label), ['v2', 'v1']);
  });
});
