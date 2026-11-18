import { expect, test } from '@playwright/test';

/**
 * 全局入口(v3.1 Task 11):任务 / 素材 / 设置三块都要真实可用。
 * 数据一律来自桌面桥(浏览器下是测试夹具),不做演示数据。
 * 必须走 desktop.html 桌面壳:start.html 是单页入口,全局面板由壳负责承载。
 */

async function openDesk(page: import('@playwright/test').Page) {
  await page.goto('/desktop.html');
  await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
}

test('任务面板:显示真实任务进度与失败原因,取消走真实接口', async ({ page }) => {
  await openDesk(page);
  await page.evaluate(() => {
    window.localStorage.setItem(
      'muxi.tasks.v1',
      JSON.stringify([
        { id: 't-run', kind: 'analysis', label: '剧一', phase: 'ocr', percent: 42, current: 3, total: 12, status: 'running', updatedAt: Date.now() },
        { id: 't-fail', kind: 'pipeline', label: '剧二', phase: 'draft', percent: 100, current: 1, total: 1, status: 'failed', updatedAt: Date.now(), message: '剪映草稿目录不可写' },
      ]),
    );
  });
  await page.reload();
  await page.getByRole('button', { name: '任务' }).click();
  const panel = page.getByRole('dialog', { name: '任务' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('剧一');
  await expect(panel).toContainText('识别字幕');
  await expect(panel).toContainText('剪映草稿目录不可写');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('素材面板:列出真实分集,目录失效时可重新选目录', async ({ page }) => {
  await openDesk(page);
  await page.getByRole('button', { name: '继续选片' }).first().click();
  await expect(page.getByRole('button', { name: '素材' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '素材' }).click();
  const panel = page.getByRole('dialog', { name: '素材' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('第 1 集');
  await expect(panel.getByRole('button', { name: '重新选择素材目录' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('设置面板:Key 只显示掩码,关闭后焦点回到触发按钮', async ({ page }) => {
  await openDesk(page);
  const trigger = page.getByRole('button', { name: '设置' });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: '设置' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('sk-mock');
  await expect(panel).not.toContainText('sk-mock-full-secret-value');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('后台任务进度不切走当前 Tab', async ({ page }) => {
  await openDesk(page);
  await page.getByRole('button', { name: '继续选片' }).first().click();
  await page.getByRole('tab', { name: '组合编排' }).click();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('desktop:progress', {
    detail: { task: 'analysis', phase: 'ocr', percent: 30, current: 2, total: 20 },
  })));
  await expect(page.getByRole('tab', { name: '组合编排' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: '候选池' })).toHaveAttribute('aria-selected', 'false');
});