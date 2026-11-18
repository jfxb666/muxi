/**
 * v3.1 启动契约:冷启动落在工程库,不抢先进工作台;工具栏入口齐全;
 * 工程行来自真实 projectList(浏览器下是测试夹具),没有演示数据。
 */
import { test, expect } from '@playwright/test';

test.describe('启动 · 工程库', () => {
  test('冷启动先落在工程库,不显示选片工作台', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('tablist', { name: '选片工作台' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible();
  });

  test('工程库显示真实工程与当前工程标记', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    await expect(page.getByTestId('project-row')).toHaveCount(5);
    await expect(page.getByRole('button', { name: '继续选片' })).toHaveCount(5);
    // 冷启动没有打开工程:不应凭空标出「当前工程」
    await expect(page.getByTestId('project-row').filter({ hasText: '当前工程' })).toHaveCount(0);
  });

  test('顶栏入口齐全:新建工程/搜索/刷新/任务/素材/设置', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    await expect(page.getByRole('button', { name: '新建工程' })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: '搜索工程' })).toBeVisible();
    await expect(page.getByRole('button', { name: '刷新' })).toBeVisible();
    const globalOps = page.getByRole('navigation', { name: '主导航' }).locator('..');
    await expect(globalOps).toBeVisible();
    for (const name of ['任务', '素材', '设置']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    }
  });

  test('搜索无命中时不显示任何工程行', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    await page.getByRole('searchbox', { name: '搜索工程' }).fill('绝对不存在-zzz');
    await expect(page.getByText('没有匹配的工程')).toBeVisible();
    await expect(page.getByTestId('project-row')).toHaveCount(0);
  });
});
