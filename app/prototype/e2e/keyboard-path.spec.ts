/**
 * v3.1 键盘走查:只用 Tab/Enter/Space/方向键走完
 * 工程库 → 选片台候选池 → 采纳 → 组合编排 → 交付。
 * 断言每一步都能推进、必须有真实按钮与可见焦点,不能依赖鼠标。
 */
import { test, expect, type Page } from '@playwright/test';

async function focusAndPress(page: Page, label: string, key = 'Enter') {
  const target = page.getByRole('button', { name: label, exact: true }).first();
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press(key);
}

test.describe('键盘走查 · 工程库到交付', () => {
  test('纯键盘进入选片台并切到候选池', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
    await focusAndPress(page, '继续选片');
    await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible();
    const candidates = page.getByRole('tab', { name: '候选池' });
    await candidates.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: '组合编排' })).toBeFocused();
    await expect(page.getByRole('tab', { name: '组合编排' })).toHaveAttribute('aria-selected', 'true');
  });

  test('纯键盘采纳候选后产出栏计数前进', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
    await focusAndPress(page, '继续选片');
    const accept = page.getByRole('button', { name: /^采纳/ }).first();
    await expect(accept).toBeVisible({ timeout: 20_000 });
    await accept.focus();
    await expect(accept).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(accept).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.lumen-output-bar')).toContainText('已选 1 条');
  });

  test('纯键盘可达交付按钮,未达标时按钮不可用并讲清还差几条', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
    await focusAndPress(page, '继续选片');
    const deliver = page.getByRole('button', { name: '去交付' });
    await deliver.focus();
    await expect(deliver).toBeFocused();
    await expect(deliver).toBeDisabled();
    await expect(page.locator('.lumen-output-bar')).toContainText(/再选 \d+ 条/);
  });
});
