/**
 * jianying-editor vendor 使用清单守卫（D-S5b）。
 * 与 boundaries.test.mjs 分工：那边守 dormant 包(business / api-client-react)不得被活跃面接线；
 * 这里冻结 vendored 技能包 jianying-editor 的真实消费面——
 *   ① 包内关键模块存在(multitimeline_builder / vendor/pyJianYingDraft / multitimeline.md);
 *   ② 活跃面(prototype/src、components)零 specifier 引用 jianying-editor / pyJianYingDraft
 *      (前端不直接碰 vendor 包,唯一通道是产线子进程与 draft-inspect);
 *   ③ Python 消费方清单恰好等于冻结集合(多一个文件即失败);
 *   ④ electron-builder.yml 打包整包。
 * 使用清单文档：docs/architecture/jianying-editor-usage.md。
 * 只断言清单一致,不改 vendored 文件。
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
/** 仓库根：app/ 的上一级 */
const REPO_ROOT = path.resolve(APP_ROOT, '..');

const VENDOR_ROOT = path.join(REPO_ROOT, 'skills', 'jianying-editor');

/** vendor 使用清单(文档与测试各持一份口径,两边必须同步) */
const VENDOR_MANIFEST = {
  /** 产线直接调用的包内关键模块(相对 VENDOR_ROOT) */
  entries: [
    'scripts/multitimeline_builder.py',
    'scripts/vendor/pyJianYingDraft',
    'references/multitimeline.md',
    'SKILL.md',
  ],
  /** 允许消费 jianying-editor 的 Python 文件(muxi-pipeline/ 下,冻结集合) */
  pythonConsumers: [
    'auto_planner.py',
    'inject_overlay.py',
    'legacy_split.py',
    'run_pipeline.py',
    'template_extract.py',
  ],
};

const SOURCE_FILE = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;

/** 覆盖 import / 副作用 import / 动态 import() / require() 四种写法(与 boundaries.test.mjs 同口径) */
const IMPORT_PATTERNS = [
  /\bfrom\s+['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

/** vendored 包名(主名与包内子模块路径前缀都算接线) */
const VENDOR_NAMES = ['jianying-editor', 'pyJianYingDraft'];

const walk = (absDir, files = []) => {
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      walk(abs, files);
    } else if (SOURCE_FILE.test(entry.name)) {
      files.push(abs);
    }
  }
  return files;
};

/** 扫源码根的 specifier 引用,返回 {file, line, specifier};file 为 app/ 相对路径 */
const scanSpecifiers = (absRoot) => {
  const records = [];
  for (const abs of walk(absRoot)) {
    const content = fs.readFileSync(abs, 'utf8');
    const file = path.relative(APP_ROOT, abs).split(path.sep).join('/');
    for (const pattern of IMPORT_PATTERNS) {
      for (const match of content.matchAll(pattern)) {
        records.push({
          file,
          line: content.slice(0, match.index).split('\n').length,
          specifier: match[1],
        });
      }
    }
  }
  return records;
};

const matchesVendor = (specifier, names) =>
  names.some((name) => specifier === name || specifier.startsWith(name + '/') || specifier.includes(name));

// ---------- ① 包内关键模块存在 ----------

test('vendor 清单: jianying-editor 包内关键模块齐全(builder/PyJianYingDraft/规范文档)', () => {
  assert.ok(fs.statSync(VENDOR_ROOT).isDirectory(), `vendor 包缺失: ${VENDOR_ROOT}`);
  for (const rel of VENDOR_MANIFEST.entries) {
    assert.ok(
      fs.existsSync(path.join(VENDOR_ROOT, rel)),
      `vendor 包缺关键模块 ${rel} —— run_pipeline/legacy_split 会直接路径引用,删前先查清单`,
    );
  }
});

// ---------- ② 活跃面零 specifier 引用 ----------

test('vendor 清单: 活跃面(prototype/src、components)零 specifier 引用 jianying-editor/pyJianYingDraft', () => {
  const records = ['prototype/src', 'components'].flatMap((surface) => scanSpecifiers(path.join(APP_ROOT, surface)));
  const hits = records.filter((record) => matchesVendor(record.specifier, VENDOR_NAMES));
  assert.deepEqual(
    hits,
    [],
    `活跃面不得直接 import vendored 技能包(唯一通道:产线子进程与 draft-inspect)。命中:\n` +
      hits.map((h) => `  ${h.file}:${h.line} -> ${h.specifier}`).join('\n') +
      '\n若确需接线,先改 docs/architecture/jianying-editor-usage.md 并同步本清单。',
  );
});

// ---------- ③ Python 消费方恰好等于冻结集合 ----------

test('vendor 清单: muxi-pipeline 的 Python 消费方恰好等于冻结集合(多一个文件即失败)', () => {
  const pyDir = path.join(REPO_ROOT, 'skills', 'muxi-pipeline');
  const actual = fs.readdirSync(pyDir)
    .filter((name) => name.endsWith('.py'))
    .filter((name) => {
      const text = fs.readFileSync(path.join(pyDir, name), 'utf8');
      return VENDOR_NAMES.some((n) => text.includes(n)) || text.includes('multitimeline_builder');
    })
    .sort();
  assert.deepEqual(
    actual,
    [...VENDOR_MANIFEST.pythonConsumers].sort(),
    'jianying-editor 的 Python 消费面与冻结清单不一致:\n' +
      `  实际: ${JSON.stringify(actual)}\n  期望: ${JSON.stringify(VENDOR_MANIFEST.pythonConsumers)}\n` +
      '新增消费方 = 使用面扩张,先更新 docs/architecture/jianying-editor-usage.md 与本清单再合入。',
  );
});

// ---------- ④ 打包整包 ----------

test('vendor 清单: electron-builder.yml 把 jianying-editor 整包打进 app-root/skills/', () => {
  const yml = fs.readFileSync(path.join(APP_ROOT, 'electron-builder.yml'), 'utf8');
  assert.match(
    yml,
    /from:\s*\.\.\/skills\/jianying-editor[\s\S]{0,80}to:\s*app-root\/skills\/jianying-editor/,
    '打包态靠 extraResources 带上 vendor 包,删掉会让打包后产线直接报找不到 builder',
  );
});
