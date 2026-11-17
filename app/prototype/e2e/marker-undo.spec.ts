/**
 * W6.1 E2E · 关键路径 3:打点撤销(桌面壳单文档内驱动)。
 * 打开剧一 → 阶段 2 时间轴 → 右键删除一个打点(计数 -1 + toast「已删除 1 个打点」)
 * → 点「撤销」恢复该点(计数还原);连续删两点后撤销额度用尽,按钮回禁用态。
 */
import { test, expect, type Page } from '@playwright/test';

/** 打开桌面壳并进入剧一步骤 3 高光(种子 3 个点都在第 1 集) */
const openMarkerStage = async (page: Page) => {
  await page.goto('/desktop.html');
  // Splash 播完 + 项目库列表渲染
  await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
  await page.locator('[data-testid="project-row"]').first().getByRole('button').nth(1).click();
  // 行动按钮「识别」直达②;回步骤 1 素材网格再进分集卡
  await expect(page.getByTestId('recognize-step')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('workflow-stepsbar').getByRole('button', { name: '素材' }).click();
  await expect(page.getByTestId('material-loaded')).toBeVisible({ timeout: 15_000 });
  // 分集卡 → 步骤 3 高光
  await page.getByRole('button', { name: '进入第 1 集高光预览' }).click();
  await expect(page.getByTestId('marker-timeline')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('marker-track')).toBeVisible();
};

test.describe('打点撤销', () => {
  test('右键删除打点 → 撤销恢复', async ({ page }) => {
    await openMarkerStage(page);

    const markers = page
      .getByTestId('marker-track')
      .locator('[data-testid="marker-highlight"], [data-testid="marker-hook"]');
    const countBadge = page.locator('[data-testid="marker-timeline-root"]').getByText('个打点', { exact: false }).first();
    // 种子:第 1 集 3 个点
    await expect(markers).toHaveCount(3);
    await expect(countBadge).toContainText('3');

    // 撤销按钮初始不可用(无改动)
    const undoBtn = page.getByTestId('marker-undo');
    await expect(undoBtn).toBeDisabled();

    // 右键第一个高光点删除 → 计数 -1 + toast
    await page.getByTestId('marker-highlight').first().click({ button: 'right' });
    await expect(markers).toHaveCount(2);
    await expect(countBadge).toContainText('2');
    await expect(page.getByText('已删除 1 个打点', { exact: true })).toBeVisible();
    await expect(undoBtn).toBeEnabled();

    // 撤销 → 点恢复
    await undoBtn.click();
    await expect(markers).toHaveCount(3);
    await expect(countBadge).toContainText('3');
  });

  test('连续删除两个点后只撤销一次,剩一个仍删除', async ({ page }) => {
    await openMarkerStage(page);
    const markers = page.locator('[data-testid="marker-highlight"], [data-testid="marker-hook"]');
    await expect(markers).toHaveCount(3);

    await page.getByTestId('marker-highlight').first().click({ button: 'right' });
    await page.getByTestId('marker-hook').first().click({ button: 'right' });
    await expect(markers).toHaveCount(1);

    await page.getByTestId('marker-undo').click();
    await expect(markers).toHaveCount(2);

    // 第二次撤销:撤销 async 落库后按钮回禁用态,提示语挂在 title 上
    const undoBtn = page.getByTestId('marker-undo');
    await undoBtn.click();
    await expect(markers).toHaveCount(3);
    await expect(undoBtn).toBeDisabled();
    await expect(undoBtn).toHaveAttribute('title', '没有可撤销的打点操作');
  });
});
