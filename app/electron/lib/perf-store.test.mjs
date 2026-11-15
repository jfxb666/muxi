'use strict';
// perf-store.test.mjs — W4.3 投放回流 MVP 测试先行:
// 平台 CSV(巨量/磁力/视频号导出)解析 → 按素材名匹配 → 汇总消耗/CTR/转化;
// 坏行(缺素材名/数值非法)跳过不抛;同名多行合并;空文件/空表头如实空结果。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  parsePerfCsv,
  loadPerfRows,
  savePerfRows,
  matchByName,
  perfSummary,
} = require('./perf-store.cjs');

const writeCsv = (dir, name, content) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content, 'utf-8');
  return file;
};

test('parsePerfCsv:标准平台 CSV(素材名+消耗+CTR+转化)逐行解析', () => {
  const csv = [
    '素材名称,消耗,点击率,转化数',
    'E01_雨夜追凶_钩子A,1024.50,3.25%,18',
    'E02_天台对峙_反转B,880,4.10%,25',
  ].join('\n');
  const rows = parsePerfCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, 'E01_雨夜追凶_钩子A');
  assert.equal(rows[0].spend, 1024.5);
  assert.equal(rows[0].ctr, 3.25);
  assert.equal(rows[0].conversions, 18);
  assert.equal(rows[1].spend, 880);
  assert.equal(rows[1].ctr, 4.1);
});

test('parsePerfCsv:表头别名(巨量/磁力常见列名)归一识别', () => {
  const csv = [
    '广告素材名称,总消耗,点击率,转化量',
    '素材X,1200,2.8%,9',
  ].join('\n');
  const rows = parsePerfCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, '素材X');
  assert.equal(rows[0].spend, 1200);
  assert.equal(rows[0].ctr, 2.8);
  assert.equal(rows[0].conversions, 9);
});

test('parsePerfCsv:坏行跳过——缺素材名/消耗非数字不抛且不计入', () => {
  const csv = [
    '素材名称,消耗,点击率,转化数',
    ',100,1%,1',
    '正常素材,200,2%,2',
    '坏消耗素材,abc,3%,3',
    '零消耗素材,0,0%,0',
  ].join('\n');
  const rows = parsePerfCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, '正常素材');
  assert.equal(rows[1].name, '零消耗素材');
});

test('parsePerfCsv:同名素材多行合并(消耗/转化累加,CTR 按消耗加权)', () => {
  const csv = [
    '素材名称,消耗,点击率,转化数',
    '素材A,100,4%,4',
    '素材A,300,2%,6',
    '素材B,200,3%,5',
  ].join('\n');
  const rows = parsePerfCsv(csv);
  assert.equal(rows.length, 2);
  const a = rows.find((r) => r.name === '素材A');
  assert.equal(a.spend, 400);
  assert.equal(a.conversions, 10);
  // 加权 CTR = (100*4 + 300*2)/400 = 2.5
  assert.equal(a.ctr, 2.5);
});

test('parsePerfCsv:带千分位/货币符/空格的数值容错', () => {
  const csv = [
    '素材名称,消耗,点击率,转化数',
    '素材A,"1,234.56", 3.5% ,7',
  ].join('\n');
  const rows = parsePerfCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].spend, 1234.56);
  assert.equal(rows[0].ctr, 3.5);
  assert.equal(rows[0].conversions, 7);
});

test('parsePerfCsv:空输入/无表头/无数据行 → 空数组不抛', () => {
  assert.deepEqual(parsePerfCsv(''), []);
  assert.deepEqual(parsePerfCsv(null), []);
  assert.deepEqual(parsePerfCsv('   \n  '), []);
  assert.deepEqual(parsePerfCsv('素材名称,消耗\n'), []);
});

test('savePerfRows/loadPerfRows:落盘读回一致,目录自动创建', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-perf-'));
  try {
    const rows = [
      { name: 'E01_雨夜追凶', spend: 100.5, ctr: 3.2, conversions: 5 },
      { name: 'E02_天台对峙', spend: 220, ctr: 4.4, conversions: 11 },
    ];
    const file = path.join(dir, 'nested', 'perf.json');
    const saved = savePerfRows(file, rows, { platform: 'douyin', importedAt: '2026-11-15T00:00:00Z' });
    assert.equal(saved.ok, true);
    const loaded = loadPerfRows(file);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.rows.length, 2);
    assert.equal(loaded.rows[0].name, 'E01_雨夜追凶');
    assert.equal(loaded.rows[0].spend, 100.5);
    assert.equal(loaded.platform, 'douyin');
    // 损坏文件 → 如实空结果不抛
    fs.writeFileSync(file, '{oops', 'utf-8');
    const broken = loadPerfRows(file);
    assert.equal(broken.ok, false);
    assert.deepEqual(broken.rows, []);
    // 不存在 → 空结果
    const missing = loadPerfRows(path.join(dir, 'nope.json'));
    assert.equal(missing.ok, false);
    assert.deepEqual(missing.rows, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('matchByName:按素材名精确匹配组合/点;无数据返回空 Map', () => {
  const rows = [
    { name: 'E01_雨夜追凶', spend: 100, ctr: 3, conversions: 5 },
    { name: 'E02', spend: 50, ctr: 1, conversions: 1 },
  ];
  const map = matchByName(rows);
  assert.equal(map.get('E01_雨夜追凶').spend, 100);
  assert.equal(map.get('E02').conversions, 1);
  assert.equal(matchByName([]).size, 0);
  assert.equal(matchByName(null).size, 0);
});

test('perfSummary:总消耗/平均CTR(加权)/总转化/覆盖素材数', () => {
  const rows = [
    { name: 'A', spend: 100, ctr: 4, conversions: 4 },
    { name: 'B', spend: 300, ctr: 2, conversions: 6 },
  ];
  const s = perfSummary(rows);
  assert.equal(s.count, 2);
  assert.equal(s.spend, 400);
  assert.equal(s.ctr, 2.5);
  assert.equal(s.conversions, 10);
  assert.deepEqual(perfSummary([]), { count: 0, spend: 0, ctr: 0, conversions: 0 });
});

// ── W4.4 回流评分接入排序(主进程镜像口径) ──────────────────────────────
const { perfLiftedScore, perfWeightedTierScore, perfConfidence } = require('./perf-store.cjs');

test('perfLiftedScore(镜像):CTR 加成与钳位,和前端 hook-tiers 同口径', () => {
  assert.equal(perfLiftedScore(70, 3), 90); // 70+20×(3/1.5-1)
  assert.equal(perfLiftedScore(70, 0.75), 60);
  assert.equal(perfLiftedScore(70, 0), 70);
  assert.equal(perfLiftedScore(95, 6), 100);
  assert.equal(perfLiftedScore(5, 0.1), 0);
});

test('perfWeightedTierScore(镜像):消耗置信加权;无回流/无消耗 → 规则分', () => {
  assert.equal(perfConfidence(1000), 0.8);
  assert.equal(perfConfidence(0), 0);
  assert.equal(perfWeightedTierScore(60, null, 5000), 60);
  assert.equal(perfWeightedTierScore(60, { name: 'A', spend: 1000, ctr: 3, conversions: 1 }, 0), 60);
  const lifted = perfLiftedScore(60, 3); // 80
  assert.equal(perfWeightedTierScore(60, { name: 'A', spend: 1000, ctr: 3, conversions: 1 }, 1000), 0.8 * lifted + 0.2 * 60);
});
