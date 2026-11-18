import { expect, test, type Page } from '@playwright/test';

/** 进入选片台组合编排页:先走真实工程库打开第一个工程 */
async function openCompose(page: Page) {
  await page.goto('/start.html');
  await page.getByRole('button', { name: '继续选片' }).first().click();
  await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible();
  await page.getByRole('tab', { name: '组合编排' }).click();
  await expect(page.getByRole('region', { name: '组合网格' })).toBeVisible();
}

/** 采纳候选池里的全部候选(pointIds 应随之变化) */
async function acceptAllCandidates(page: Page) {
  await page.getByRole('tab', { name: '候选池' }).click();
  const accept = page.getByRole('button', { name: /^采纳候选/ });
  const count = await accept.count();
  for (let index = 0; index < count; index += 1) {
    await accept.nth(index).click({ force: true });
  }
  return count;
}

test('compose binds the six common params to real schema keys and saves them', async ({ page }) => {
  await openCompose(page);
  // 常用六项齐全,高级区收纳其余 schema 键
  for (const heading of ['内容风格', '单条时长', '出片条数', '开场方式', '去重', '黄金3秒']) {
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: /^高级参数\(/ })).toBeVisible();

  const before = await page.evaluate(() => (window as any).__muxiMock.projectConfig());
  await page.getByLabel('单条最短时长(秒)').fill('150');
  await page.getByRole('button', { name: '保存常用参数' }).click();
  await expect(page.getByText(/项改动未保存/)).toHaveCount(0);
  const after = await page.evaluate(() => (window as any).__muxiMock.projectConfig());
  expect(after.minTotal).toBe(150);
  expect(before.minTotal).not.toBe(150);
});

test('unsaved params still drive the estimate and pointIds carry accepted candidates', async ({ page }) => {
  await openCompose(page);
  const accepted = await acceptAllCandidates(page);
  expect(accepted).toBeGreaterThan(0);

  await page.getByRole('tab', { name: '组合编排' }).click();
  await page.getByLabel('单条最短时长(秒)').fill('160');
  await expect(page.getByText(/1 项改动未保存|项改动未保存/)).toBeVisible();
  await page.getByRole('button', { name: '立即预估' }).click();

  await expect
    .poll(async () => page.evaluate(() => (window as any).__muxiMock.estimateCalls().at(-1)?.overrides?.minTotal))
    .toBe(160);
  const ids = await page.evaluate(() => (window as any).__muxiMock.estimateCalls().at(-1)?.pointIds);
  expect(Array.isArray(ids)).toBe(true);
  expect(ids.length).toBe(accepted);
});

test('combo grid selects, reorders, and keeps only this project selection', async ({ page }) => {
  await openCompose(page);
  await expect(page.getByRole('heading', { name: '组合网格' })).toBeVisible();
  const boxes = page.getByRole('checkbox', { name: /^选择组合/ });
  await expect(boxes.first()).toBeVisible();
  await boxes.first().check();
  await expect(page.getByRole('region', { name: '组合网格' }).getByText(/已选 1 条/)).toBeVisible();
  await boxes.nth(1).check();
  await expect(page.getByRole('region', { name: '组合网格' }).getByText(/已选 2 条/)).toBeVisible();

  await page.getByRole('button', { name: '智能挑 10' }).click();
  const selected = await boxes.evaluateAll((nodes) => nodes.filter((node) => (node as HTMLInputElement).checked).length);
  expect(selected).toBeGreaterThan(0);

  // 换工程后勾选清空,不串到别的剧
  await page.getByRole('button', { name: '工程库' }).click();
  await page.getByRole('button', { name: '继续选片' }).nth(1).click();
  await page.getByRole('tab', { name: '组合编排' }).click();
  await expect(page.getByRole('region', { name: '组合网格' }).getByText(/已选 0 条/)).toBeVisible();
});
test('opening a project from the standalone library page keeps the workspace', async ({ page }) => {
  // 独立页(start.html)打开工程会整页跳到 oneclick.html;冷启动必须回填当前工程,不能显示"尚未选择工程"
  await page.goto('/start.html');
  await page.getByRole('button', { name: '继续选片' }).first().click();
  await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('尚未选择工程')).toHaveCount(0);
  await expect(page.getByRole('banner')).toContainText('剧一');
});
