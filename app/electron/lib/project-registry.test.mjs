import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { ProjectRegistry, projectIdOf, normalizeSourceDir } = require('./project-registry.cjs');

let root;
let counter = 0;

const makeDir = (name) => {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

describe('project-registry: 工程作用域隔离（PRD F1）', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-registry-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('同一目录生成同一 projectId，不同目录 ID 不同', () => {
    const a = makeDir('drama-a');
    const b = makeDir('drama-b');
    assert.equal(projectIdOf(a), projectIdOf(a));
    assert.notEqual(projectIdOf(a), projectIdOf(b));
    assert.equal(normalizeSourceDir(path.join(a, '..', 'drama-a')), normalizeSourceDir(a));
  });

  it('create 落独立工作目录；重复创建同目录复用同一工程', () => {
    const a = makeDir('drama-a');
    const b = makeDir('drama-b');
    const reg = new ProjectRegistry({ dir: root });
    const ea = reg.create(a, { title: '剧 A' });
    const eb = reg.create(b, { title: '剧 B' });

    assert.notEqual(ea.id, eb.id);
    assert.ok(fs.existsSync(reg.workDir(ea.id)));
    assert.ok(fs.existsSync(reg.workDir(eb.id)));
    assert.notEqual(reg.workDir(ea.id), reg.workDir(eb.id));

    const again = reg.create(a);
    assert.equal(again.id, ea.id);
  });

  it('open 切换当前工程；update 改标题/阶段；新实例从磁盘恢复', () => {
    const a = makeDir('drama-a');
    const b = makeDir('drama-b');
    let reg = new ProjectRegistry({ dir: root });
    const ea = reg.create(a);
    const eb = reg.create(b);

    reg.open(ea.id);
    assert.equal(reg.current().id, ea.id);

    reg.update(eb.id, { title: '剧 B 改名', stage: 2 });
    const reopened = new ProjectRegistry({ dir: root });
    assert.equal(reopened.currentId, ea.id);
    const bEntry = reopened.get(eb.id);
    assert.equal(bEntry.title, '剧 B 改名');
    assert.equal(bEntry.stage, 2);
  });

  it('list 按最近打开倒序，且每条带工程工作目录', () => {
    const a = makeDir('drama-a');
    const b = makeDir('drama-b');
    const reg = new ProjectRegistry({ dir: root });
    const ea = reg.create(a);
    reg.create(b);
    reg.open(ea.id); // 让 A 最近打开

    const list = reg.list();
    assert.equal(list.length, 2);
    assert.equal(list[0].id, ea.id);
    assert.ok(list[0].workDir.endsWith(ea.id));
  });

  it('打开不存在的工程返回 null，不抛异常', () => {
    const reg = new ProjectRegistry({ dir: root });
    assert.equal(reg.open('nope'), null);
    assert.equal(reg.current(), null);
  });
});
