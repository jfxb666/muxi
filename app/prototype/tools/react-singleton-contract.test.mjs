import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const workspaceRoot = path.resolve(import.meta.dirname, '..', '..');
const prototypeRoot = path.join(workspaceRoot, 'prototype');
const workspacePackageJsonPath = path.join(workspaceRoot, 'package.json');
const workspaceYamlPath = path.join(workspaceRoot, 'pnpm-workspace.yaml');
const rspackConfigPath = path.join(prototypeRoot, 'rspack.config.ts');

test('prototype build pins React versions and resolves React through one package instance', async () => {
  const [workspacePackageJsonSource, workspaceYamlSource, rspackConfigSource] = await Promise.all([
    fs.readFile(workspacePackageJsonPath, 'utf8'),
    fs.readFile(workspaceYamlPath, 'utf8'),
    fs.readFile(rspackConfigPath, 'utf8'),
  ]);

  const workspacePackageJson = JSON.parse(workspacePackageJsonSource);
  // pnpm 12 起 overrides 迁移到 pnpm-workspace.yaml；兼容旧 package.json.pnpm.overrides
  const overrides = workspacePackageJson.pnpm?.overrides ?? parseWorkspaceOverrides(workspaceYamlSource);
  assert.equal(overrides.react, '18.3.1');
  assert.equal(overrides['react-dom'], '18.3.1');

  assert.match(rspackConfigSource, /createRequire\(import\.meta\.url\)/);
  assert.match(rspackConfigSource, /require\.resolve\('react\/package\.json'\)/);
  assert.match(rspackConfigSource, /require\.resolve\('react-dom\/package\.json'\)/);
  assert.match(rspackConfigSource, /require\.resolve\('react-dom\/client'\)/);
  assert.match(rspackConfigSource, /'react\$':\s*reactPackageRoot/);
  assert.match(rspackConfigSource, /'react-dom\$':\s*reactDomPackageRoot/);
  assert.match(rspackConfigSource, /'react-dom\/client\$':\s*reactDomClientEntry/);
});

/** 解析 pnpm-workspace.yaml 的 overrides 段（本仓库 overrides 为 key: value 标量，无嵌套） */
function parseWorkspaceOverrides(yamlSource) {
  const overrides = {};
  const lines = yamlSource.split(/\r?\n/);
  let inOverrides = false;
  for (const line of lines) {
    if (/^overrides\s*:/.test(line)) { inOverrides = true; continue; }
    if (inOverrides && /^\S/.test(line)) break;
    if (inOverrides) {
      const match = line.match(/^\s{2}([^\s:]+)\s*:\s*([^\s#]+)/);
      if (match) overrides[match[1]] = match[2];
    }
  }
  return overrides;
}
