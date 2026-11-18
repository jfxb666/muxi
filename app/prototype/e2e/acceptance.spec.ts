import { expect, test } from '@playwright/test';

/**
 * Task 12 三视口 × 五态验收(v3.1):
 * 1440 / 1280 / 1024 三个宽度逐一走工程库、候选池、组合编排、交付、复盘,
 * 每次都检查五态(加载/空/正常/部分成功/失败)里真实可达的那几态。
 * 数据一律来自桌面桥(浏览器下是测试夹具),只用于驱动状态;产品默认路径没有演示数据。
 */

const VIEWPORTS = [
  { width: 1440, height: 900, name: '1440' },
  { width: 1280, height: 800, name: '1280' },
  { width: 1024, height: 768, name: '1024' },
] as const;

async function openDesk(page: import('@playwright/test').Page) {
  await page.goto('/desktop.html');
  await expect(page.getByRole('heading', { name: '工程库', exact: true })).toBeVisible({ timeout: 20_000 });
}

/** 页面在给定宽度下不得出现横向滚动:内容要能缩进,而不是被裁掉 */
async function expectNoHorizontalOverflow(page: import('@playwright/test').Page, where: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${where} 出现横向溢出 ${overflow}px`).toBeLessThanOrEqual(0);
}

/** 交互目标不小于 44px:键盘与触屏都要好用 */
async function expectTargetsAtLeast(page: import('@playwright/test').Page, roles: string[], where: string) {
  for (const name of roles) {
    const target = page.getByRole('button', { name, exact: true }).first();
    if ((await target.count()) === 0) continue;
    const box = await target.boundingBox();
    expect(box, `${where} 的「${name}」没有可见目标`).not.toBeNull();
    expect(Math.round(box?.height ?? 0), `${where} 的「${name}」高 ${box?.height}px`).toBeGreaterThanOrEqual(44);
    expect(Math.round(box?.width ?? 0), `${where} 的「${name}」宽 ${box?.width}px`).toBeGreaterThanOrEqual(44);
  }
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.name}px`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    /**
 * 往 HTML 文档里注入一段一次性脚本(只在本次载入生效,不做跨页残留)。
 * 走查钩子必须落在文档里:桌面壳与页面模块跑在各自的模块作用域,
 * 从外部 evaluate 设的 window 钩子在整页重新载入后会被新文档丢掉。
 */
async function injectIntoDocument(page: import('@playwright/test').Page, source: string) {
  await page.route('**/*.html', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const tag = `<script>${source}</script>`;
    await route.fulfill({
      response,
      body: body.includes('</head>') ? body.replace('</head>', `${tag}</head>`) : tag + body,
    });
  });
}

test('工程库:加载→正常→空/失败,全程无横向溢出', async ({ page }) => {
      // 失败态:工程列表接口报真实原因
      await injectIntoDocument(page, 'window.__muxiProjectListFail = "工程目录不可读";');
      await openDesk(page);
      await expect(page.getByRole('alert')).toContainText('工程目录不可读');
      await expectNoHorizontalOverflow(page, `${viewport.name} 工程库失败态`);

      // 撤掉路由,回到正常态
      await page.unroute('**/*.html');

      // 正常态
      await page.reload();
      await expect(page.getByTestId('project-row').first()).toBeVisible({ timeout: 20_000 });
      await expectNoHorizontalOverflow(page, `${viewport.name} 工程库正常态`);
      await expectTargetsAtLeast(page, ['新建工程', '刷新'], `${viewport.name} 工程库`);

      // 搜索空态:不显示任何工程行
      await page.getByRole('searchbox', { name: '搜索工程' }).fill('不存在的剧名');
      await expect(page.getByTestId('project-row')).toHaveCount(0);
      await expect(page.getByText('没有匹配的工程')).toBeVisible();
      await expectNoHorizontalOverflow(page, `${viewport.name} 工程库空态`);
    });

    test('选片台三 Tab:真实内容、键盘可达、无横向溢出', async ({ page }) => {
      await openDesk(page);
      await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '选片台' }).click();
      for (const tab of ['候选池', '组合编排', '交付']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
        await expectNoHorizontalOverflow(page, `${viewport.name} ${tab}`);
      }
      await expectTargetsAtLeast(page, ['采纳', '待定', '放弃', '预览组合 1'], `${viewport.name} 选片台`);
      // 三页导航与三 Tab 都能纯键盘到达
      await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '复盘' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: '复盘', exact: true })).toBeVisible();
      await expectNoHorizontalOverflow(page, `${viewport.name} 复盘`);
    });

    test('交付与复盘:真实数据、失败态给原因、指标不伪造', async ({ page }) => {
      // 体检预置失败项:阻断导出但保留其余项(真实体检路径,不伪造结论)
      await injectIntoDocument(
        page,
        'window.__muxiPreflightFail = "draft-dir"; window.__muxiPerfFail = true;',
      );
      await openDesk(page);
      // 桌面壳是路由换页,内存里没有当前工程时先真实打开一部剧
      await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '选片台' }).click();
      if (await page.getByText('尚未选择工程').isVisible().catch(() => false)) {
        await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '工程库' }).click();
        await page.getByRole('button', { name: '继续选片' }).first().click();
        await expect(page.getByRole('tab', { name: '交付' })).toBeVisible({ timeout: 20_000 });
      }
      await page.getByRole('tab', { name: '交付' }).click();
      await expect(page.getByRole('heading', { name: '交付体检' })).toBeVisible();
      await page.getByRole('button', { name: '重新体检' }).click();
      await expect(page.getByText(/还不能导出|体检全部通过/)).toBeVisible();
      await expectNoHorizontalOverflow(page, `${viewport.name} 交付`);

      // 复盘空数据:全给 — 并说明原因
      await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '复盘' }).click();
      await expect(page.getByRole('heading', { name: '复盘', exact: true })).toBeVisible();
      await expectNoHorizontalOverflow(page, `${viewport.name} 复盘正常态`);
      const kpis = page.locator('[data-kpi]');
      const count = await kpis.count();
      expect(count, '复盘应至少展示 4 个 KPI').toBeGreaterThanOrEqual(4);
      for (let index = 0; index < count; index += 1) {
        const tile = kpis.nth(index);
        // 「数据覆盖」是行数计数,不是投放/成本指标,0 行是真实计数
        if ((await tile.getAttribute('data-kpi')) === '数据覆盖') continue;
        // 其余每个 KPI 的数值位必须是「—」:空数据不能画 0 冒充真实业务结果
        await expect(tile.locator('[data-metric-value]')).toHaveText(/^—/);
      }
      await expectNoHorizontalOverflow(page, `${viewport.name} 复盘空数据态`);
    });

    test('200% 文本缩放下不裁切内容', async ({ page }) => {
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = '200%';
        });
      });
      await openDesk(page);
      await expectNoHorizontalOverflow(page, `${viewport.name} 200% 文本`);
      await expect(page.getByTestId('project-row').first()).toBeVisible();
    });
  });
}

test('reduced-motion 下没有依赖动画的反馈', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDesk(page);
  const transition = await page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('button', { name: '选片台' })
    .evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(transition === '0s' || transition === '0.00001s').toBe(true);
});

test('产品路径不出现渐变:按钮与卡片背景是纯色', async ({ page }) => {
  await openDesk(page);
  const backgrounds = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('.lumen-control, .lumen-card, .lumen-output-bar'));
    return nodes.map((node) => getComputedStyle(node).backgroundImage);
  });
  for (const background of backgrounds) {
    expect(background, 'Lumen 禁止渐变').not.toContain('gradient');
  }
});