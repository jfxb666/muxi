'use strict';

/**
 * W6.5 版本公告：GitHub release notes(body,Markdown) → 设置弹窗「更新」tab 的摘要。
 * 纯函数、零依赖:主进程 publicState 携带 releaseNotes 摘要,渲染层直读展示。
 * 规则:首个 # 标题 → title;其余非空行(含 ##/### 分节头、- 列表)为 bullets;
 * 连续空行折叠为单空行;最多保留 RELEASE_NOTES_LIMIT 条,超出记 hasMore(完整内容看 releaseUrl)。
 */

/** 摘要最大行数(不含 title):公告是摘要,完整版在 release 页 */
const RELEASE_NOTES_LIMIT = 8;

/**
 * 解析 release body。
 * @param {unknown} body GitHub release body(可能为 null/undefined/非字符串)
 * @returns {{ title: string, bullets: string[], hasMore: boolean, totalLines: number }}
 */
const parseReleaseNotes = (body) => {
  const raw = typeof body === 'string' ? body : '';
  const lines = raw.split(/\r?\n/);
  let title = '';
  /** @type {string[]} */
  const bullets = [];
  let totalLines = 0;
  let prevBlank = false;
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line.trim() === '') {
      // 空行只在已有内容后保留一条分隔,连续空行折叠
      if (bullets.length > 0 && !prevBlank) bullets.push('');
      prevBlank = true;
      continue;
    }
    prevBlank = false;
    if (!title && /^#\s+/.test(line)) {
      title = line.replace(/^#\s+/, '').trim();
      continue; // # 标题本身不进 bullets
    }
    totalLines += 1;
    bullets.push(line);
  }
  // 尾部分隔空行去掉
  while (bullets.length > 0 && bullets[bullets.length - 1] === '') bullets.pop();
  return { title, bullets, hasMore: false, totalLines };
};

/**
 * 摘要:截断到 RELEASE_NOTES_LIMIT 条 bullets。
 * @param {unknown} body
 */
const summarizeNotes = (body) => {
  const parsed = parseReleaseNotes(body);
  const bullets = parsed.bullets.slice(0, RELEASE_NOTES_LIMIT);
  // 末尾若是空行分隔,截断后去掉,避免以空行收尾
  while (bullets.length > 0 && bullets[bullets.length - 1] === '') bullets.pop();
  return {
    title: parsed.title,
    bullets,
    hasMore: parsed.bullets.length > bullets.length,
    totalLines: parsed.totalLines,
  };
};

module.exports = { parseReleaseNotes, summarizeNotes, RELEASE_NOTES_LIMIT };
