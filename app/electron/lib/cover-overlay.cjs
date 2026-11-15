'use strict';

/**
 * W4.2 封面帧选择器:大字封面模板叠加纯逻辑(不依赖 electron,测试先行)。
 * - COVER_TEMPLATES:三档大字模板(标题在上/居中/底部话题条),输出 9:16 画布内的
 *   归一化布局盒(0~1),渲染层按帧图等比缩放后绝对定位;落盘侧只存模板 id 与文本。
 * - buildCoverPlan:组合 + 选中的帧 + 模板 → 封面计划(文件名/文本/布局),给
 *   platform-pack-routes 落 covers/ 与 meta 用。
 * 约束:不抛错——输入缺失返回 {ok:false, reason}。
 */

/** 大字模板:id/名称/标题盒/话题盒(归一化 0~1,9:16 竖屏);textColor 语义色键(渲染层映射 token) */
const COVER_TEMPLATES = {
  'title-top': {
    label: '标题置顶',
    title: { x: 0.06, y: 0.06, w: 0.88, h: 0.2 },
    topics: { x: 0.06, y: 0.3, w: 0.88, h: 0.08 },
    titleScale: 'lg',
    textColor: 'inverse',
  },
  'title-center': {
    label: '大字居中',
    title: { x: 0.08, y: 0.4, w: 0.84, h: 0.24 },
    topics: { x: 0.08, y: 0.68, w: 0.84, h: 0.08 },
    titleScale: 'xl',
    textColor: 'inverse',
  },
  'title-bottom': {
    label: '底部横幅',
    title: { x: 0.06, y: 0.74, w: 0.88, h: 0.18 },
    topics: { x: 0.06, y: 0.93, w: 0.88, h: 0.06 },
    titleScale: 'lg',
    textColor: 'inverse',
  },
};

const DEFAULT_TEMPLATE_ID = 'title-center';

const isBox = (box) =>
  box && typeof box === 'object'
  && Number.isFinite(box.x) && Number.isFinite(box.y)
  && Number.isFinite(box.w) && Number.isFinite(box.h);

/** 模板合法性:未知 id 回落默认;布局盒缺失整块拒绝(防止渲染层拿到残缺布局) */
const resolveTemplate = (templateId) => {
  const id = typeof templateId === 'string' && COVER_TEMPLATES[templateId] ? templateId : DEFAULT_TEMPLATE_ID;
  const template = COVER_TEMPLATES[id];
  if (!isBox(template.title) || !isBox(template.topics)) return null;
  return { id, ...template };
};

/** 封面文本行:标题取 packTitle 的正文(去话题),话题行取话题数组 */
const coverTexts = ({ title, topics }) => {
  const titleText = String(title || '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();
  const topicList = Array.isArray(topics) ? topics.map((t) => String(t).replace(/^#/, '')).filter(Boolean) : [];
  return { titleText, topicText: topicList.map((t) => `#${t}`).join(' ') };
};

/** 封面文件名:<两位组合序号>_cover.png(与出包目录 packDirName 同前缀口径) */
const coverFileName = (comboNo) => `${String(Math.max(1, Math.floor(Number(comboNo) || 1))).padStart(2, '0')}_cover.png`;

/**
 * 封面计划:一条组合的封面产出定义。
 * frame 必须来自 sampleFrames 的成功帧({ok:true,url,episode});模板缺失回落默认模板。
 */
const buildCoverPlan = (combo, frame, templateId) => {
  const no = Math.floor(Number(combo?.no) || 0);
  if (no <= 0) return { ok: false, reason: '组合序号无效' };
  if (!frame || frame.ok !== true || !frame.url) {
    return { ok: false, reason: `组合 ${no} 没有可用抽帧,无法生成封面` };
  }
  const template = resolveTemplate(templateId);
  if (!template) return { ok: false, reason: '封面模板布局缺失' };
  const { titleText, topicText } = coverTexts({ title: combo.title, topics: combo.topics });
  return {
    ok: true,
    comboNo: no,
    fileName: coverFileName(no),
    templateId: template.id,
    templateLabel: template.label,
    layout: { title: template.title, topics: template.topics },
    titleScale: template.titleScale,
    textColor: template.textColor,
    titleText,
    topicText,
    episode: Number(frame.episode) || Number(combo.startEpisode) || 1,
    frameUrl: frame.url,
  };
};

module.exports = {
  COVER_TEMPLATES,
  DEFAULT_TEMPLATE_ID,
  resolveTemplate,
  coverTexts,
  coverFileName,
  buildCoverPlan,
};
