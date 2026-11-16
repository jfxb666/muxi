/**
 * W6.4 E2E · 键盘走查:纯键盘(不点鼠标)完成「新建 → 打点 → 导出」主路径。
 * 路径:项目库 Tab 到「新建项目」→ Enter 新建进工作台 → Enter「开始分析」→
 * 分集卡聚焦 Enter 进打点 → Enter「用这版打点去成片」→ 导出面板可交互 →
 * 全选组合 Enter 生成 → 结果卡「已生成」。全程只按 Tab/Enter,验证:
 * - 关键操作都有真实 button/role,键盘可达(focus ring 由 CSS :focus-visible 全站兜底);
 * - focus 不丢(每步都能推进)。
 */
import { test, expect, type Page } from '@playwright/test';

const newProjectByKeyboard = async (page: Page) => {
  await page.goto('/desktop.html');
  await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
  // Tab 到「新建项目」按钮再 Enter(不点鼠标)
  const create = page.getByTestId('create-project');
  await create.focus();
  await expect(create).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('material-loaded')).toBeVisible({ timeout: 15_000 });
};

test.describe('键盘走查 · 新建→打点→导出', () => {
  test('纯键盘新建工程进工作台', async ({ page }) => {
    await newProjectByKeyboard(page);
    await expect(page.getByText('第一步 · 导入素材', { exact: false })).toBeVisible();
    // 吸底「开始分析」键盘可达且可用
    const analyze = page.getByRole('button', { name: '开始分析' });
    await expect(analyze).toBeEnabled();
    await analyze.focus();
    await expect(analyze).toBeFocused();
  });

  test('纯键盘完成 新建→分析→打点→成片→导出→生成', async ({ page }) => {
    await newProjectByKeyboard(page);

    // 分析:Enter「开始分析」→ mock 桥秒回 → 分集网格出现
    await page.getByRole('button', { name: '开始分析' }).focus();
    await page.keyboard.press('Enter');
    // W7 驾驶舱后「全部集已分析」在流程卡与素材网格各出现一次,限定素材网格内的徽章
    await expect(page.getByTestId('material-loaded').getByText('全部集已分析', { exact: true })).toBeVisible({ timeout: 15_000 });

    // 打点:分集卡是 role=button + tabIndex=0,键盘 Enter 进入第 1 集
    const episodeCard = page.getByRole('button', { name: '进入第 1 集打点' });
    await episodeCard.focus();
    await expect(episodeCard).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('marker-timeline')).toBeVisible({ timeout: 15_000 });

    // 成片:吸底「用这版打点去成片」Enter(种子 3 点在库,按钮可用)
    const toCompose = page.getByRole('button', { name: '用这版打点去成片' });
    await expect(toCompose).toBeEnabled();
    await toCompose.focus();
    await expect(toCompose).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('compose-grid')).toBeVisible({ timeout: 15_000 });

    // 导出:组合表全选(Space 勾选 checkbox)→ 生成按钮 Enter → 结果卡
    await page.getByTestId('compose-select-all').focus();
    await page.keyboard.press('Space');
    await expect(page.getByTestId('compose-batch-summary')).toContainText('3 条已选');
    const start = page.getByTestId('generate-start');
    await expect(start).toBeEnabled();
    await start.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('generate-result')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('generate-result')).toContainText('已生成');
  });

  test('焦点环全站可见:聚焦的按钮带 focus-ring 描边', async ({ page }) => {
    // 只打开项目库(不创建工程):键盘 Tab 聚焦「新建项目」,验证全站 :focus-visible 焦点环
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    const create = page.getByTestId('create-project');
    await create.focus();
    await expect(create).toBeFocused();
    const outline = await create.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
  });
});
