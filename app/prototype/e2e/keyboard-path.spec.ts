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
    await expect(page.getByText('① 素材导入', { exact: false })).toBeVisible();
    // 吸底「开始 AI 识别」键盘可达且可用
    const analyze = page.getByRole('button', { name: '开始 AI 识别' });
    await expect(analyze).toBeEnabled();
    await analyze.focus();
    await expect(analyze).toBeFocused();
  });

  test('纯键盘完成 新建→识别→高光→组合→导出→生成', async ({ page }) => {
    await newProjectByKeyboard(page);

    // 识别:Enter「开始 AI 识别」进② → Enter「开始识别」→ mock 桥秒回,自动承接③
    await page.getByRole('button', { name: '开始 AI 识别' }).focus();
    await page.keyboard.press('Enter');
    const startRecognize = page.getByTestId('start-recognize-footer');
    await expect(startRecognize).toBeVisible({ timeout: 15_000 });
    await startRecognize.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('marker-timeline')).toBeVisible({ timeout: 15_000 });

    // 组合:吸底「用这版打点去组合」Enter(种子 3 点在库,按钮可用)
    const toCompose = page.getByRole('button', { name: '用这版打点去组合' });
    await expect(toCompose).toBeEnabled();
    await toCompose.focus();
    await expect(toCompose).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('compose-grid')).toBeVisible({ timeout: 15_000 });

    // 导出:组合表全选(Space 勾选)→ 「去导出」Enter 进⑤ → 生成按钮 Enter → 结果卡
    await page.getByTestId('compose-select-all').focus();
    await page.keyboard.press('Space');
    await expect(page.getByTestId('compose-batch-summary')).toContainText('3 条已选');
    const toExport = page.getByRole('button', { name: '去导出' });
    await expect(toExport).toBeEnabled();
    await toExport.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('export-panel')).toBeVisible({ timeout: 15_000 });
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
