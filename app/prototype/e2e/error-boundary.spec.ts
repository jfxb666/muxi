/**
 * 错误边界与自愈(v3.1):桌面壳内真实抛错 → 恢复页兜底 → 一键重载回工程库。
 * 只断言真实行为:错误文案、诊断包导出、重载后工程数据与崩溃前一致。
 */
import { test, expect, type Page } from '@playwright/test';

/** 让工程库下一次读取抛渲染期错误(projects 非数组 → projects.map 崩) */
const injectRenderCrash = async (page: Page) => {
  await page.evaluate(() => {
    const bridge = window.desktop as unknown as { projectList: () => Promise<unknown> };
    bridge.projectList = async () => ({ currentId: null, projects: null });
    const refresh = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('刷新'));
    (refresh as HTMLButtonElement | undefined)?.click();
  });
};

test.describe('错误边界与自愈 · 渲染崩溃恢复', () => {
  test('渲染期抛错 → 恢复页兜底 → 一键重载回工程库,工程数据完好', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    const beforeTitles = await page.locator('[data-testid="project-row"]').allTextContents();

    await injectRenderCrash(page);

    const fallback = page.getByTestId('crash-fallback');
    await expect(fallback).toBeVisible({ timeout: 10_000 });
    await expect(fallback).toContainText('工程数据没有丢');
    await expect(page.getByTestId('crash-reload')).toBeVisible();
    await expect(page.getByTestId('crash-export-diagnostics')).toBeVisible();

    await page.getByTestId('crash-reload').click();
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    expect(await page.locator('[data-testid="project-row"]').allTextContents()).toEqual(beforeTitles);
    await expect(page.getByTestId('crash-fallback')).toHaveCount(0);
  });

  test('恢复页导出诊断包:桥返回 ok + 路径,结果可见', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
    await injectRenderCrash(page);
    await expect(page.getByTestId('crash-fallback')).toBeVisible({ timeout: 10_000 });

    await page.getByTestId('crash-export-diagnostics').click();
    await expect(page.getByTestId('crash-export-result')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('crash-export-result')).toContainText('已导出');
  });

  test('产线错误归类:渲染期拿到产线 stage 错误对象 → 恢复页按产线口径提示', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.getByTestId('project-row')).toHaveCount(5, { timeout: 20_000 });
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
    await expect(fallback).toBeVisible({ timeout: 10_000 });
    await expect(fallback).toContainText('产线流程出了问题');
    await expect(fallback).toContainText('产线未写出 result.json(注入)');
  });
});
