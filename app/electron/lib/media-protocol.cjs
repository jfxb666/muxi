'use strict';

/**
 * media:// 自定义协议的纯逻辑层(不 import electron,main.cjs 负责接线)。
 *
 * 背景与威胁模型
 * --------------
 * dev 渲染层跑在 http://localhost:3000,`<video src="file:///D/...">` 会被 webSecurity 拦截;
 * 方案是主进程注册 privileged scheme `media://`,handler 校验白名单后回源 file://。
 * 渲染层代码等于「第三方页面代码」,一旦被注入,主进程就是最后一道防线:
 * 所有 media:// 请求与 desktop:media-url IPC 都必须过 isAllowedMediaPath 白名单
 * (materialRoot / endingRoot / lastWorkDir / draftOutput 四个配置根),
 * 任何路径拼接都不得绕过该校验——防的是「渲染层被注入后任意读盘」。
 *
 * media:// URL 契约(与 main.cjs handler 的 decodeMediaUrl 对应,勿单方面改动)
 * --------------
 * - buildMediaUrl(absPath) → `media:///` + 各段 encodeURIComponent 后用 `/` 连接:
 *     `C:\素材\ep 01.mp4` → `media:///C%3A/%E7%B4%A0%E6%9D%90/ep%2001.mp4`
 * - 盘符段整体编码(`:` → `%3A`),冒号后的层级结构原样保留;posix 绝对路径的根 `/`
 *   由 `media:///` 的第三个斜杠承担(首段空段丢弃)。
 * - decodeMediaUrl(url) 为严格逆:剥掉 `media:///`,按 `/` split + decodeURIComponent 重组;
 *   首段整体匹配 `X:` → 判定 Windows 路径,用 `\` 重组;否则视为 posix 绝对路径补根 `/`。
 *   Chromium 会把 path 里的 `%3A` 规范化回 `:`(RFC 3986 path 组件允许 `:`),
 *   decode 对 `%3A` 与 `:` 两种形态都成立(见测试)。
 * - 文件名里的 `? # %` 都被 encodeURIComponent 编码,URL 里裸出现即非法。
 *
 * 已知限制(安全方向,宁拒不放)
 * --------------
 * 输入「尽力解码一次」:真实路径里恰有字面 `%XX` 段(如目录叫 `A%20B`)时会被解成
 * `A B` 指向别处 → 白名单拒绝或拒绝服务,不会导致越权读取。
 */

const fs = require('node:fs');
const path = require('node:path');

const MEDIA_URL_PREFIX = 'media:///';

/** <video> 常见容器 → Content-Type;未列出的一律 application/octet-stream */
const CONTENT_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.wmv': 'video/x-ms-wmv',
  '.flv': 'video/x-flv',
  '.ts': 'video/mp2t',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
};

/**
 * 尽力解码 URI 编码:解码失败(裸 % 不构成合法转义,如 `100%素材`)按原文返回,不抛。
 * 注意调用方契约:输入可能已经是解码过的真实路径(桌面 IPC),也可能是编码过的
 * media:// 路径——统一「最多解一次」,字面 %XX 文件名的 double-decode 见文件头已知限制。
 */
const decodeEncodedPath = (p) => {
  if (typeof p !== 'string') return '';
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
};

/** 解码后的路径是否仍含 `..` 段(显式穿越,合法输入不该出现) */
const hasDotDotSegment = (decodedPath) =>
  String(decodedPath)
    .split(/[\\/]+/)
    .some((segment) => segment === '..');

/** 提取 Windows 盘符(统一小写);posix 路径返回空串 */
const driveOf = (p) => {
  const match = /^([A-Za-z]:)/.exec(String(p));
  return match ? match[1].toLowerCase() : '';
};

/**
 * 归一化:解码 URI 编码 → path.resolve → 小写盘符统一 → fs.realpathSync 尽力解析。
 * realpath 失败(路径不存在)就保留 lexical 结果,绝不抛。
 * 空串 / 非字符串 / resolve 失败 → 返回空串(由 isAllowedMediaPath 拒绝)。
 */
const normalizeMediaPath = (p) => {
  const decoded = decodeEncodedPath(p);
  if (!decoded.trim()) return '';
  let resolved;
  try {
    resolved = path.resolve(decoded.trim());
  } catch {
    return '';
  }
  let real = resolved;
  try {
    real = fs.realpathSync(resolved);
  } catch {
    // ENOENT 等路径不存在:保留 lexical 结果(尽力解析,不失败)
  }
  // Windows 盘符统一小写(NTFS / Win32 API 不区分大小写);realpath 之后折叠,两个分支口径一致
  return real.replace(/^([A-Za-z]:)/, (m) => m.toLowerCase());
};

/**
 * 白名单校验(唯一安全边界):
 * roots 各自归一化后,absPath 必须 === 某 root,或以其 + 路径分隔符为前缀。
 * 显式拒绝:空 roots / 空路径 / 解码后仍含 `..` 段 / 盘符与所有 root 不同 / 前缀不命中。
 * 返回 {ok:true, normalized} 或 {ok:false, reason}:
 *   reason ∈ 'empty-roots' | 'empty-path' | 'traversal' | 'drive-mismatch' | 'outside-roots'
 */
const isAllowedMediaPath = (absPath, roots) => {
  const rootList = (Array.isArray(roots) ? roots : [])
    .filter((root) => typeof root === 'string' && root.trim())
    .map((root) => normalizeMediaPath(root))
    .filter(Boolean);
  if (rootList.length === 0) {
    return { ok: false, reason: 'empty-roots' };
  }

  if (typeof absPath !== 'string' || !absPath.trim()) {
    return { ok: false, reason: 'empty-path' };
  }

  // 显式拒绝 `..` 穿越:即使 resolve 会把 `..` 折叠到 root 外(前缀检查也能兜住),
  // 合法输入(主进程给出的绝对路径拼接)不该出现 `..`,直接拒绝并给出明确 reason。
  const decoded = decodeEncodedPath(absPath);
  if (hasDotDotSegment(decoded)) {
    return { ok: false, reason: 'traversal' };
  }

  const normalized = normalizeMediaPath(absPath);
  if (!normalized) {
    return { ok: false, reason: 'empty-path' };
  }

  const absDrive = driveOf(normalized);
  const rootDrives = rootList.map((root) => driveOf(root)).filter(Boolean);
  if (absDrive && rootDrives.length > 0 && !rootDrives.includes(absDrive)) {
    return { ok: false, reason: 'drive-mismatch' };
  }

  // 前缀必须命中「root + 分隔符」或与 root 全等,天然防 `C:\material-evil` 冒充 `C:\material`;
  // win32 上整体不区分大小写比较,posix 保持大小写敏感(区分大小写文件系统上不放宽)。
  const fold = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const foldedPath = fold(normalized);
  for (const root of rootList) {
    const foldedRoot = fold(root);
    if (foldedPath === foldedRoot || foldedPath.startsWith(foldedRoot + path.sep)) {
      return { ok: true, normalized };
    }
  }
  return { ok: false, reason: 'outside-roots' };
};

/** 见文件头「media:// URL 契约」。空串 / 非字符串 → 空串 */
const buildMediaUrl = (absPath) => {
  if (typeof absPath !== 'string' || !absPath.trim()) return '';
  const segments = absPath.split(/[\\/]/);
  if (segments.length > 0 && segments[0] === '') {
    // posix 绝对路径的根 `/`:由 media:/// 的第三个斜杠承担
    segments.shift();
  }
  return MEDIA_URL_PREFIX + segments.map((segment) => encodeURIComponent(segment)).join('/');
};

/** buildMediaUrl 的严格逆,见文件头契约。非本协议 / 空路径 / 解不开 → 空串 */
const decodeMediaUrl = (url) => {
  if (typeof url !== 'string' || !url.startsWith(MEDIA_URL_PREFIX)) return '';
  const raw = url.slice(MEDIA_URL_PREFIX.length);
  const segments = [];
  for (const segment of raw.split('/')) {
    try {
      segments.push(decodeURIComponent(segment));
    } catch {
      return ''; // 非法百分号序列(如 %FF):宁可拒绝
    }
  }
  if (segments.length === 0 || segments.every((segment) => segment === '')) return '';
  if (/^[A-Za-z]:$/.test(segments[0])) {
    return segments.join('\\'); // Windows 契约:首段盘符 → 反斜杠重组
  }
  return `/${segments.join('/')}`; // posix 契约:补回根斜杠
};

/** 按扩展名推断 Content-Type(大小写不敏感);未知 → application/octet-stream */
const guessContentTypeFromPath = (p) =>
  CONTENT_TYPES[path.extname(String(p || '')).toLowerCase()] || 'application/octet-stream';

module.exports = {
  MEDIA_URL_PREFIX,
  normalizeMediaPath,
  isAllowedMediaPath,
  buildMediaUrl,
  decodeMediaUrl,
  guessContentTypeFromPath,
  /** 内部件,仅供测试断言(与 envcheck.cjs 的 _internals 同一口径) */
  _internals: { decodeEncodedPath, hasDotDotSegment, driveOf },
};
