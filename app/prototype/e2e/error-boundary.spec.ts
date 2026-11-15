/**
 * W6.3 E2E · 错误边界与自愈(桌面壳单文档内驱动)。
 * 让渲染层真实抛错(mock 桥 projectList 返回坏数据 → 列表渲染期崩)→
 * ErrorBoundary 兜底出友好恢复页(crash-fallback):
 * - 错误归类 + 工程数据不丢文案;
 * - 「重新加载」整壳自愈回项目库,工程数据(重载后 mock 桥重新给 5 行)完好;
 * - 「导出诊断包」走 desktop:diagnosticsExport。
 * 验收:人为抛错后可恢复,工程数据完好。
 */
import { test, expect, type Page } from '@playwright/test';

/** 让项目库下一次读取抛渲染期错误(projects 非数组 → projects.map 崩) */
const injectRenderCrash = async (page: Page) => {
  await page.evaluate(() => {
    const bridge = window.desktop as unknown as { projectList: () => Promise<unknown> };
    bridge.projectList = async () => ({ currentId: null, projects: null });
    const refresh = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('刷新'));
    (refresh as HTMLButtonElement | undefined)?.click();
  });
};

test.describe('错误边界与自愈 · 渲染崩溃恢复', () => {
  test('渲染期抛错 → 恢复页兜底 → 一键重载回项目库,工程数据完好', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20000 });

    // 崩溃前的工程数据(5 行剧名)
    const beforeTitles = await page.locator('[data-testid="project-row"]').allTextContents();

    // 人为制造渲染期崩溃
    await injectRenderCrash(page);

    // 恢复页兜底:文案 + 重载 + 诊断包按钮
    const fallback = page.getByTestId('crash-fallback');
    await expect(fallback).toBeVisible({ timeout: 10000 });
    await expect(fallback).toContainText('工程数据没有丢');
    await expect(page.getByTestId('crash-reload')).toBeVisible();
    await expect(page.getByTestId('crash-export-diagnostics')).toBeVisible();

    // 一键重载:整壳自愈回项目库(重载后 mock 桥恢复原始 projectList),工程数据原样
    await page.getByTestId('crash-reload').click();
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20000 });
    const afterTitles = await page.locator('[data-testid="project-row"]').allTextContents();
    expect(afterTitles).toEqual(beforeTitles);
    await expect(page.getByTestId('crash-fallback')).toHaveCount(0);
  });

  test('恢复页导出诊断包:桥返回 ok + 路径,结果可见', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20000 });
    await injectRenderCrash(page);
    const fallback = page.getByTestId('crash-fallback');
    await expect(fallback).toBeVisible({ timeout: 10000 });

    await page.getByTestId('crash-export-diagnostics').click();
    await expect(page.getByTestId('crash-export-result')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('crash-export-result')).toContainText('已导出');
  });

  test('产线错误归类:渲染期拿到产线 stage 错误对象 → 恢复页按产线口径提示', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20000 });
    // projectList 回一个「带产线特征的坏数据」:projects 为带 stage 的 Proxy 抛错不可行;
    // 直接让 setProjects 拿到产线错误对象形状的 projects(数组被换成非数组会崩),
    // 这里换一条更直接的路:projectList 返回 {projects: 带自毁 getter 的数组},
    // 渲染期读取时抛出带 stage 的产线错误 → ErrorBoundary 归类 pipeline。
    await page.evaluate(() => {
      const bridge = window.desktop as unknown as { projectList: () => Promise<unknown> };
      bridge.projectList = async () => ({
        currentId: null,
        projects: new Proxy([], {
          get(target, prop) {
            if (prop === 'length' || prop === 'map' || typeof prop === 'symbol') {
              throw Object.assign(new Error('产线未写出 result.json(注入)'), { stage: 'draft' });
            }
            return Reflect.get(target, prop);
          },
        }),
      });
      const refresh = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('刷新'));
      (refresh as HTMLButtonElement | undefined)?.click();
    });
    const fallback = page.getByTestId('crash-fallback');
    await expect(fallback).toBeVisible({ timeout: 10000 });
    await expect(fallback).toContainText('产线流程出了问题');
    await expect(fallback).toContainText('产线未写出 result.json(注入)');
  });
});
