import { expect, test } from '@playwright/test';

test('library searches real projects and opens the selection desk', async ({ page }) => {
  await page.goto('/start.html');
  await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '新建工程' })).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索工程' }).fill('不存在的工程');
  await expect(page.getByText('没有匹配的工程')).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索工程' }).fill('');
  await page.getByRole('button', { name: '继续选片' }).first().click();
  await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible();
  await expect(page.getByRole('tab', { name: '候选池' })).toHaveAttribute('aria-selected', 'true');
});

test('new project panel selects a directory, scan mode, and starts real analysis', async ({ page }) => {
  await page.goto('/desktop.html');
  await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '新建工程' }).click();
  await page.getByRole('button', { name: '选择素材目录' }).click();
  await page.getByLabel('工程名称').fill('E2E 新剧');
  await page.getByLabel('台词快扫').check();
  await page.getByRole('button', { name: '创建并扫描' }).click();
  await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible();
  await expect(page.getByText('E2E 新剧', { exact: true })).toBeVisible();
  await expect(page.getByText('本地规则扫描', { exact: true })).toBeVisible();
});
