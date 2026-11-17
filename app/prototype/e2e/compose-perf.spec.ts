/**
 * W6.2 E2E · 性能加固:200+ 组合行虚拟滚动(桌面壳单文档内驱动)。
 * sessionStorage.mockSeedCombos 预置 240 条组合 → 表格只渲染视口窗口(行数远小于总数)
 * → 滚到底第 240 行可见 → 滚动全程主线程无长任务 → 勾选/全选在虚拟窗口下仍准确。
 * 验收:200 行组合网格滚动不掉帧(肉眼 + Profiler 抽查;E2E 以主线程长任务计数 + 窗口行数
 * 上界代替帧间隔预算——无 GPU 合成器的 SwiftShader 下帧间隔被软件光栅化支配,不可信)。
 */
import { test, expect, type Page } from '@playwright/test';
import { VIRTUAL_ROW_HEIGHT } from '../src/utils/virtual-list';

/** 组合条数:超过 VIRTUAL_THRESHOLD(60)的大表 */
const TOTAL = 240;

/** 预置 240 条组合(交替集/类型/分数,覆盖梯队三档与跨集区间) */
const seedCombos = () => {
  const combos = [];
  for (let i = 1; i <= TOTAL; i += 1) {
    const startEpisode = (i % 2) + 1;
    combos.push({
      no: i,
      startMs: 12_000 + (i % 40) * 3_000,
      endMs: 96_000 + (i % 40) * 3_000,
      startEpisode,
      endEpisode: startEpisode,
      openType: i % 2 === 0 ? 'conflict' : 'suspense',
      endType: i % 3 === 0 ? 'hook' : 'highlight',
      endHookScore: 90 - (i % 40),
      endingHook: i % 3 === 0 ? 'hook' : 'highlight_fallback',
      goldenOpen: i % 4 === 0,
    });
  }
  return combos;
};

/** 打开桌面壳 → 剧一 → 步骤 4 组合(组合表挂载) */
const openComposeStage = async (page: Page) => {
  await page.goto('/desktop.html');
  await page.evaluate((rows) => {
    window.__muxiSeedCombos = rows; window.sessionStorage.setItem('mockSeedCombos', JSON.stringify(rows));
  }, seedCombos());
  await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
  await page.locator('[data-testid="project-row"]').first().getByRole('button').nth(1).click();
  // 行动按钮「识别」直达②;回步骤 1 素材网格
  await expect(page.getByTestId('recognize-step')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('workflow-stepsbar').getByRole('button', { name: '素材' }).click();
  await expect(page.getByTestId('material-loaded')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: '进入第 1 集高光预览' }).click();
  const toCompose = page.getByRole('button', { name: '用这版打点去组合' });
  await expect(toCompose).toBeEnabled({ timeout: 15_000 });
  await toCompose.click();
  await expect(page.getByTestId('compose-grid')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('240 条组合', { exact: false })).toBeVisible();
};

test.describe('组合表虚拟滚动 · 200+ 行性能', () => {
  test('只渲染视口窗口:行数远小于总数,滚动到底第 240 行可见', async ({ page }) => {
    await openComposeStage(page);

    // 虚拟化生效:DOM 内 compose-card 行数远小于 240(视口 + overscan)
    const domRows = await page.locator('[data-testid^="compose-card-"]').count();
    expect(domRows).toBeGreaterThan(0);
    expect(domRows).toBeLessThan(60);

    // 滚到第 120 行(0 基 119)上方:窗口起点 = floor(scrollTop/行高) − overscan,
    // 用虚拟行高换算滚动位置,保证 #120 落在渲染窗口内(scrollHeight/2 会恰好卡在窗口边界外)
    await page.getByTestId('compose-table').evaluate((el, rowTop) => {
      el.scrollTop = rowTop;
    }, 119 * VIRTUAL_ROW_HEIGHT);
    await expect(page.getByTestId('compose-card-120')).toBeVisible();

    await page.getByTestId('compose-table').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(page.getByTestId('compose-card-240')).toBeVisible();
    // 表底可见时,首行 #1 已滚出窗口(DOM 中不存在,撑高由 spacer 承担)
    await expect(page.getByTestId('compose-card-1')).toHaveCount(0);
  });

  test('滚动全程不掉帧:虚拟窗口提交零长任务,滚动后行可见', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await openComposeStage(page);

    // 8 步滚动全表:① PerformanceObserver 统计主线程长任务(>50ms 阻塞,标准掉帧判据);
    // ② RAF 回调体脚本耗时(近似窗口提交成本)。E2E 跑在无 GPU 的 SwiftShader 下,帧间隔被
    // 软件光栅化 + backdrop-filter 玻璃面板 + .u-breath 动画支配(单帧 50-80ms),与虚拟化
    // JS 成本无关;故以「零长任务 + 提交耗时中位数」判定不掉帧,而非帧间隔。
    const result = await page.evaluate(async () => {
      const longTasks: number[] = [];
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) longTasks.push(entry.duration);
      });
      observer.observe({ entryTypes: ['longtask'] });
      const table = document.querySelector('[data-testid="compose-table"]') as HTMLDivElement;
      const jsCosts: number[] = [];
      for (let step = 1; step <= 8; step += 1) {
        table.scrollTop = (table.scrollHeight * step) / 8;
        await new Promise((resolve) => {
          requestAnimationFrame((ts) => {
            jsCosts.push(performance.now() - ts);
            resolve(null);
          });
        });
      }
      observer.disconnect();
      return { longTasks, jsCosts };
    });
    // 主线程零长任务(实测 0 个);RAF 提交耗时中位数 < 50ms(实测多数 1.7-22ms)
    expect(result.longTasks).toEqual([]);
    const sorted = [...result.jsCosts].sort((a, b) => a - b);
    const median = (sorted[3] + sorted[4]) / 2;
    expect(median).toBeLessThan(50);
    expect(errors).toEqual([]);

    // 滚动后窗口仍在渲染:第 8 步已到表底,末行在窗口内
    await expect(page.getByTestId('compose-card-240')).toBeVisible();
  });

  test('虚拟窗口下勾选仍准确:滚到底勾选末行,全选计数正确', async ({ page }) => {
    await openComposeStage(page);
    await page.getByTestId('compose-table').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(page.getByTestId('compose-card-240')).toBeVisible();

    // 勾选可见的末行
    await page.getByTestId('compose-check-240').check();
    await expect(page.getByTestId('compose-check-240')).toBeChecked();
    await expect(page.getByTestId('compose-batch-summary')).toContainText('1 条已选');

    // 全选:摘要计数 = 240(虚拟滚动不影响全量勾选)
    await page.getByTestId('compose-select-all').check();
    await expect(page.getByTestId('compose-batch-summary')).toContainText('240 条已选');
    await expect(page.getByTestId('compose-summary-surge')).toBeVisible();
  });

  test('搜索过滤后行集骤减,滚动位置归零且窗口正确', async ({ page }) => {
    await openComposeStage(page);
    // 滚到底再搜索:行集骤减后回到顶部,不出现空窗
    await page.getByTestId('compose-table').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.getByTestId('compose-search').fill('#12');
    await expect(page.getByTestId('compose-card-12')).toBeVisible();
    // 搜索词命中行集缩小,但仍在虚拟渲染
    const domRows = await page.locator('[data-testid^="compose-card-"]').count();
    expect(domRows).toBeLessThan(60);
  });
});
