/**
 * 页间跳转：
 * - 桌面壳（Electron 单窗口）→ 派发 slicebench:navigate，由 desktop/index.tsx 的路由换页；
 * - iframe 宿主 → 走宿主 postMessage；
 * - 直接打开 HTML（含 dist 双击 file://）→ 退化为真实页内跳转。
 * 注意：window.App 在任何环境下都会挂载，transitionTo 只会 postMessage 给父窗口，
 * 因此不能只判断 window.App 是否存在，必须以「是否处于 iframe」或桌面壳标记作为判定。
 */
export function navigateTo(page: string) {
  if (typeof window === 'undefined') return;
  const pageId = page.replace(/\.html$/, '');

  if (window.__SLICE_DESKTOP__) {
    window.dispatchEvent(
      new CustomEvent('slicebench:navigate', { detail: { page: pageId } }),
    );
    return;
  }

  const inHost = window.self !== window.top;
  if (inHost && window.App && typeof window.App.transitionTo === 'function') {
    window.App.transitionTo(pageId);
    return;
  }
  window.location.assign(`${pageId}.html`);
}
