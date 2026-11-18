import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const prototypeRoot = path.resolve(import.meta.dirname, '..');
const startPagePath = path.join(prototypeRoot, 'src/pages/start.page.tsx');
const gridPath = path.join(prototypeRoot, 'src/components/library/project-grid.tsx');

test('v3.1 library filters through the tested ordering helper and marks the current project', async () => {
  const src = await fs.readFile(startPagePath, 'utf8');
  const grid = await fs.readFile(gridPath, 'utf8');
  assert.match(src, /filterAndOrderProjects\(projects,\s*currentId,\s*query\)/);
  assert.match(src, /setCurrentId\(result\.currentId\)/);
  assert.match(src, /currentId=\{currentId\}/);
  assert.match(grid, /data-resume=\{project\.id === currentId\}/);
});
