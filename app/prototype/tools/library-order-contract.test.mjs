import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const prototypeRoot = path.resolve(import.meta.dirname, '..');
const startPagePath = path.join(prototypeRoot, 'src/pages/start.page.tsx');

/**
 * A-3 守卫：项目库必须把「上次打开的工程」置顶。
 * 防止有人把 refresh 改回 setProjects(result.projects) 而丢失置顶语义。
 */
test('start page orders projects with currentId first', async () => {
  const src = await fs.readFile(startPagePath, 'utf8');

  assert.match(
    src,
    /import\s*\{\s*orderProjectsWithCurrentFirst\s*\}\s*from\s*['"]\.\.\/utils\/library-order['"]/,
    '必须 import orderProjectsWithCurrentFirst',
  );
  assert.match(
    src,
    /setProjects\(orderProjectsWithCurrentFirst\(result\.projects,\s*result\.currentId\)\)/,
    'refresh 必须用 currentId 置顶排序',
  );

  // 置顶行需带 data-resume 供 QA/自动化断言（审核 A-3 的验收点）
  assert.match(src, /setCurrentId\(result\.currentId\)/, '必须记住 currentId');
  assert.match(src, /resume=\{project\.id === currentId\}/, '必须给行传 resume 标记');
  assert.match(src, /data-resume=\{resume\}/, '行必须渲染 data-resume 属性');
});
