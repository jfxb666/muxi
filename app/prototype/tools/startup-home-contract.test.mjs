import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const shellPath = path.resolve(import.meta.dirname, '../src/desktop/index.tsx');

test('desktop shell starts on library and boot hydration never auto-navigates', async () => {
  const src = await fs.readFile(shellPath, 'utf8');
  assert.match(src, /useState<DesktopPageId>\('start'\)/);
  const bootStart = src.indexOf('desktop?.projectCurrent?.()');
  const bootEnd = src.indexOf('const handleNavigate', bootStart);
  assert.ok(bootStart >= 0 && bootEnd > bootStart, '应能定位启动工程回填边界');
  const boot = src.slice(bootStart, bootEnd);
  assert.match(boot, /useSelectionStore\.getState\(\)\.loadProject/);
  assert.doesNotMatch(boot, /setPage\(\s*['"]oneclick['"]\s*\)/);
});
