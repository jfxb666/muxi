import { expect, test, type Page } from '@playwright/test';

/** 进入组合编排并确保网格里有真实预估结果 */
async function openCompose(page: Page) {
  await page.goto('/start.html');
  await page.getByRole('button', { name: '继续选片' }).first().click();
  await expect(page.getByRole('tablist', { name: '选片工作台' })).toBeVisible();
  await page.getByRole('tab', { name: '组合编排' }).click();
  await expect(page.getByRole('region', { name: '组合网格' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^选择组合/ }).first()).toBeVisible();
}

/** 打开某条组合的整片预览 */
async function previewCombo(page: Page, no = 1) {
  await page.getByRole('button', { name: `预览组合 ${no}` }).first().click();
  const region = page.getByRole('region', { name: '组合预览' });
  await expect(region).toBeVisible();
  return region;
}

test('整片预览从真实 previewResolve 组装整组时间轴并自动播放', async ({ page }) => {
  await openCompose(page);
  const region = await previewCombo(page, 1);

  // 整组时长只来自真实 segment 时长,不是假计时器
  await expect(region.getByText(/^整组 \d+(\.\d+)? 秒/)).toBeVisible();
  const video = region.locator('video');
  await expect(video).toHaveAttribute('src', /mock-/);
  // 12s→96s 跨 1→2 集:mock 按 60 秒一集真实拆段
  await expect(region.locator('ol[aria-label="播放片段"] li')).toHaveCount(2);
});

test('开场 5 秒与结尾 5 秒切换真实区间,并标出跨段', async ({ page }) => {
  await openCompose(page);
  const region = await previewCombo(page, 1);
  const head = region.getByRole('radio', { name: '开场 5 秒' });
  const tail = region.getByRole('radio', { name: '结尾 5 秒' });

  await head.check();
  await expect(region.getByText(/^5\.\d 秒窗口/)).toBeVisible();
  await tail.check();
  await expect(region.getByText(/^5\.\d 秒窗口/)).toBeVisible();
  await expect(region.getByText(/从整组末尾向前/)).toBeVisible();
});

test('跨集组合显示逐段来源,切段时可跳到第二段', async ({ page }) => {
  await openCompose(page);
  // mock 的 3 号组合跨 1→2 集
  const region = await previewCombo(page, 3);
  const items = region.locator('ol[aria-label="播放片段"] li');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('第 2 集');
  await expect(items.nth(1)).toContainText('第 3 集');
  await items.nth(1).getByRole('button', { name: /^跳到第 2 段/ }).click();
  await expect(items.nth(1)).toHaveAttribute('aria-current', 'true');
});

test('无真实媒体时如实报错,不用静态图或计时器伪装播放', async ({ page }) => {
  await page.addInitScript(() => {
    // 让 previewResolve 失败:模拟工程缺少 offsets.json
    (window as any).__muxiPreviewFail = '缺少 offsets.json，请先完成素材分析';
  });
  await openCompose(page);
  await page.getByRole('button', { name: '预览组合 1' }).first().click();
  const region = page.getByRole('region', { name: '组合预览' });
  await expect(region.getByRole('alert')).toContainText('缺少 offsets.json');
  await expect(region.locator('video')).toHaveCount(0);
});