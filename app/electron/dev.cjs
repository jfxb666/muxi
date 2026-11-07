'use strict';

/**
 * 一条命令起开发版：pnpm electron:dev
 * 1) 若 3000 端口没有 dev server，就先起 rspack serve（不自动开浏览器）
 * 2) 等 desktop.html 可访问后再拉起 Electron 窗口
 * 3) 关窗口时一并收掉 dev server
 */

const http = require('node:http');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const PORT = 3000;
const PAGE_URL = `http://localhost:${PORT}/desktop.html`;
const electronPath = require('electron');

const isWin = process.platform === 'win32';
const pnpmBin = isWin ? 'pnpm.cmd' : 'pnpm';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const probeHttp = (url) =>
  new Promise((resolve) => {
    const request = http.get(url, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.on('error', () => resolve(false));
    request.setTimeout(2000, () => {
      request.destroy();
      resolve(false);
    });
  });

const probePortOpen = () =>
  new Promise((resolve) => {
    const request = http.get(`http://localhost:${PORT}/`, (response) => {
      response.resume();
      resolve(true);
    });
    request.on('error', () => resolve(false));
    request.setTimeout(2000, () => {
      request.destroy();
      resolve(false);
    });
  });

let devServer = null;

const killDevServer = () => {
  if (!devServer || devServer.killed) return;
  if (isWin) {
    spawnSync('taskkill', ['/pid', String(devServer.pid), '/T', '/F'], { windowsHide: true });
  } else {
    devServer.kill('SIGTERM');
  }
  devServer = null;
};

const waitForPage = async () => {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (await probeHttp(PAGE_URL)) return true;
    await sleep(1200);
  }
  return false;
};

(async () => {
  const portBusy = await probePortOpen();

  if (!portBusy) {
    console.log('[electron:dev] 启动 rspack dev server …');
    devServer = spawn(pnpmBin, ['--filter', 'prototype', 'dev'], {
      cwd: ROOT,
      env: { ...process.env, ELECTRON_DEV: '1' },
      // Windows 上 pnpm.cmd 必须经 shell 才能被 spawn
      shell: isWin,
      stdio: 'inherit',
    });
    devServer.on('exit', (code) => {
      devServer = null;
      if (code !== 0) console.error(`[electron:dev] dev server 退出，code=${code}`);
    });
  } else {
    console.log('[electron:dev] 复用已在运行的 dev server');
  }

  if (!(await waitForPage())) {
    console.error(
      '[electron:dev] 等不到 ' +
        PAGE_URL +
        '\n' +
        '若 3000 端口被旧版 dev server 占用（改动 rspack.config.ts 后旧进程不包含 desktop.html），' +
        '请先停掉旧进程再重跑 pnpm electron:dev。',
    );
    killDevServer();
    process.exit(1);
  }

  console.log('[electron:dev] 打开桌面窗口 …');
  const electron = spawn(electronPath, ['.', ...process.argv.slice(2)], {
    cwd: ROOT,
    env: { ...process.env, ELECTRON_START_URL: PAGE_URL },
    stdio: 'inherit',
  });

  electron.on('exit', (code) => {
    killDevServer();
    process.exit(code || 0);
  });
})().catch((error) => {
  console.error('[electron:dev] 启动失败:', error);
  killDevServer();
  process.exit(1);
});
