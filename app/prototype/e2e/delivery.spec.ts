import { expect, test, type Page } from '@playwright/test';

/** 从工程库进选片台,采纳候选,进组合编排勾两条,再到交付页 */
async function reachDelivery(page: Page, pick = 2) {
  await page.goto('/start.html');
  await page.getByRole('button', { name: '继续选片' }).first().click();
  await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible();

  await page.getByRole('tab', { name: '候选池' }).click();
  const accept = page.getByRole('button', { name: /^采纳候选/ });
  const count = await accept.count();
  for (let index = 0; index < count; index += 1) {
    await accept.nth(index).click({ force: true });
  }

  await page.getByRole('tab', { name: '组合编排' }).click();
  const grid = page.getByRole('region', { name: '组合网格' });
  await expect(grid).toBeVisible();
  await expect(grid.getByRole('checkbox')).not.toHaveCount(0);
  for (let index = 0; index < pick; index += 1) {
    await grid.getByRole('checkbox').nth(index).check();
  }

  await page.getByRole('tab', { name: '交付' }).click();
  await expect(page.getByRole('heading', { name: '交付体检' })).toBeVisible();
  return count;
}

test('交付必须先体检:未跑体检时导出按钮禁用且写明卡在哪', async ({ page }) => {
  await reachDelivery(page);
  const exportButton = page.getByRole('button', { name: /^开始导出/ });
  await expect(exportButton).toBeDisabled();
  await expect(page.getByText('还没做交付体检。体检会实算素材、编排和目录是否就绪,全部通过才允许导出。')).toBeVisible();
  await expect(page.getByText('共 2 条,按网格顺序出片')).toBeVisible();
});

test('体检全过才解锁导出,结果只显示真实草稿路径', async ({ page }) => {
  await reachDelivery(page);
  await page.getByRole('button', { name: '重新体检' }).click();
  await expect(page.getByText('体检全部通过,可以导出')).toBeVisible();
  await expect(page.locator('[data-status="pass"]')).toHaveCount(10);

  await page.getByRole('button', { name: /^开始导出/ }).click();
  const outcome = page.locator('[data-outcome="success"]');
  await expect(outcome).toBeVisible({ timeout: 20000 });
  await expect(outcome).toContainText('导出成功');
  await expect(outcome).toContainText('草稿 1 个');
  await expect(outcome).toContainText('/draft/');
  // 本工程上次成功交付写进 manifest
  await expect(page.getByText(/本工程上次成功交付/)).toBeVisible();
});

test('体检失败项置顶并阻断导出;点「去处理」回到组合编排', async ({ page }) => {
  await reachDelivery(page);
  await page.evaluate(() => ((window as any).__muxiPreflightFail = 'draft-writable'));
  await page.getByRole('button', { name: '重新体检' }).click();

  await expect(page.getByText(/1 项失败,还不能导出/)).toBeVisible();
  const firstCheck = page.locator('[data-check-id]').first();
  await expect(firstCheck).toHaveAttribute('data-check-id', 'draft-writable');
  await expect(firstCheck).toContainText('该目录不可写(E-7001)');
  await expect(page.getByRole('button', { name: /^开始导出/ })).toBeDisabled();

  await page.getByRole('button', { name: '去处理' }).click();
  await expect(page.getByRole('region', { name: '组合网格' })).toBeVisible();
});

test('产线未跑时体检不算通过,也不能导出', async ({ page }) => {
  await reachDelivery(page);
  await page.evaluate(() => ((window as any).__muxiPreflightNotRun = true));
  await page.getByRole('button', { name: '重新体检' }).click();
  await expect(page.getByText('产线还没跑过,体检项还无法判定')).toBeVisible();
  await expect(page.getByRole('button', { name: /^开始导出/ })).toBeDisabled();
});

test('要了 MP4 却只出草稿时标为部分成功并给出真实警告', async ({ page }) => {
  await reachDelivery(page);
  await page.getByRole('button', { name: '重新体检' }).click();
  await expect(page.getByText('体检全部通过,可以导出')).toBeVisible();

  await page.evaluate(() => ((window as any).__muxiPipelinePartial = true));
  await page.getByLabel('交付出口').selectOption('both');
  await page.getByRole('button', { name: /^开始导出/ }).click();

  const outcome = page.locator('[data-outcome="partial"]');
  await expect(outcome).toBeVisible({ timeout: 20000 });
  await expect(outcome).toContainText('部分成功');
  await expect(outcome).toContainText('要了 MP4 但没有成片产出');
  await expect(outcome).toContainText('MP4 直出已开启但未配置 ffmpeg');
  // 部分成功不写 manifest
  await expect(page.getByText(/本工程上次成功交付/)).toHaveCount(0);
});

test('导出失败显示真实原因(E-7001)且不显示成功', async ({ page }) => {
  await reachDelivery(page);
  await page.getByRole('button', { name: '重新体检' }).click();
  await expect(page.getByText('体检全部通过,可以导出')).toBeVisible();

  await page.evaluate(() => ((window as any).__muxiPipelineFail = '该目录不可写(E-7001)'));
  await page.getByRole('button', { name: /^开始导出/ }).click();

  const outcome = page.locator('[data-outcome="failed"]');
  await expect(outcome).toBeVisible({ timeout: 20000 });
  await expect(outcome).toContainText('导出失败');
  await expect(outcome).toContainText('该目录不可写(E-7001)');
  await expect(page.getByText(/本工程上次成功交付/)).toHaveCount(0);
});