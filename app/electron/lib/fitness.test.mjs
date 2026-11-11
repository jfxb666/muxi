/**
 * 适应度守卫：品牌口径与契约 SSOT 的一致性体检。
 *   ① 产品名/产物名口径 —— electron-builder.yml 的 appId/productName/artifactName
 *      必须与品牌决策(幕析 / com.muxi.desktop / muxi-Setup)一致;
 *      app.setName('Muxi') 与 %APPDATA%/Muxi 是数据目录口径,不在本文件范围(main.cjs 铁律)。
 *   ② schema↔契约逐字段一致 —— contract.cjs 校验的数值字段集合必须与
 *      project-config.cjs PARAM_SCHEMA(有 target 的 number 项)互为同集合,时长双端范围同源。
 *   ③ 每个默认值都落在自己的 schema 范围内 —— 默认值漂移到界外时立刻报警。
 * 运行：cd app && pnpm --config.verify-deps-before-run=false test:lib
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
/** app/ 根：本文件在 app/electron/lib/ 下 */
const APP_ROOT = path.resolve(HERE, '..', '..');

const { NUMERIC_DEFAULTS, validateSpec } = require('./contract.cjs');
const { PARAM_SCHEMA, buildSpecOverrides } = require('./project-config.cjs');

/** contract 校验的全部数值 spec 字段(与 contract.cjs NUMERIC_FIELDS 对齐,这里独立声明用于互含断言) */
const CONTRACT_NUMERIC_FIELDS = [
  'timelineCount', 'minTotal', 'maxTotal', 'maxOverlapPct', 'endPad', 'startLead', 'endingSegmentCount',
];

/** 有 target 的 number 项 = 会写入 spec.json 的数值参数,即契约必须覆盖的集合 */
const SCHEMA_NUMERIC_TARGETS = PARAM_SCHEMA
  .filter((p) => p.target && p.type === 'number')
  .map((p) => p.target);

// ---------- ① 产品名 / 产物名口径 ----------

const builderYml = fs.readFileSync(path.join(APP_ROOT, 'electron-builder.yml'), 'utf8');

test('fitness: electron-builder.yml 品牌 —— appId com.muxi.desktop / productName 幕析 / artifactName muxi-Setup', () => {
  assert.match(builderYml, /^appId:\s*com\.muxi\.desktop\s*$/m, 'appId 必须是 com.muxi.desktop');
  assert.match(builderYml, /^productName:\s*幕析\s*$/m, 'productName 必须是 幕析');
  assert.match(
    builderYml,
    /^\s+artifactName:\s*muxi-Setup-\$\{version\}\.\$\{ext\}\s*$/m,
    '安装包产物名必须是 muxi-Setup-<version>.<ext>',
  );
});

test('fitness: electron-builder.yml 打包 jianying-editor 整包到 app-root/skills/', () => {
  assert.match(
    builderYml,
    /from:\s*\.\.\/skills\/jianying-editor[\s\S]{0,80}to:\s*app-root\/skills\/jianying-editor/,
    'extraResources 必须把 ../skills/jianying-editor 打到 app-root/skills/jianying-editor',
  );
});

// ---------- ② schema↔契约逐字段一致 ----------

test('fitness: 契约数值字段与 schema 数值 target 同域互含', () => {
  // schema 的数值 target 全集(16 个)里,只有写入 spec 契约的 7 个会经 validateSpec 校验;
  // 其余(llmTimeoutMs 等)经 buildSpecOverrides 直传,不进契约。互含只在契约域上做:
  // ①契约侧 → schema 侧:每个契约字段都有同 target 的 number schema 项(范围同源另测)。
  for (const field of CONTRACT_NUMERIC_FIELDS) {
    const item = PARAM_SCHEMA.find((p) => p.target === field && p.type === 'number');
    assert.ok(item, `schema 缺契约字段 ${field} 的数值参数(范围同源断裂)`);
  }
  // ②schema 侧 → 契约侧:NUMERIC_DEFAULTS 的键集合必须 === 契约字段集合,
  // 新增契约字段而忘记给默认值(或反之)会立刻暴露。
  assert.deepEqual(
    Object.keys(NUMERIC_DEFAULTS).sort(),
    [...CONTRACT_NUMERIC_FIELDS].sort(),
    'NUMERIC_DEFAULTS 键集合必须与契约数值字段集合一致(新增字段时同步两处)。',
  );
});

test('fitness: 时长双端同源 —— minTotal/maxTotal 都是 schema 的 0–600 拉拽条参数', () => {
  for (const target of ['minTotal', 'maxTotal']) {
    const item = PARAM_SCHEMA.find((p) => p.target === target);
    assert.ok(item, `schema 缺 ${target} 参数`);
    assert.equal(item.min, 0, `${target} 硬界下限必须是 0(拉拽条 0–10 分钟)`);
    assert.equal(item.max, 600, `${target} 硬界上限必须是 600`);
    assert.equal(item.slider, true, `${target} 必须是拉拽条(slider)`);
  }
});

test('fitness: validateSpec 按 schema 范围拒绝界外值(逐字段抽样,范围同源验证)', () => {
  for (const field of CONTRACT_NUMERIC_FIELDS) {
    const item = PARAM_SCHEMA.find((p) => p.target === field);
    assert.ok(item, `schema 缺 ${field}`);
    // 界外必拒(用 min-1 / max+step,避开整数/浮点口径差异)
    const below = validateSpec({ jobId: 'j', draftName: 'n', materialDir: 'm', endingDir: 'e', draftOutputDir: 'd', [field]: item.min - (item.step || 1) });
    assert.equal(below.ok, false, `${field}=${item.min - (item.step || 1)}(低于下限)应被拒`);
    const above = validateSpec({ jobId: 'j', draftName: 'n', materialDir: 'm', endingDir: 'e', draftOutputDir: 'd', [field]: item.max + (item.step || 1) });
    assert.equal(above.ok, false, `${field}=${item.max + (item.step || 1)}(高于上限)应被拒`);
  }
});

// ---------- ③ 默认值落在 schema 范围内 ----------

test('fitness: NUMERIC_DEFAULTS 逐字段落在自身 schema [min, max] 内', () => {
  for (const [field, value] of Object.entries(NUMERIC_DEFAULTS)) {
    const item = PARAM_SCHEMA.find((p) => p.target === field);
    assert.ok(item, `schema 缺 ${field}`);
    assert.ok(
      value >= item.min && value <= item.max,
      `${field} 默认值 ${value} 超出 schema 范围 [${item.min}, ${item.max}]`,
    );
  }
});

test('fitness: buildSpecOverrides 覆盖契约数值字段(映射无漏),覆盖值 == 契约默认值', () => {
  const overrides = buildSpecOverrides({});
  for (const [field, value] of Object.entries(NUMERIC_DEFAULTS)) {
    assert.ok(field in overrides, `buildSpecOverrides 漏掉数值 target ${field}`);
    assert.equal(overrides[field], value, `spec.${field} 覆盖值必须等于契约默认值`);
  }
});
