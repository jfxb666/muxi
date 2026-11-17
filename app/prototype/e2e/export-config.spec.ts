/**
 * W6.1 E2E · 关键路径 4:导出配置(桌面壳单文档内驱动)。
 * 打开剧一 → 步骤 5 导出(经步骤 4 组合) → 导出方式/黄金3秒/作品名命名 token →
 * 命名预览与梯队摘要按选择实时变化,勾选后可一键生成。
 */
import { test, expect, type Page } from '@playwright/test';

/** 打开桌面壳并进入剧一步骤 5 导出(经步骤 4 组合的「去导出」门禁) */
const openExportStage = async (page: Page) => {
  await page.goto('/desktop.html');
  await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
  await page.locator('[data-testid="project-row"]').first().getByRole('button').nth(1).click();
  // 行动按钮「识别」直达②;回步骤 1 素材网格
  await expect(page.getByTestId('recognize-step')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('workflow-stepsbar').getByRole('button', { name: '素材' }).click();
  await expect(page.getByTestId('material-loaded')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: '进入第 1 集高光预览' }).click();
  // 有打点后页脚按钮 → 步骤 4 组合 → 「去导出」→ 步骤 5
  const toCompose = page.getByRole('button', { name: '用这版打点去组合' });
  await expect(toCompose).toBeEnabled({ timeout: 15_000 });
  await toCompose.click();
  await expect(page.getByTestId('compose-grid')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: '去导出' }).click();
  await expect(page.getByTestId('export-panel')).toBeVisible({ timeout: 15_000 });
};

test.describe('导出配置', () => {
  test('导出方式切换与黄金3秒开关文案联动', async ({ page }) => {
    await openExportStage(page);

    // 默认剪映草稿
    await expect(page.getByTestId('export-mode-draft')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('明文草稿落本地草稿库', { exact: false })).toBeVisible();

    await page.getByTestId('export-mode-mp4').click();
    await expect(page.getByTestId('export-mode-mp4')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('export-mode-draft')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('本地 ffmpeg 逐条渲染 MP4', { exact: false })).toBeVisible();

    await page.getByTestId('export-mode-both').click();
    await expect(page.getByText('草稿 + MP4 双产出', { exact: false })).toBeVisible();

    // 黄金3秒重剪默认开,切关后 aria-pressed 跟随
    await expect(page.getByTestId('export-golden-on')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('export-golden-off').click();
    await expect(page.getByTestId('export-golden-off')).toHaveAttribute('aria-pressed', 'true');
  });

  test('作品名 + 命名 token → 命名预览实时渲染', async ({ page }) => {
    await openExportStage(page);

    const nameInput = page.getByTestId('export-name-input');
    const previews = page.getByTestId('naming-previews');

    // 空作品名回落工程名「剧一」
    await expect(previews).toContainText('剧一.draft');

    // 模板 token:预览按条内序号渲染成 01/02/03
    await nameInput.fill('王牌向导{序号}');
    await expect(previews).toContainText('王牌向导01.draft');

    // 追加日期 token:输入保留模板原文,预览渲染日期
    await page.getByTestId('naming-token-日期').click();
    await expect(nameInput).toHaveValue('王牌向导{序号}{日期}');
    await expect(previews).toContainText('2026');
    await expect(previews).toContainText('.draft');

    // 去重开关可勾选(样例同底名,开启后不再重复警示)
    await page.getByTestId('export-name-dedupe').check();
    await expect(page.getByTestId('export-name-dedupe')).toBeChecked();
  });

  test('梯队摘要与生成条就绪(勾选后可生成)', async ({ page }) => {
    // v5:全选在步骤④组合页完成,「去导出」进⑤后再断言摘要与生成条
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    await page.locator('[data-testid="project-row"]').first().getByRole('button').nth(1).click();
    await expect(page.getByTestId('recognize-step')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('workflow-stepsbar').getByRole('button', { name: '素材' }).click();
    await expect(page.getByTestId('material-loaded')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '进入第 1 集高光预览' }).click();
    const toCompose = page.getByRole('button', { name: '用这版打点去组合' });
    await expect(toCompose).toBeEnabled({ timeout: 15_000 });
    await toCompose.click();
    await expect(page.getByTestId('compose-grid')).toBeVisible({ timeout: 15_000 });

    // 全选 3 条组合 → 梯队徽章计数出现(摘要收纳进「合成摘要」折叠组,展开后可见)
    await page.getByTestId('compose-select-all').check();
    await expect(page.getByTestId('compose-summary-surge')).toContainText('1');
    await page.getByRole('button', { name: '去导出' }).click();
    await expect(page.getByTestId('export-panel')).toBeVisible({ timeout: 15_000 });
    await page.locator('[data-testid="export-group-digest"] summary').click();
    await expect(page.getByTestId('export-tier-digest')).toBeVisible();
    await expect(page.getByTestId('batch-summary')).toContainText('3');

    // 勾选后生成按钮可用
    const start = page.getByTestId('generate-start');
    await expect(start).toBeEnabled();
    await expect(start).toContainText('合成并导出草稿');

    // 生成走 mock pipeline(秒回)→ 成功结果卡
    await start.click();
    await expect(page.getByTestId('generate-result')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('generate-result')).toContainText('已生成');
  });
});
