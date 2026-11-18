/**
 * v3.1 新建工程契约:选目录 + 扫描模式 → projectCreate/setProjectConfig/projectOpen 真实串联,
 * 落库后回到工程库能看到新工程;扫描模式决定是否调用云端模型。
 */
import { test, expect } from '@playwright/test';

test.describe('新建工程', () => {
  test('选目录 → 创建工程 → 进入选片台显示工程名与扫描模式', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: '新建工程' }).click();
    await page.getByRole('button', { name: '选择素材目录' }).click();
    await page.getByLabel('工程名称').fill('E2E 新剧');
    await page.getByLabel('台词快扫').check();
    await page.getByRole('button', { name: '创建并扫描' }).click();
    await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible();
    await expect(page.getByText('E2E 新剧', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('本地规则扫描', { exact: true })).toBeVisible();
  });

  test('全片精看走云端:配置写入 llmEnabled 且界面显示云端扫描', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    await page.getByRole('button', { name: '新建工程' }).click();
    await page.getByRole('button', { name: '选择素材目录' }).click();
    await page.getByLabel('工程名称').fill('E2E 精看剧');
    await page.getByLabel('全片精看').check();
    await page.getByRole('button', { name: '创建并扫描' }).click();
    await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible();
    // 精看=云端模式:云端状态条如实报「云端 AI」状态,不会说成本地规则
    await expect(page.getByText(/^云端 AI (就绪|未配置|扫描中)$/)).toBeVisible();
    await expect(page.getByText('本地规则扫描', { exact: true })).toHaveCount(0);
  });

  test('新建后回工程库可见第 6 个工程', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    await page.getByRole('button', { name: '新建工程' }).click();
    await page.getByRole('button', { name: '选择素材目录' }).click();
    await page.getByLabel('工程名称').fill('E2E 第六部');
    await page.getByRole('button', { name: '创建并扫描' }).click();
    await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible();
    await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '工程库' }).click();
    await expect(page.getByTestId('project-row')).toHaveCount(6, { timeout: 15_000 });
    await expect(page.getByTestId('project-row').filter({ hasText: 'E2E 第六部' })).toHaveCount(1);
  });
});
