'use strict';

/**
 * 参数中心（Single Source of Truth）。
 *
 * 一份 schema 定义全部可调参数，三处消费：
 *   1. 设置面板按 group/type 自动渲染控件，不再手写几十个 input
 *   2. validateSpec 从这里取默认值做范围校验（contract.cjs 不再各写一份常量）
 *   3. 主进程生成 spec.json / project.json 时按 target 映射（Python 不再各写 DEFAULTS）
 *
 * 纯 CommonJS、不依赖 electron，可直接 node --test。
 */

const GROUPS = ['工程', '素材', 'AI 分析', '组合策略', '成片', '视觉增强', '高级'];

/**
 * 每项：key / group / label / type / default / min / max / step / unit /
 *       options / advanced / target / hint / risk
 * target 为写入 spec.json 的字段名；null 表示仅由 Python project.json 消费。
 */
const PARAM_SCHEMA = [
  // ---- 工程 ----
  { key: 'language', group: '工程', label: '素材语言', type: 'enum', default: 'auto',
    options: [{ value: 'auto', label: '自动识别' }, { value: 'zh-CN', label: '中文' }, { value: 'en', label: '英文' }],
    target: null, hint: '自动识别按台词中文字与拉丁字符比例判定' },
  { key: 'orientation', group: '工程', label: '输出画幅', type: 'enum', default: 'follow',
    options: [{ value: 'follow', label: '跟随素材' }, { value: 'portrait', label: '竖屏 9:16' }, { value: 'landscape', label: '横屏 16:9' }, { value: 'square', label: '方形 1:1' }],
    target: 'orientation', hint: '输出与素材画幅不符时，成片按所选比例居中裁切（不改画质、不重编码）；默认跟随素材' },

  // ---- 素材 ----
  { key: 'endingSegmentCount', group: '素材', label: '片尾分段数', type: 'number', default: 6, min: 2, max: 12, step: 1,
    target: 'endingSegmentCount' },
  { key: 'ocrFps', group: '素材', label: 'OCR 抽帧率', type: 'number', default: 2, min: 1, max: 8, step: 1, unit: 'fps',
    advanced: true, target: 'ocrFps' },
  { key: 'crop', group: '素材', label: '字幕识别区', type: 'string', default: '',
    advanced: true, target: 'crop', hint: '留空自动按素材分辨率定位字幕带；w:h:x:y 仅影响识别区域，不改画布' },
  { key: 'headTemplate', group: '素材', label: '片头模板', type: 'string', default: '',
    target: 'head_template', hint: '每条成片开头整段加入；留空不使用。从模板库选择或导入自己的视频' },
  { key: 'tailTemplate', group: '素材', label: '片尾模板', type: 'string', default: '',
    target: 'tail_template', hint: '加在每条成片最末尾（分段片尾之后）；留空不使用' },
  { key: 'headTemplates', group: '素材', label: '片头模板配比', type: 'string[]', default: [],
    target: 'head_templates', hint: '多选模板按出片顺序轮换；重复同一模板即调配比；留空则只用上方单选模板' },
  { key: 'tailTemplates', group: '素材', label: '片尾模板配比', type: 'string[]', default: [],
    target: 'tail_templates', hint: '多选模板按出片顺序轮换；重复同一模板即调配比；留空则只用上方单选模板' },

  // ---- AI 分析 ----
  { key: 'llmEnabled', group: 'AI 分析', label: '启用 AI 语义分析', type: 'boolean', default: true,
    target: 'llmEnabled', hint: '关闭后退回机制级均匀铺条，并在结果中如实标注「未使用 LLM」' },
  { key: 'llmProvider', group: 'AI 分析', label: '模型接入方式', type: 'enum', default: 'api',
    options: [{ value: 'api', label: '大模型 API' }, { value: 'ollama', label: '本地 Ollama' }],
    target: 'llmProvider' },
  { key: 'llmBaseUrl', group: 'AI 分析', label: '接口地址', type: 'string', default: 'https://api.openai.com/v1',
    target: 'llmBaseUrl', hint: 'OpenAI 兼容端点；Ollama 填 http://127.0.0.1:11434/v1' },
  { key: 'llmModel', group: 'AI 分析', label: '模型名', type: 'string', default: '',
    target: 'llmModel' },
  { key: 'llmTimeoutMs', group: 'AI 分析', label: '单次超时', type: 'number', default: 600000, min: 30000, max: 1800000, step: 10000, unit: 'ms',
    advanced: true, target: 'llmTimeoutMs' },
  { key: 'llmBatchEpisodes', group: 'AI 分析', label: '每批集数', type: 'number', default: 8, min: 1, max: 20, step: 1,
    advanced: true, target: 'llmBatchEpisodes' },
  { key: 'withNarration', group: 'AI 分析', label: '生成高光旁白', type: 'boolean', default: true,
    target: 'withNarration' },
  { key: 'narrationStyle', group: 'AI 分析', label: '旁白风格', type: 'enum', default: '悬念版',
    options: [{ value: '悬念版', label: '悬念版' }, { value: '爽感版', label: '爽感版' }, { value: '吐槽版', label: '吐槽版' }],
    target: 'narrationStyle' },
  { key: 'narrationCandidates', group: 'AI 分析', label: '每点候选句数', type: 'number', default: 3, min: 1, max: 6, step: 1,
    target: 'narrationCandidates' },
  { key: 'customHighlightAspects', group: 'AI 分析', label: '自定义高光策略', type: 'string', default: '',
    target: 'customHighlightAspects', hint: '自然语言，例：只找打脸逆袭与身份揭露' },
  { key: 'customHookAspects', group: 'AI 分析', label: '自定义钩子策略', type: 'string', default: '',
    target: 'customHookAspects', hint: '自然语言，例：优先真相将揭、话没说完' },

  // ---- 组合策略 ----
  { key: 'preferMode', group: '组合策略', label: '偏好', type: 'enum', default: 'rich',
    options: [{ value: 'rich', label: '丰富度优先' }, { value: 'count', label: '数量优先' }],
    target: 'preferMode' },
  { key: 'headRangeEpisodes', group: '组合策略', label: '前 N 集范围', type: 'number', default: 20, min: 1, max: 500, step: 1,
    target: 'headRangeEpisodes', hint: '只约束片头起点落在前 N 集，结尾全剧自由' },
  { key: 'headSharePct', group: '组合策略', label: '前 N 集开头占比', type: 'number', default: 70, min: 0, max: 100, step: 5, unit: '%',
    target: 'headSharePct' },
  { key: 'openPerHead', group: '组合策略', label: '每个开头产出', type: 'number', default: 2, min: 1, max: 10, step: 1, unit: '条',
    target: 'openPerHead' },
  { key: 'endMatch', group: '组合策略', label: '结尾方式', type: 'enum', default: 'smart',
    options: [{ value: 'smart', label: '智能组合' }, { value: 'nearest', label: '就近钩子' }],
    target: 'endMatch' },
  { key: 'avoidSimilar', group: '组合策略', label: '规避相似', type: 'boolean', default: true,
    target: 'avoidSimilar' },
  { key: 'firstEpisodeExtra', group: '组合策略', label: '第一集额外组合', type: 'number', default: 3, min: 0, max: 20, step: 1, unit: '条',
    target: 'firstEpisodeExtra' },

  // ---- 成片 ----
  // W5.1 爆款结构库:题材进参数中心,combo_planner 按 genre 接结构库偏置;auto=不偏置
  { key: 'genre', group: '成片', label: '题材结构', type: 'enum', default: 'auto',
    options: [
      { value: 'auto', label: '不指定' },
      { value: '逆袭', label: '逆袭' },
      { value: '赘婿', label: '赘婿' },
      { value: '甜宠', label: '甜宠' },
      { value: '复仇', label: '复仇' },
    ],
    target: 'genre', hint: '按题材给钩子/卡点结构建议,并在组合排序时优先贴合题材的结尾钩子;不指定保持通用策略' },
  { key: 'quantityMode', group: '成片', label: '生成数量', type: 'enum', default: 'custom',
    options: [{ value: 'max', label: '最大数量' }, { value: 'custom', label: '指定数量' }],
    target: 'quantityMode' },
  { key: 'customQuantity', group: '成片', label: '指定条数', type: 'number', default: 20, min: 1, max: 500, step: 1, unit: '条',
    target: 'timelineCount', hint: '超过可用组合时自动夹到上限并提示，不硬凑' },
  { key: 'minTotal', group: '成片', label: '最短时长', type: 'number', default: 120, min: 0, max: 600, step: 10, unit: '秒',
    slider: true, target: 'minTotal', hint: '拉拽条 0–10 分钟；常用 2–8 分钟' },
  { key: 'maxTotal', group: '成片', label: '最长时长', type: 'number', default: 300, min: 0, max: 600, step: 10, unit: '秒',
    slider: true, target: 'maxTotal', hint: '拉拽条 0–10 分钟；常用 2–8 分钟' },
  // MP4 直出(本轮新功能):默认只出剪映草稿;开 MP4 后 ffmpeg 本地渲染,草稿照常交付
  { key: 'renderMp4', group: '成片', label: 'MP4 直出', type: 'boolean', default: false,
    target: 'renderMp4', hint: '开启后除剪映草稿外,本地 ffmpeg 逐条渲染 MP4(无字幕干净画面);渲染失败不影响草稿' },
  { key: 'mp4OutDir', group: '成片', label: 'MP4 输出目录', type: 'string', default: '',
    target: 'mp4OutDir', hint: '留空 = 草稿库同级 mp4/ 目录' },
  // W2.6 黄金 3 秒重剪:默认开;组合开头改由钩子点起剪(前置冲突画面),开头 3s 叠剧名+悬念问句
  { key: 'goldenCut', group: '成片', label: '黄金3秒重剪', type: 'boolean', default: true,
    target: null, hint: '开启后成片前 3 秒为钩子画面+标题(剧名/悬念问句);关闭恢复原切法' },

  // ---- 视觉增强（默认全关；开启会偏离草稿结构铁律）----
  { key: 'videoSpeed', group: '视觉增强', label: '轻随机变速', type: 'enum', default: 'none',
    options: [{ value: 'none', label: '关' }, { value: 'random', label: '每条成片 0.99~1.03 随机微调（规避相似）' }],
    target: 'video_speed', risk: '开启后每条成片时长有 ±3% 内浮动；片尾与模板不受影响' },
  { key: 'endFreeze', group: '视觉增强', label: '结尾定格', type: 'boolean', default: false,
    target: 'endFreeze', risk: '开启会偏离草稿结构铁律' },
  { key: 'frontSticker', group: '视觉增强', label: '前贴', type: 'enum', default: 'none',
    options: [{ value: 'none', label: '无' }, { value: 'custom', label: '自定义' }, { value: 'ai', label: 'AI 高光前贴' }],
    target: 'frontSticker', risk: '开启会偏离草稿结构铁律' },
  { key: 'narrationToDraft', group: '视觉增强', label: '旁白写入草稿文本层', type: 'boolean', default: false,
    target: 'narrationToDraft', risk: '开启后草稿会多 1 段开头文本层，需同步放宽 text_tracks==0 断言' },

  // ---- 高级 ----
  { key: 'maxOverlapPct', group: '高级', label: '最大重叠率', type: 'number', default: 65, min: 0, max: 99, step: 1, unit: '%',
    advanced: true, target: 'maxOverlapPct' },
  { key: 'endPad', group: '高级', label: '句尾静音', type: 'number', default: 0.35, min: 0.35, max: 2, step: 0.05, unit: '秒',
    advanced: true, target: 'endPad', hint: '硬约束下限 0.35s，不得再小' },
  { key: 'startLead', group: '高级', label: '起点提前量', type: 'number', default: 0.04, min: 0.001, max: 0.05, step: 0.001, unit: '秒',
    advanced: true, target: 'startLead' },
  { key: 'maxValidateRounds', group: '高级', label: '终审最大轮次', type: 'number', default: 3, min: 1, max: 10, step: 1,
    advanced: true, target: 'maxValidateRounds' },
];

const SCHEMA_BY_KEY = new Map(PARAM_SCHEMA.map((p) => [p.key, p]));

/** 由 schema 派生的默认配置（扁平 {key: default}） */
const DEFAULTS = Object.freeze(
  Object.fromEntries(PARAM_SCHEMA.map((p) => [p.key, p.default])),
);

/** 三套预设：整组参数一键切换 */
const PRESETS = Object.freeze({
  default: {},
  count: {
    preferMode: 'count', quantityMode: 'max', openPerHead: 1,
    headSharePct: 50, avoidSimilar: false, firstEpisodeExtra: 0,
  },
  rich: {
    preferMode: 'rich', quantityMode: 'custom', openPerHead: 2,
    headSharePct: 70, avoidSimilar: true, firstEpisodeExtra: 3,
  },
});

function clampNumber(value, item) {
  let n = Number(value);
  if (!Number.isFinite(n)) return item.default;
  if (typeof item.min === 'number') n = Math.max(item.min, n);
  if (typeof item.max === 'number') n = Math.min(item.max, n);
  if (item.step === 1) n = Math.round(n);
  return n;
}

/**
 * 归一化单个值：类型校验 + 范围夹取 + enum 白名单。非法值一律回落默认，不抛异常。
 */
function normalizeValue(key, value) {
  const item = SCHEMA_BY_KEY.get(key);
  if (!item) return undefined;
  if (value === undefined || value === null) return item.default;
  switch (item.type) {
    case 'number': return clampNumber(value, item);
    case 'boolean': return typeof value === 'boolean' ? value : value === 'true' || value === 1;
    case 'enum': {
      const allowed = (item.options || []).map((o) => o.value);
      return allowed.includes(value) ? value : item.default;
    }
    case 'string': return String(value).slice(0, 500);
    case 'string[]': {
      const arr = Array.isArray(value) ? value : Array.isArray(item.default) ? item.default : [];
      // 复制出新数组，避免共享 DEFAULTS 里的同一实例
      return arr.filter((v) => typeof v === 'string' && v !== '').map((v) => v.slice(0, 500)).slice(0, 64);
    }
    default: return item.default;
  }
}

/** 合并 patch 到 base（默认 DEFAULTS），返回完整、干净、可落盘的配置对象 */
function normalizeProjectConfig(patch, base) {
  const source = { ...DEFAULTS, ...(base || {}), ...(patch || {}) };
  const out = {};
  for (const item of PARAM_SCHEMA) out[item.key] = normalizeValue(item.key, source[item.key]);
  // 时长双端：始终保证 min <= max
  if (out.minTotal > out.maxTotal) [out.minTotal, out.maxTotal] = [out.maxTotal, out.minTotal];
  return out;
}

/**
 * 映射成 spec.json 覆盖字段。只输出 target 非 null 且值有效的键。
 * 注意 contract.cjs 的 validateSpec 仍会做一次硬约束校验，这里不做二次发明。
 */
function buildSpecOverrides(cfg) {
  const clean = normalizeProjectConfig(cfg);
  const out = {};
  for (const item of PARAM_SCHEMA) {
    if (!item.target) continue;
    out[item.target] = clean[item.key];
  }
  return out;
}

/** 供设置页导出/导入校验：返回被忽略的未知键列表 */
function unknownKeys(patch) {
  return Object.keys(patch || {}).filter((k) => !SCHEMA_BY_KEY.has(k));
}

/** 预设切换：重置回 schema 默认再叠加预设（default 即纯重置）。不继承当前配置。 */
function applyPresetConfig(name) {
  const preset = PRESETS[name] || PRESETS.default;
  return normalizeProjectConfig(preset);
}

module.exports = {
  GROUPS,
  PARAM_SCHEMA,
  DEFAULTS,
  PRESETS,
  SCHEMA_BY_KEY,
  normalizeValue,
  normalizeProjectConfig,
  buildSpecOverrides,
  unknownKeys,
  applyPresetConfig,
};
