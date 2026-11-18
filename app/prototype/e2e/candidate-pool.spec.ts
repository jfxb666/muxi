import { expect, test, type Page } from '@playwright/test';

const seedPoints = [
  { point_id: 'low', episode: 1, sub_index: 0, start_ms: 1000, end_ms: 5000, type: 'hook', score: 0.91, confidence: 0.42, description: '低置信度反转', tag: '反转', assigned_narration: '他竟是董事长', narration_candidates: [] },
  { point_id: 'high', episode: 2, sub_index: 0, start_ms: 2000, end_ms: 8000, type: 'highlight', score: 0.88, confidence: 0.93, description: '第二集高光', tag: '揭晓', assigned_narration: '另一句旁白', narration_candidates: [] },
  { point_id: 'visual', episode: 3, sub_index: 0, start_ms: 1000, end_ms: 4000, type: 'highlight', score: 0.72, description: '纯画面高光', tag: '动作', assigned_narration: '', narration_candidates: [] },
];

async function openPool(page: Page) {
  await page.addInitScript((points) => {
    sessionStorage.setItem('mockCurrentId', 'demo-01');
    sessionStorage.setItem('mockSeedPoints', JSON.stringify(points));
  }, seedPoints);
  await page.goto('/desktop.html');
  await page.getByRole('button', { name: '继续选片' }).first().click();
  await expect(page.getByRole('heading', { name: '候选池', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-point-id="low"]')).toBeVisible();
}

test('candidate decisions, filters, search, review editing, and six-second undo use real bridge state', async ({ page }) => {
  await openPool(page);
  await expect(page.locator('[data-point-id="low"]')).toContainText('建议抽查');
  await expect(page.locator('[data-point-id="low"]')).toContainText('42%');

  await page.getByRole('button', { name: '采纳候选 low', exact: true }).click();
  await expect(page.getByRole('button', { name: '采纳候选 low', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '采纳候选 low', exact: true }).click();
  await expect(page.getByRole('button', { name: '待定候选 low', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '采纳候选 low', exact: true }).click();
  await page.getByRole('button', { name: '采纳候选 high', exact: true }).click();
  await page.getByRole('button', { name: /^已采纳 2$/ }).click();
  await expect(page.locator('[data-point-id]')).toHaveCount(2);
  await expect(page.locator('[data-point-id="visual"]')).toHaveCount(0);

  await page.getByRole('button', { name: /^全部 3$/ }).click();
  await page.getByLabel('搜索候选').fill('第2集');
  await expect(page.locator('[data-point-id]')).toHaveCount(1);
  await expect(page.locator('[data-point-id="high"]')).toBeVisible();
  await page.getByLabel('搜索候选').fill('');

  await page.locator('[data-point-id="low"]').getByRole('button', { name: '展开抽查时间轴' }).click();
  const editor = page.getByRole('region', { name: 'low 抽查时间轴' });
  await editor.getByLabel('高光说明').fill('已核实的反转');
  await editor.getByRole('button', { name: '保存修改' }).click();
  await expect(page.locator('[data-point-id="low"]')).toContainText('已核实的反转');

  await editor.getByRole('button', { name: '删除候选点' }).click();
  await expect(page.locator('[data-point-id="low"]')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: '6 秒内撤销' })).toBeVisible();
  await page.getByRole('button', { name: '撤销删除' }).click();
  await expect(page.locator('[data-point-id="low"]')).toBeVisible();
});

test('failed point save rolls back the optimistic edit and exposes the real error', async ({ page }) => {
  await openPool(page);
  await page.evaluate(() => {
    const bridge = window.desktop as unknown as { aiPointsUpsert: (point: unknown) => Promise<unknown> };
    bridge.aiPointsUpsert = async () => ({ ok: false, points: [], error: '测试保存失败' });
  });
  await page.locator('[data-point-id="low"]').getByRole('button', { name: '展开抽查时间轴' }).click();
  const editor = page.getByRole('region', { name: 'low 抽查时间轴' });
  await editor.getByLabel('高光说明').fill('不应保留的修改');
  await editor.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '测试保存失败' })).toBeVisible();
  await expect(page.locator('[data-point-id="low"]')).toContainText('低置信度反转');
  await expect(page.locator('[data-point-id="low"]')).not.toContainText('不应保留的修改');
});
