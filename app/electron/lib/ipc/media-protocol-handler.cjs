'use strict';

const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { decodeMediaUrl, isAllowedMediaPath, guessContentTypeFromPath } = require('../media-protocol.cjs');

/**
 * media:// 协议 handler(须在 app.ready 后调用;URL 契约见 lib/media-protocol.cjs 文件头)。
 * 每个请求都重新过白名单——roots 从 config 实时取,改配置不用重启。
 * 白名单是安全边界:decodeMediaUrl 拿回的路径必须经 isAllowedMediaPath,才允许回源 file://。
 * @param {{
 *   protocol: Pick<import('electron').Protocol, 'handle'>,
 *   net: Pick<import('electron').Net, 'fetch'>,
 *   getConfig: () => any,
 *   collectMediaRoots: (config: any) => string[],
 * }} deps
 */
const registerMediaProtocol = ({ protocol, net, getConfig, collectMediaRoots }) => {
  protocol.handle('media', async (request) => {
    // 1) media:/// URL → 绝对路径;2) 白名单校验(唯一安全边界)
    const check = isAllowedMediaPath(decodeMediaUrl(request.url), collectMediaRoots(getConfig()));
    if (!check.ok) return new Response('Forbidden', { status: 403 });
    // 3) 回源 file://。fs.realpathSync.native 解析真实大小写与 junction,利于 Chromium 精确命中;
    //    不可用或文件刚被删就退回 normalized 路径,让 net.fetch 自然失败 → 兜底 404。
    let response;
    try {
      let realPath = check.normalized;
      if (fs.realpathSync.native) {
        try { realPath = fs.realpathSync.native(check.normalized); } catch { /* 交给 net.fetch 失败 */ }
      }
      response = await net.fetch(pathToFileURL(realPath).toString());
    } catch {
      return new Response('Not Found', { status: 404 });
    }
    // 4) 透传 body/状态码,按扩展名补 Content-Type(未知 → application/octet-stream)
    const headers = new Headers(response.headers);
    headers.set('Content-Type', guessContentTypeFromPath(check.normalized));
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  });
};

module.exports = { registerMediaProtocol };
