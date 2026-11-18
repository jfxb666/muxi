import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyNamingToken,
  composeSelectionToSpec,
  namingPreviews,
  stageFromProgress,
} from './oneclick-compose';

// ---- applyNamingToken ----

test('applyNamingToken: 序号与素材名称 token 按位替换', () => {
  const names = applyNamingToken('{序号}-{素材名称}', ['星尘传奇', '星尘传奇'], null);
  assert.deepEqual(names, ['01-星尘传奇', '02-星尘传奇']);
});

test('applyNamingToken: 日期与时分秒 token 产出本地时间戳格式', () => {
  const names = applyNamingToken('{日期}_{时分秒}', ['x'], null);
  assert.match(names[0], /^\d{8}_\d{6}$/);
});

test('applyNamingToken: 漫剧名 token 等价素材名称', () => {
  const names = applyNamingToken('{漫剧名}·精剪', ['星尘传奇'], null);
  assert.deepEqual(names, ['星尘传奇·精剪']);
});

test('applyNamingToken: 未知 token 原样保留', () => {
  const names = applyNamingToken('A{未知}B', ['x'], null);
  assert.deepEqual(names, ['A{未知}B']);
});

test('applyNamingToken: 每条素材产出一个名字,空清单不产出', () => {
  assert.deepEqual(applyNamingToken('{素材名称}尾', [], null), []);
  assert.deepEqual(applyNamingToken('{素材名称}尾', ['星尘传奇'], null), ['星尘传奇尾']);
});

test('applyNamingToken: seen=null 不去重,同名照常产出', () => {
  const names = applyNamingToken('成片', ['a', 'a'], null);
  assert.deepEqual(names, ['成片', '成片']);
});

test('applyNamingToken: seen 命中时追加 -0N 去重后缀', () => {
  const names = applyNamingToken('成片', ['a', 'a'], new Set(['成片']));
  assert.deepEqual(names, ['成片-01', '成片-02']);
});

test('applyNamingToken: 批内同名也依次去重', () => {
  const names = applyNamingToken('N', ['a', 'a'], new Set());
  assert.deepEqual(names, ['N', 'N-01']);
});

test('applyNamingToken: 不同名互不影响', () => {
  const names = applyNamingToken('{素材名称}', ['x', 'y'], new Set(['x']));
  assert.deepEqual(names, ['x-01', 'y']);
});

// ---- stageFromProgress ----

test('stageFromProgress: 产线 task 按阶段归一到五阶段', () => {
  const cases: Array<[string, string | null]> = [
    ['probe', 'probe'],
    ['ocr', 'ocr'],
    ['merge', 'ocr'],
    ['ai', 'ai'],
    ['plan', 'plan'],
    ['validate', 'plan'],
    ['draft', 'draft'],
    ['verify', 'draft'],
    ['snapshot', 'draft'],
  ];
  for (const [pipelineTask, stage] of cases) {
    assert.equal(
      stageFromProgress({ task: 'pipeline', pipelineTask }),
      stage,
      pipelineTask,
    );
  }
});

test('stageFromProgress: 未知阶段与产线外事件返回 null', () => {
  assert.equal(stageFromProgress({ task: 'pipeline', pipelineTask: 'xyz' }), null);
  assert.equal(stageFromProgress({ task: 'pipeline' }), null);
  assert.equal(stageFromProgress({ task: 'analyze', pipelineTask: 'ocr' }), null);
});

// ---- composeSelectionToSpec ----

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('composeSelectionToSpec: 勾选集落到 timelineCount/customQuantity,命名 token 落到 draftName', () => {
  const spec = composeSelectionToSpec({
    materialDir: 'D:/material',
    projectName: '星尘传奇',
    exportName: '{漫剧名} 第{序号}集',
    nameDedupe: true,
    usedDraftNames: [],
    selection: [3, 1, 2],
  });
  assert.match(spec.jobId, UUID_RE);
  assert.equal(spec.draftName, '星尘传奇 第01集');
  assert.equal(spec.materialDir, 'D:/material');
  assert.equal(spec.timelineCount, 3);
  assert.equal(spec.customQuantity, 3);
});

test('composeSelectionToSpec: 作品名称缺省回落工程名并对已用名去重', () => {
  const spec = composeSelectionToSpec({
    materialDir: 'D:/material',
    projectName: '星尘传奇',
    exportName: '   ',
    nameDedupe: true,
    usedDraftNames: ['星尘传奇'],
    selection: [1],
  });
  assert.equal(spec.draftName, '星尘传奇-01');
});

test('composeSelectionToSpec: 关闭去重时不避让已用名', () => {
  const spec = composeSelectionToSpec({
    materialDir: 'D:/material',
    projectName: '星尘传奇',
    exportName: '',
    nameDedupe: false,
    usedDraftNames: ['星尘传奇'],
    selection: [1],
  });
  assert.equal(spec.draftName, '星尘传奇');
});

test('composeSelectionToSpec: 基础名超长截断到 40 字符', () => {
  const spec = composeSelectionToSpec({
    materialDir: 'D:/material',
    projectName: 'x'.repeat(50),
    exportName: '',
    nameDedupe: true,
    usedDraftNames: [],
    selection: [1],
  });
  assert.equal(spec.draftName, 'x'.repeat(40));
});

test('composeSelectionToSpec: draftName 与命名预览第一条同源', () => {
  const input = {
    materialDir: 'D:/material',
    projectName: '星尘传奇',
    exportName: '{漫剧名} 第{序号}集',
    nameDedupe: true,
    usedDraftNames: ['星尘传奇 第01集'],
    selection: [1],
  };
  const spec = composeSelectionToSpec(input);
  assert.equal(spec.draftName, namingPreviews(input)[0]);
  assert.equal(spec.draftName, '星尘传奇 第01集-01');
});

test('composeSelectionToSpec: 工程名与作品名全空时回落未命名作品', () => {
  const spec = composeSelectionToSpec({
    materialDir: 'D:/material',
    projectName: '',
    exportName: '',
    nameDedupe: true,
    usedDraftNames: [],
    selection: [1, 2],
  });
  assert.equal(spec.draftName, '未命名作品');
});

const comboRows = [
  { no: 1, startMs: 10000, endMs: 200000, startEpisode: 1, endEpisode: 2 },
  { no: 2, startMs: 150000, endMs: 260000, startEpisode: 2, endEpisode: 3 },
  { no: 3, startMs: 240000, endMs: 350000, startEpisode: 3, endEpisode: 4 },
];

test('composeSelectionToSpec: order 缺省时 combos 保持预估序(旧行为)', () => {
  const spec = composeSelectionToSpec({
    materialDir: 'D:/material',
    projectName: '星尘传奇',
    exportName: '',
    nameDedupe: false,
    usedDraftNames: [],
    selection: [1, 2, 3],
    combos: comboRows,
  });
  assert.deepEqual((spec.combos ?? []).map((row) => row.no), [1, 2, 3]);
});

test('composeSelectionToSpec: order 给定时 combos 按拖拽序重排,行序即产出顺序', () => {
  const spec = composeSelectionToSpec({
    materialDir: 'D:/material',
    projectName: '星尘传奇',
    exportName: '',
    nameDedupe: false,
    usedDraftNames: [],
    selection: [1, 2, 3],
    combos: comboRows,
    order: [3, 1, 2],
  });
  assert.deepEqual((spec.combos ?? []).map((row) => row.no), [3, 1, 2]);
});

test('composeSelectionToSpec: order 缺序号按组合序补尾,不静默丢条', () => {
  const spec = composeSelectionToSpec({
    materialDir: 'D:/material',
    projectName: '星尘传奇',
    exportName: '',
    nameDedupe: false,
    usedDraftNames: [],
    selection: [1, 2, 3],
    combos: comboRows,
    order: [2],
  });
  assert.deepEqual((spec.combos ?? []).map((row) => row.no), [2, 1, 3]);
});

test('composeSelectionToSpec: order 与 selection 交集决定输出,未知序号忽略', () => {
  const spec = composeSelectionToSpec({
    materialDir: 'D:/material',
    projectName: '星尘传奇',
    exportName: '',
    nameDedupe: false,
    usedDraftNames: [],
    selection: [1, 3],
    combos: comboRows,
    order: [3, 9, 1],
  });
  assert.deepEqual((spec.combos ?? []).map((row) => row.no), [3, 1]);
});
