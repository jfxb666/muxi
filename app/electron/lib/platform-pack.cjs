'use strict';

/**
 * W4.1 平台适配出包:三平台规格表 + 组合校验 + 标题/话题模板 + 出包目录/meta。
 * 纯逻辑模块,不依赖 electron;文件落盘由 pipeline-routes 的 IPC 处理器负责。
 * 约束:不抛错——校验失败返回 {ok:false, suggestions},让 UI 给出可执行修正建议。
 */

/**
 * 平台规格(竖屏短剧,2026 主流口径):
 * - aspect 9:16;ratio 用于宽高比容差校验;
 * - maxDurationSec:抖音 60 / 快手 120 / 视频号 60;
 * - maxTitleLen:发布标题字数上限(含话题),超限模板会自动收敛。
 */
const PLATFORM_SPECS = {
  douyin: { label: '抖音', aspect: '9:16', ratio: 9 / 16, maxDurationSec: 60, maxTitleLen: 55 },
  kuaishou: { label: '快手', aspect: '9:16', ratio: 9 / 16, maxDurationSec: 120, maxTitleLen: 20 },
  channels: { label: '视频号', aspect: '9:16', ratio: 9 / 16, maxDurationSec: 60, maxTitleLen: 16 },
};

/** 钩子类型 → 标题钩子短语(与前端 HookType 枚举同域;未知类型回落悬念) */
const HOOK_PHRASE = {
  conflict: '这段太气人了',
  reversal: '结局万万没想到',
  suspense: '你猜到结局了吗',
  emotion: '看哭了',
  spectacle: '这画面绝了',
};

/** 通用话题标签(短剧投放常用);平台差异后续在 topics 里细分 */
const BASE_TOPICS = ['短剧', '精彩片段'];

const clampInt = (value, fallback = 0) => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? n : fallback;
};

/** 组合时长(秒):endMs/startMs 缺失或倒挂按 0 计,交给校验给建议 */
const comboDurationSec = (combo) => {
  const start = clampInt(combo?.startMs, 0);
  const end = clampInt(combo?.endMs, 0);
  return Math.max(0, Math.round((end - start) / 1000));
};

/**
 * 宽高比校验:与 9:16 的偏差超过 2% 判为比例不符(给裁切/补边建议)。
 * 分辨率未知(width/height 缺)→ 只提醒不判失败(分辨率探测是增强项,不是闸门)。
 */
const ratioSuggestion = (resolution) => {
  if (!resolution || !resolution.width || !resolution.height) {
    return { ok: true, suggestion: null };
  }
  const actual = resolution.width / resolution.height;
  const target = PLATFORM_SPECS['douyin'].ratio; // 9:16 同一目标
  if (Math.abs(actual - target) / target <= 0.02) return { ok: true, suggestion: null };
  const portrait = actual < 1;
  return {
    ok: false,
    suggestion: portrait
      ? `画面比例 ${resolution.width}x${resolution.height} 不是 9:16,建议按 9:16 裁切两侧黑边或补边后再出包`
      : `画面是横屏 ${resolution.width}x${resolution.height},竖屏平台要求 9:16,建议裁切成竖屏(上下补虚化或裁中段)再出包`,
  };
};

/**
 * 平台规格校验:时长/比例/平台合法性。
 * 返回 {ok, suggestions[]}——ok=false 时 suggestions 是给用户的修正建议(人话)。
 */
const validateForPlatform = (combo, platform, resolution) => {
  const suggestions = [];
  const spec = PLATFORM_SPECS[platform];
  if (!spec) {
    return { ok: false, suggestions: [`未知平台「${platform}」,请在 抖音/快手/视频号 中选择`] };
  }
  const durationSec = comboDurationSec(combo);
  if (durationSec > spec.maxDurationSec) {
    suggestions.push(`本条 ${durationSec}s 超过${spec.label}上限 ${spec.maxDurationSec}s,建议截断到 ${spec.maxDurationSec}s 或拆成两条`);
  }
  const ratio = ratioSuggestion(resolution);
  if (ratio.suggestion) suggestions.push(ratio.suggestion);
  return { ok: suggestions.length === 0, suggestions };
};

/**
 * 标题模板:变量 = 剧名/序号/钩子类型短语/集数区间;尾部带话题标签。
 * 超平台上限自动收敛:先保话题(#短剧 系列不裁),再截正文名。
 */
const buildPackTitle = (combo, { platform, projectName }) => {
  const spec = PLATFORM_SPECS[platform] ?? PLATFORM_SPECS.douyin;
  const phrase = HOOK_PHRASE[combo?.hookType] ?? HOOK_PHRASE.suspense;
  const name = String(projectName || '短剧').trim() || '短剧';
  const no = clampInt(combo?.no, 1);
  const topics = BASE_TOPICS.map((t) => `#${t}`);
  const topicText = topics.join(' ');
  const body = `${name}·${phrase} ${no}`;
  // 先整句,超限再裁 body(话题保留)
  const full = `${body} ${topicText}`;
  if (full.length <= spec.maxTitleLen) return full;
  const room = spec.maxTitleLen - topicText.length - 1;
  const clipped = room > 0 ? body.slice(0, room).trimEnd() : name.slice(0, Math.max(1, spec.maxTitleLen - topicText.length - 1));
  return `${clipped} ${topicText}`.slice(0, spec.maxTitleLen).trimEnd();
};

/** 话题标签列表(独立于标题,meta 里结构化携带) */
const buildPackTopics = (combo, projectName) => {
  const name = String(projectName || '').trim();
  const topics = [...BASE_TOPICS];
  if (name) topics.unshift(name);
  return topics;
};

/** 出包子目录名:<两位序号>_E<区间>_<剧名>(非法字符收敛为 -) */
const packDirName = (combo, projectName) => {
  const no = String(clampInt(combo?.no, 1)).padStart(2, '0');
  const start = clampInt(combo?.startEpisode, 1);
  const end = clampInt(combo?.endEpisode, start) || start;
  const range = start === end ? `E${start}` : `E${start}-E${end}`;
  const safeName = String(projectName || '短剧').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || '短剧';
  return `${no}_${range}_${safeName}`;
};

/**
 * 出包条目 meta(随包落盘 meta.json 的结构):
 * 校验结果、标题、话题、时长、分辨率、原始组合号——投放平台核对用。
 */
const buildPackMeta = (combo, { platform, projectName, width, height }) => {
  const spec = PLATFORM_SPECS[platform] ?? PLATFORM_SPECS.douyin;
  const validation = validateForPlatform(combo, platform, width && height ? { width, height } : null);
  return {
    platform,
    platformLabel: spec.label,
    aspect: spec.aspect,
    comboNo: clampInt(combo?.no, 0),
    durationSec: comboDurationSec(combo),
    resolution: width && height ? `${width}x${height}` : null,
    title: buildPackTitle(combo, { platform, projectName }),
    topics: buildPackTopics(combo, projectName),
    episodeRange: { start: clampInt(combo?.startEpisode, 1), end: clampInt(combo?.endEpisode, clampInt(combo?.startEpisode, 1)) },
    valid: validation.ok,
    suggestions: validation.suggestions,
  };
};

module.exports = {
  PLATFORM_SPECS,
  HOOK_PHRASE,
  validateForPlatform,
  buildPackTitle,
  buildPackTopics,
  buildPackMeta,
  packDirName,
  comboDurationSec,
};
