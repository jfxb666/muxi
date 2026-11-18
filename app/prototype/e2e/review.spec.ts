import { expect, test } from '@playwright/test';

/**
 * 复盘(v3.1 Task 10):所有指标要能指回真实来源。
 * 浏览器 mock 只提供测试夹具,产品桌面环境下这些数据来自真实 IPC。
 */

const MANIFEST_KEY = 'selection.v3.1.delivery';
const MANIFEST = {
  projectId: 'proj-1',
  draftName: '剧一-v3',
  draftPath: 'D:/drafts/剧一-v3',
  pointIds: ['hp_1', 'hp_2'],
  exportedAt: '2026-11-18T12:00:00.000Z',
  mode: 'both',
  combos: 2,
  hookTypes: ['hook'],
  comboIds: [1, 2],
};

const ROWS = [
  { name: '剧一-v3', spend: 60, ctr: 2, conversions: 4 },
  { name: '剧一-v3', spend: 40, ctr: 4, conversions: 6 },
  { name: '剧一-v3-副本', spend: 999, ctr: 99, conversions: 99 },
];

async function seed(page: import('@playwright/test').Page, options: { manifest?: unknown; rows?: unknown[]; usage?: unknown; perfFail?: boolean; points?: unknown[] } = {}) {
  await page.addInitScript(
    ({ key, manifest, rows, usage, perfFail, points }) => {
      // mock 的 saveState 落 localStorage('mockState:<key>')
      // 交付记录按 projectId 归档:manifest 是 { [projectId]: DeliveryManifest },不是单条记录
      if (manifest !== null) {
        const wrapped = manifest && typeof manifest === 'object' && 'projectId' in (manifest as Record<string, unknown>)
          ? { [(manifest as { projectId: string }).projectId]: manifest }
          : manifest;
        window.localStorage.setItem(`mockState:${key}`, JSON.stringify(wrapped));
      }
      if (usage) window.__muxiUsage = usage;
      // 复盘要能用当前工程:把最近打开的工程种子写成 proj-1(mock 工程库的第一个)
      window.localStorage.setItem('mockState:selection.v3.1.recent', JSON.stringify({ projectId: 'proj-1' }));
      if (perfFail) window.__muxiPerfFail = true;
      window.sessionStorage.setItem('abMockRows', JSON.stringify(rows ?? []));
      if (points) window.__muxiMockPoints = points;
    },
    { key: MANIFEST_KEY, manifest: options.manifest ?? null, rows: options.rows ?? [], usage: options.usage, perfFail: options.perfFail, points: options.points },
  );
}

test('没有投放数据与交付记录:指标全给 — 并说明原因,不画 0', async ({ page }) => {
  await seed(page);
  await page.goto('/dashboard.html');
  await expect(page.getByRole('heading', { name: '复盘', exact: true })).toBeVisible({ timeout: 20_000 });
  for (const label of ['投放消耗', '点击率', '转化数', 'AI 成本']) {
    await expect(page.locator(`[data-kpi="${label}"]`)).toContainText('—');
  }
  await expect(page.getByText('这部作品还没有成功的交付记录', { exact: false })).toBeVisible();
  await expect(page.getByText('还没有投放数据', { exact: false })).toBeVisible();
});

test('精确同名投放行计入 KPI,近似名字如实列为未关联', async ({ page }) => {
  await seed(page, { manifest: MANIFEST, rows: ROWS, usage: { ok: true, hasData: true, project: { cost: 1.5, calls: 3 }, total: { cost: 3, calls: 9 } } });
  await page.goto('/dashboard.html');
  await expect(page.getByRole('heading', { name: '复盘', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-kpi="投放消耗"]')).toContainText('¥100.00');
  await expect(page.locator('[data-kpi="点击率"]')).toContainText('2.80%');
  await expect(page.locator('[data-kpi="转化数"]')).toContainText('10');
  await expect(page.locator('[data-kpi="AI 成本"]')).toContainText('¥1.50');
  await expect(page.locator('[data-kpi="交付条数"]')).toContainText('2');
  await expect(page.getByRole('list', { name: '未计入 KPI 的投放行' })).toContainText('剧一-v3-副本');
  await expect(page.getByText('消耗加权', { exact: false })).toBeVisible();
  // 子串「剧一-v3」不能吃掉「剧一-v3-副本」的 999 消耗
  await expect(page.locator('[data-kpi="投放消耗"]')).not.toContainText('¥1099');
});

test('同名且完全相同的重复导出只算一次,并在未计入列表里说明', async ({ page }) => {
  await seed(page, {
    manifest: MANIFEST,
    rows: [
      { name: '剧一-v3', spend: 50, ctr: 1, conversions: 1 },
      { name: '剧一-v3', spend: 50, ctr: 1, conversions: 1 },
    ],
  });
  await page.goto('/dashboard.html');
  await expect(page.getByRole('heading', { name: '复盘', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-kpi="投放消耗"]')).toContainText('¥50.00');
  await expect(page.locator('[data-kpi="数据覆盖"]')).toContainText('1 / 2');
  await expect(page.getByRole('list', { name: '未计入 KPI 的投放行' })).toContainText('剧一-v3');
});

test('投放接口失败:报真实原因,指标保持 —,不把失败读成 0', async ({ page }) => {
  await seed(page, { manifest: MANIFEST, perfFail: true });
  await page.goto('/dashboard.html');
  await expect(page.getByRole('heading', { name: '复盘', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('alert')).toContainText('报表文件损坏');
  await expect(page.locator('[data-kpi="投放消耗"]')).toContainText('—');
});

test('钩子投放排行只列本次交付用到的候选点,消耗显示 — 而不估算', async ({ page }) => {
  await seed(page, {
    manifest: MANIFEST,
    rows: ROWS,
    points: [
      { point_id: 'hp_1', type: 'hook', score: 92 },
      { point_id: 'hp_2', type: 'highlight', score: 71 },
      { point_id: 'hp_3', type: 'hook', score: 88 },
    ],
  });
  await page.goto('/dashboard.html');
  await expect(page.getByRole('heading', { name: '复盘', exact: true })).toBeVisible({ timeout: 20_000 });
  const ranking = page.getByRole('list', { name: '钩子投放排行' });
  await expect(ranking.locator('[data-rank-item]')).toHaveCount(2);
  await expect(ranking).not.toContainText('hp_3');
  await expect(ranking).toContainText('投放消耗 —');
  await expect(page.getByText('模型自评', { exact: false })).toBeVisible();
});