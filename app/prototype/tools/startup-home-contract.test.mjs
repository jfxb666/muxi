import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const prototypeRoot = path.resolve(import.meta.dirname, '..');
const shellPath = path.join(prototypeRoot, 'src/desktop/index.tsx');

/**
 * 冷启动必须落在首页（项目库）：
 * - 初始页态必须是 start；
 * - 启动回填 effect 只能写 store，不得调用 setPage('oneclick') 跳工作台。
 * 历史 bug：有「上次工程」时启动直接 setPage('oneclick')，用户永远看不到首页。
 */
test('desktop shell starts on homepage and never auto-navigates to workbench on boot', async () => {
  const src = await fs.readFile(shellPath, 'utf8');

  assert.match(src, /useState<DesktopPageId>\('start'\)/, '初始页必须是 start（项目库首页）');

  // 取出启动回填 effect：从「回填上次工程数据」注释到 effect 结束前，不得出现 setPage('oneclick')
  const bootMarker = '回填上次工程数据供工作台使用';
  const markerAt = src.indexOf(bootMarker);
  assert.ok(markerAt >= 0, '应存在启动回填注释锚点');
  // 只截到启动回填 IIFE 结束（void (async () => { ... })();），不覆盖后面的 handleNavigate
  const iifeStart = src.indexOf('void (async () =>', markerAt);
  const iifeEnd = src.indexOf('})();', iifeStart);
  assert.ok(iifeStart > markerAt && iifeEnd > iifeStart, '应能定位到启动回填 IIFE 边界');
  const bootIife = src.slice(iifeStart, iifeEnd);
  assert.doesNotMatch(
    bootIife,
    /setPage\(\s*['"]oneclick['"]\s*\)/,
    '启动回填 IIFE 不得自动跳到工作台，破坏「每次打开先进入首页」',
  );
});
