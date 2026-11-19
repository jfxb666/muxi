import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  STAGE_WEIGHTS,
  composePercent,
  createJobStore,
  createJobSnapshot,
  jobFileName,
  projectJob,
  reviveJob,
  sanitizeJobId,
  stageStarts,
} from './job.cjs';

let tmpRoot;
let dir;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-job-'));
  dir = path.join(tmpRoot, 'jobs');
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

// -- §9.2 权重合成 -----------------------------------------------------------

describe('composePercent(§9.2 权重合成)', () => {
  test('分析链:probe10/ocr80/merge10,没到过的阶段按 0 算', () => {
    assert.equal(composePercent('analysis', {}), 0);
    assert.equal(composePercent('analysis', { probe: 100 }), 10);
    assert.equal(composePercent('analysis', { probe: 100, ocr: 50 }), 50);
    assert.equal(composePercent('analysis', { probe: 100, ocr: 100 }), 90);
    assert.equal(composePercent('analysis', { probe: 100, ocr: 100, merge: 100 }), 100);
  });

  test('出片链:plan21/validate28/draft26/verify2/template4/snapshot2/render17,和为 100', () => {
    const weights = STAGE_WEIGHTS.pipeline;
    assert.equal(Object.values(weights).reduce((a, b) => a + b, 0), 100);
    assert.equal(composePercent('pipeline', { plan: 100 }), 21);
    assert.equal(composePercent('pipeline', { plan: 100, validate: 100 }), 49);
    assert.equal(composePercent('pipeline', { plan: 100, validate: 100, draft: 100 }), 75);
    assert.equal(composePercent('pipeline', {
      plan: 100, validate: 100, draft: 100, verify: 100, template: 100, snapshot: 100, render: 100,
    }), 100);
  });

  test('超界/非数字/未知阶段都不让进度失真', () => {
    assert.equal(composePercent('pipeline', { plan: 250 }), 21, '250% 夹到 100');
    assert.equal(composePercent('pipeline', { plan: -5 }), 0, '负数夹到 0');
    assert.equal(composePercent('pipeline', { plan: 'abc' }), 0);
    assert.equal(composePercent('pipeline', { unknown: 100 }), 0, '权重表外的阶段不计');
    assert.equal(composePercent('nope', { plan: 100 }), 0);
  });

  test('stageStarts:给出每个阶段的起点百分比(分析 probe 起点 0 / ocr 10 / merge 90)', () => {
    assert.deepEqual(stageStarts('analysis'), { probe: 0, ocr: 10, merge: 90 });
    assert.equal(stageStarts('pipeline').render, 83);
  });
});

// -- 快照与文件 --------------------------------------------------------------

describe('createJobSnapshot / 文件命名', () => {
  test('默认 queued、无进度、有可读标题;kind 不认识时归 analysis', () => {
    const job = createJobSnapshot({ id: 'j1', kind: 'analysis' });
    assert.equal(job.status, 'queued');
    assert.equal(job.percent, 0);
    assert.equal(job.label, '识别素材');
    assert.equal(createJobSnapshot({ kind: 'weird' }).kind, 'analysis');
    assert.equal(createJobSnapshot({ kind: 'pipeline' }).label, '出片');
  });

  test('sanitizeJobId 去危险字符,jobFileName 拼安全文件名', () => {
    assert.equal(sanitizeJobId('../../etc/passwd'), 'etc-passwd');
    assert.equal(sanitizeJobId('m1-123_ab'), 'm1-123_ab');
    assert.equal(sanitizeJobId('', 'job'), 'job');
    assert.equal(jobFileName('m1-1'), 'job-m1-1.json');
  });

  test('projectJob 产出界面要的样子,含阶段轨道与最近日志', () => {
    const job = createJobSnapshot({ id: 'j', kind: 'pipeline', stages: ['plan', 'validate'], stage: 'validate', stagePercents: { plan: 100, validate: 50 } });
    const view = projectJob(job);
    assert.equal(view.stage, 'validate');
    // PRD P0:stages 是对象数组 {name,status,started_at,ended_at,weight}
    assert.deepEqual(view.stages.map((item) => item.name), ['plan', 'validate']);
    assert.deepEqual(view.stages.map((item) => item.weight), [21, 28]);
    assert.deepEqual(view.stages.map((item) => item.status), ['pending', 'pending'], '还没切过去之前都是 pending');
    assert.equal(view.percent, 35, '21 + 28*0.5 = 35');
    assert.equal(projectJob(null), null);
  });
});

// -- 仓库:落盘 / 读回 / 崩溃恢复 ----------------------------------------------

describe('createJobStore(Job 落盘)', () => {
  test('create 落一份 queued 文件 + index.json,可读回', () => {
    const store = createJobStore({ dir });
    const job = store.create({ id: 'm1-a', kind: 'pipeline', projectId: 'p1', label: '出片·星尘' });
    const file = path.join(dir, 'job-m1-a.json');
    assert.ok(fs.existsSync(file), 'Job 文件已落盘');
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf-8'));
    assert.equal(onDisk.status, 'queued');
    assert.equal(onDisk.label, '出片·星尘');
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf-8'));
    assert.equal(index.jobs[0].id, 'm1-a');
    assert.equal(store.get('m1-a').status, 'queued');
    assert.equal(store.list()[0].projectId, 'p1');
    assert.equal(job.id, 'm1-a');
  });

  test('update:阶段推进 → stages 累积、stagePercents 落地、percent 按权重合成、日志留最近两条', () => {
    const store = createJobStore({ dir });
    let job = store.create({ id: 'm1-b', kind: 'analysis' });
    job = store.update(job, { status: 'running', stage: 'probe', stagePercent: 100, log: '开始探测' });
    assert.equal(job.percent, 10);
    job = store.update(job, {
      stage: 'ocr', percent: 40, current: 3, total: 12, file: '03.mp4', log: { text: '第 3/12 集', stage: 'ocr' },
    });
    assert.equal(job.percent, 42);
    assert.deepEqual(job.stages.map((item) => item.name), ['probe', 'ocr']);
    assert.deepEqual(job.stages.map((item) => item.status), ['done', 'running'], '上一段收尾改 done,当前段 running');
    assert.equal(Boolean(job.stages[0].ended_at), true, '切走的阶段要落 ended_at');
    assert.equal(job.stages[1].started_at, job.stages[0].ended_at, '上一段结束 = 下一段开始');
    assert.deepEqual(job.stages.map((item) => item.weight), [10, 80]);
    assert.equal(job.current, 3);
    assert.equal(job.total, 12);
    assert.deepEqual(job.logs.map((l) => l.text), ['开始探测', '第 3/12 集'], '日志只留最近两条');
    assert.equal(job.logs[1].stage, 'ocr', '日志带所属阶段');
    assert.equal(job.startedAt > 0, true, 'status=running 时记 startedAt');
    job = store.update(job, { log: '第三' });
    job = store.update(job, { log: '第四' });
    assert.deepEqual(job.logs.map((l) => l.text), ['第三', '第四'], '只留最近两条');
    // 重新读回和内存一致
    assert.equal(store.get('m1-b').percent, 42);
  });

  test('settle done → 100%;settle failed 保留失败信息与单元状态', () => {
    const store = createJobStore({ dir });
    let ok = store.create({ id: 'ok', kind: 'pipeline', stages: ['render'], stage: 'render', stagePercents: { render: 60 } });
    ok = store.settle(ok, { status: 'done', message: '3 条草稿好了' });
    assert.equal(ok.status, 'done');
    assert.equal(ok.percent, 100);
    assert.ok(ok.finishedAt > 0);
    assert.equal(ok.message, '3 条草稿好了');

    let bad = store.create({ id: 'bad', kind: 'pipeline' });
    bad = store.update(bad, { status: 'running', stage: 'draft', current: 2, total: 5 });
    bad = store.settle(bad, { status: 'failed', error: '建稿失败：第 2/5 条' });
    assert.equal(bad.status, 'failed');
    assert.equal(bad.error, '建稿失败：第 2/5 条');
    assert.equal(bad.current, 2, '失败停在单元级,序号不丢');
    assert.equal(bad.percent < 100, true, '失败不把进度推到 100');
  });

  test('recover:上次退出还在跑的 Job → interrupted + 「上次退出时中断」,并回写文件', () => {
    const store = createJobStore({ dir });
    const job = store.create({ id: 'crash', kind: 'pipeline' });
    store.update(job, { status: 'running', stage: 'ocr', percent: 30 });
    // 模拟上次进程直接死掉:文件仍是 running
    const touched = store.recover();
    assert.equal(touched.length, 1);
    assert.equal(touched[0].status, 'interrupted');
    const revived = store.get('crash');
    assert.equal(revived.status, 'interrupted');
    assert.equal(revived.message, '上次退出时中断');
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'job-crash.json'), 'utf-8'));
    assert.equal(onDisk.status, 'interrupted', '恢复结果写回磁盘');
    // 已经结束的 Job 不受影响
    let done = store.create({ id: 'finished', kind: 'analysis' });
    done = store.settle(done, { status: 'done' });
    assert.equal(store.get('finished').status, 'done');
    assert.equal(store.recover().length, 0, '再恢复一次没有可改写的东西');
  });

  test('PRD P0「磁盘不可写 → 启动即报错」:目录不可写时 enabled=false,不装作在记', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-job-ro-'));
    // 用「父级是普通文件」造一个必然建不出来的目录:跨平台稳定,不依赖权限位
    const blocker = path.join(base, 'blocker');
    fs.writeFileSync(blocker, 'x', 'utf-8');
    const warnings = [];
    const store = createJobStore({
      dir: path.join(blocker, 'jobs'),
      logger: { warn: (message) => warnings.push(message) },
    });
    assert.equal(store.enabled, false);
    assert.equal(store.list().length, 0, '不可写时列表为空,界面只显示「未登记」');
    assert.equal(store.create({ kind: 'pipeline' }).id.length > 0, true, 'create 仍返回快照(内存),但不出盘');
    assert.equal(fs.existsSync(path.join(blocker, 'jobs')), false);
    assert.equal(warnings.some((line) => String(line).includes('不可写')), true, '要留一条告警,方便事后查为什么没有任务记录');
    fs.rmSync(base, { recursive: true, force: true });
  });

  test('坏文件/未知 kind 不抛错;get 未知 id → null', () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'job-broken.json'), '{ not json', 'utf-8');
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ jobs: [{ id: 'broken', kind: 'analysis' }] }), 'utf-8');
    const store = createJobStore({ dir });
    assert.doesNotThrow(() => store.list());
    assert.equal(store.get('nope'), null);
    assert.equal(reviveJob({ kind: 'weird' }), null);
    assert.equal(reviveJob(null), null);
  });

  test('没给目录 → 纯内存:不写盘,create 仍返回可用快照', () => {
    const store = createJobStore();
    assert.equal(store.enabled, false);
    const job = store.create({ id: 'mem', kind: 'analysis' });
    assert.equal(job.id, 'mem');
    assert.deepEqual(store.list(), []);
  });

  test('index 只保留 maxJobs 条摘要', () => {
    const store = createJobStore({ dir, maxJobs: 2 });
    store.create({ id: 'a', kind: 'analysis' });
    store.create({ id: 'b', kind: 'analysis' });
    store.create({ id: 'c', kind: 'analysis' });
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf-8'));
    assert.deepEqual(index.jobs.map((j) => j.id), ['c', 'b']);
  });
});
test('index.json 摘要 + 完整 Job 文件都落在 dir,任务面板按索引即可拿到第一条', () => {
  const store = createJobStore({ dir });
  const job = store.create({ id: 'job-index', kind: 'pipeline', label: '出片·索引' });
  store.update(job, { stage: 'validate', stagePercent: 50, message: '第一轮校验' });
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf-8'));
  assert.equal(index.version, 1);
  assert.equal(index.jobs.length, 1);
  const summary = index.jobs[0];
  assert.equal(summary.id, 'job-index');
  assert.equal(summary.stage, 'validate');
  assert.equal(summary.percent, composePercent('pipeline', { validate: 50 }));
  assert.ok(fs.existsSync(path.join(dir, 'job-job-index.json')), '完整 Job 文件要能直接被日志页打开');
});
