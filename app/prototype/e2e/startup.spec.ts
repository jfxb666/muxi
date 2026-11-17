/**
 * W6.1 E2E · 关键路径 1:启动(项目库,桌面壳单文档内驱动)。
 * mock 桌面桥(desktop/index.tsx 挂 OnboardingPanel 前已装 install-browser-mock)
 * → 5 个演示工程可见、关键文案与工具栏入口齐全、勾选/批量工厂入口可用。
 */
import { test, expect } from '@playwright/test';

test.describe('启动 · 项目库', () => {
  test('冷启动先落在首页，而不是工作台', async ({ page }) => {
    await page.goto('/desktop.html');
    // 首屏（Splash 退场后）必须是项目库首页；工作台的驾驶舱流程卡不得抢先出现
    await expect(page.getByRole('heading', { name: '项目库' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('workflow-stepsbar')).toHaveCount(0);
    await expect(page.getByTestId('open-dashboard')).toBeVisible();
  });

  test('页面打开显示项目库标题与 5 个演示工程', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByRole('heading', { name: '项目库' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('一部剧一个工程', { exact: false })).toBeVisible();
    await expect(page.getByTestId('project-row')).toHaveCount(5);
    await expect(page.getByText('剧一', { exact: true })).toBeVisible();
    await expect(page.getByText('剧五', { exact: true })).toBeVisible();
  });

  test('工具栏入口齐全:驾驶舱/刷新/批量工厂/批量导入/新建项目', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    await expect(page.getByTestId('open-dashboard')).toBeVisible();
    await expect(page.getByTestId('batch-factory')).toBeVisible();
    await expect(page.getByTestId('batch-import')).toBeVisible();
    await expect(page.getByTestId('create-project')).toBeVisible();
    await expect(page.getByText('刷新', { exact: true })).toBeVisible();
  });

  test('勾选 2 部剧后批量工厂按钮带计数,清空后禁用', async ({ page }) => {
    await page.goto('/desktop.html');
    const boxes = page.getByTestId('project-select');
    await expect(boxes).toHaveCount(5, { timeout: 20_000 });
    const factory = page.getByTestId('batch-factory');
    await expect(factory).toBeDisabled();

    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await expect(factory).toBeEnabled();
    await expect(factory).toContainText('2');

    await boxes.nth(0).uncheck();
    await boxes.nth(1).uncheck();
    await expect(factory).toBeDisabled();
  });

  test('项目行有五节点迷你进度与「识别」行动按钮', async ({ page }) => {
    await page.goto('/desktop.html');
    const firstRow = page.getByTestId('project-row').first();
    await expect(firstRow).toBeVisible({ timeout: 20_000 });
    await expect(firstRow.getByTestId('project-mini-pipeline')).toBeVisible();
    await expect(firstRow.getByTestId('project-action-analyze')).toContainText('识别');
  });
});
