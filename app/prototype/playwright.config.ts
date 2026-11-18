/**
 * W6.1 Playwright E2E 配置：四条关键路径（启动/新建工程/打点撤销/导出配置）。
 * - 走 dev server（webServer 起 rspack dev,端口 3111 避让本机常驻 3010/3000）；
 * - 浏览器预览环境无桌面桥：页面自带的 install-browser-mock() 会装 mock 桥
 *   （5 个演示工程 + analysisRun/pipelineRun 时序 + showConfirm 自动确认）；
 * - 断言关键交互与可见文案，不依赖真实主进程。
 */
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT) || 3111;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: `npx tsx node_modules/@rspack/cli/bin/rspack serve --port ${PORT}`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      RSPACK_DEV_PORT: String(PORT),
      ELECTRON_DEV: '1',
    },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], channel: process.env.PLAYWRIGHT_CHANNEL || undefined } },
  ],
});
