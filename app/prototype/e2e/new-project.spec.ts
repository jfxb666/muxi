/**
 * W6.1 E2E · 关键路径 2:新建工程(桌面壳单文档内驱动)。
 * 项目库 → 新建项目 → mock 选目录 + projectCreate 落库 → 进入工作台,
 * 工程名/素材目录上屏,步骤 1 可见;回项目库能看到新工程行。
 */
import { test, expect } from '@playwright/test';

test.describe('新建工程', () => {
  test('新建项目:选目录 → 创建工程 → 进入工作台显示工程名', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });

    await page.getByTestId('create-project').click();

    // mock 桥同步返回固定目录并创建工程;桌面壳内切到工作台(同文档,无 URL 变化)。
    // mock materialTags 立即回 2 集 → 网格直接是已导入态。
    await expect(page.getByTestId('material-loaded')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('material-loaded').getByText('新剧素材', { exact: true })).toBeVisible();
    await expect(page.getByText('① 素材导入', { exact: false })).toBeVisible();
    // v5 吸顶步骤轨出现(工作台骨架),步骤 1 主按钮「开始 AI 识别」可用
    await expect(page.getByTestId('workflow-stepsbar')).toBeVisible();
    await expect(page.getByRole('button', { name: '开始 AI 识别' })).toBeEnabled();
  });

  test('新建后回项目库可见第 6 个工程行', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    await page.getByTestId('create-project').click();
    await expect(page.getByTestId('material-loaded')).toBeVisible({ timeout: 15_000 });

    // 顶栏「项目库」按钮 → slicebench:navigate 回项目库(同一份 mock 状态,6 行)
    await page.getByRole('button', { name: '项目库' }).click();
    await expect(page.getByTestId('project-row')).toHaveCount(6, { timeout: 15_000 });
    await expect(page.getByTestId('project-row').filter({ hasText: '新剧素材' })).toHaveCount(1);
  });
});
