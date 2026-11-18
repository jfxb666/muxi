import { expect, test } from '@playwright/test';

test('Lumen shell has three sections, free tabs, keyboard focus, and no horizontal overflow', async ({ page }) => {
  await page.goto('/desktop.html');
  await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
  for (const name of ['工程库', '选片台', '复盘']) {
    await expect(page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name })).toBeVisible();
  }
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '选片台' }).click();
  const candidates = page.getByRole('tab', { name: '候选池' });
  await candidates.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: '组合编排' })).toBeFocused();
  await expect(page.getByRole('tab', { name: '组合编排' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: '交付' }).click();
  await expect(page.getByRole('tab', { name: '交付' })).toHaveAttribute('aria-selected', 'true');
  const height = await candidates.evaluate((element) => element.getBoundingClientRect().height);
  expect(height).toBeGreaterThanOrEqual(44);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test('cloud status exposes a real progressbar while scanning', async ({ page }) => {
  await page.goto('/desktop.html');
  await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '新建工程' }).click();
  await page.getByRole('button', { name: '选择素材目录' }).click();
  await page.getByRole('button', { name: '创建并扫描' }).click();
  await expect(page.getByRole('progressbar', { name: '扫描进度' })).toBeVisible();
});
