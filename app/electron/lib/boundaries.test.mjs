/**
 * workspace 边界守卫：dormant-future 包（business、@workspace/api-client-react）
 * 不得被活跃面（prototype/src、components）重新接线。
 * 判定与未来启用路径见 docs/architecture/workspace-boundaries.md。
 * 运行：cd app && pnpm --config.verify-deps-before-run=false test:lib
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** app/ 根：本文件在 app/electron/lib/ 下 */
const APP_ROOT = path.resolve(HERE, '..', '..');

/** 活跃面里会被打进运行时的两处源码根（electron 是宿主，不 import 前端包，不在扫描范围） */
const ACTIVE_SURFACES = ['prototype/src', 'components'];
const SOURCE_FILE = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;

/** dormant-future 包名（含历史别名）；命中主名或其子路径都算接线 */
const DORMANT_PACKAGES = {
  business: ['business', '@workspace/business'],
  apiClient: ['@workspace/api-client-react'],
};

/**
 * 唯一允许的活口：模板引导文件里的一次 Supabase 接线（文件头自注 don't change，
 * 且无 __APP_CONFIG__ 的 supabaseUrl/anonKey 时不生效）。
 * 将来把这条 import 摘掉后，把本数组清空，即升级为「零引用」严格模式。
 */
const API_CLIENT_ALLOWLIST = [
  { file: 'prototype/src/core/app.ts', line: 4, specifier: '@workspace/api-client-react' },
];

/** 覆盖 import / 副作用 import / 动态 import() / require() 四种写法 */
const IMPORT_PATTERNS = [
  /\bfrom\s+['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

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

/** 扫活跃面全部源码，返回 {file, line, specifier}；file 为 app/ 相对路径 */
const scanActiveSurface = (surfaces = ACTIVE_SURFACES) => {
  const records = [];
  for (const surface of surfaces) {
    for (const abs of walk(path.join(APP_ROOT, surface))) {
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
  }
  return records;
};

const matchesDormant = (specifier, names) =>
  names.some((name) => specifier === name || specifier.startsWith(name + '/'));

const format = (record) => `  ${record.file}:${record.line} -> ${record.specifier}`;

test('活跃面（prototype/src、components）零引用 dormant 包 business', () => {
  const hits = scanActiveSurface().filter((record) =>
    matchesDormant(record.specifier, DORMANT_PACKAGES.business),
  );
  assert.deepEqual(
    hits,
    [],
    `business 是 dormant-future 包，活跃面不得接线。命中：\n${hits.map(format).join('\n')}\n` +
      '若确需启用，先改 docs/architecture/workspace-boundaries.md 与两个 README 的 dormant 标注。',
  );
});

test('@workspace/api-client-react 的活跃面引用恰好等于冻结清单（多一条即失败）', () => {
  const hits = scanActiveSurface()
    .filter((record) => matchesDormant(record.specifier, DORMANT_PACKAGES.apiClient))
    .map(({ file, line, specifier }) => ({ file, line, specifier }))
    .sort((a, b) => (a.file + a.line).localeCompare(b.file + b.line));
  assert.deepEqual(
    hits,
    API_CLIENT_ALLOWLIST,
    '活跃面对 @workspace/api-client-react 的引用与冻结清单不一致：\n' +
      `  实际：${JSON.stringify(hits)}\n  期望：${JSON.stringify(API_CLIENT_ALLOWLIST)}\n` +
      '新增引用 = 接线回潮，应改用 business/ 承接；清单变空 = 已彻底解耦，请把 API_CLIENT_ALLOWLIST 清空并回收 dormant 标注。',
  );
});

test('扫描器自身有效：目录存在、能解析出活跃面真实 import', () => {
  for (const surface of ACTIVE_SURFACES) {
    assert.ok(
      fs.statSync(path.join(APP_ROOT, surface)).isDirectory(),
      `活跃面目录缺失：${surface}`,
    );
  }
  const records = scanActiveSurface();
  assert.ok(records.length > 100, `只解析出 ${records.length} 条 import，路径或正则已失效`);
  assert.ok(
    records.some((record) => record.specifier === '@components/workflow-header'),
    '解析结果里没有 @components/workflow-header，说明扫描没覆盖到真实源码',
  );
  assert.ok(
    records.some((record) => record.file === 'prototype/src/core/app.ts'),
    '解析结果里没有 prototype/src/core/app.ts',
  );
});

test('两个 dormant 包 README 顶部标注 dormant-future 且含四要素', () => {
  for (const rel of ['business/README.md', 'lib/api-client-react/README.md']) {
    const text = fs.readFileSync(path.join(APP_ROOT, rel), 'utf8');
    assert.match(text, /dormant-future/, `${rel} 缺 dormant-future 标注`);
    const head = text.slice(0, 2000);
    for (const key of ['保留原因', '活跃面', '未来启用']) {
      assert.ok(head.includes(key), `${rel} 顶部段落缺「${key}」`);
    }
    assert.match(
      head,
      /活跃面[\s\S]{0,160}prototype[\s\S]{0,80}components[\s\S]{0,80}electron/,
      `${rel} 的活跃面定义没有同时点名 prototype / components / electron`,
    );
  }
});

test('pnpm-workspace.yaml 仍把两个 dormant 包列为 workspace 成员', () => {
  const yaml = fs.readFileSync(path.join(APP_ROOT, 'pnpm-workspace.yaml'), 'utf8');
  assert.match(yaml, /^\s*-\s*["']?business["']?\s*$/m, 'workspace 成员里没有 business');
  assert.match(
    yaml,
    /^\s*-\s*["']?lib\/api-client-react["']?\s*$/m,
    'workspace 成员里没有 lib/api-client-react',
  );
});
