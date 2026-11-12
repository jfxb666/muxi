/**
 * T7 风格预设(U5b):首发四套文案写进常量,applyPreset 输出 customHighlightAspects/
 * customHookAspects 两键补丁(PARAM_SCHEMA 既有键,见 app/electron/lib/project-config.cjs:63-66)。
 * 点卡=写两键→setProjectConfig 保存→重算预估(保存语义与 preferMode 相同);
 * 清除回退=两键清空恢复手填基准;激活态由 config 值与常量逐字比对派生,不进 store。
 */

export interface StylePreset {
  id: string;
  name: string;
  customHighlightAspects: string;
  customHookAspects: string;
}

export interface StyleAspectPatch {
  customHighlightAspects: string;
  customHookAspects: string;
}

/** 首发包:打脸逆袭/身份揭露/甜宠误会/复仇爽感(自然语言文案,供 AI 识别策略消费) */
export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'face-slap',
    name: '打脸逆袭',
    customHighlightAspects: '只找打脸逆袭:被轻视后的当众反击、实力或身份反转的爽感瞬间。',
    customHookAspects: '优先打脸前置悬念:反击未出、狠话刚放、下秒反转的止点。',
  },
  {
    id: 'identity-reveal',
    name: '身份揭露',
    customHighlightAspects: '只找身份揭露:隐藏身份当众亮明、真实来历被拆穿的名场面。',
    customHookAspects: '优先真相将揭:身份即将暴露、话没说完、众人反应前的止点。',
  },
  {
    id: 'sweet-misunderstand',
    name: '甜宠误会',
    customHighlightAspects: '只找甜宠误会:双向在意的甜蜜误会、吃醋与告白的名场面。',
    customHookAspects: '优先误会未解:解释被打断、心意将说未说的止点。',
  },
  {
    id: 'revenge-thrill',
    name: '复仇爽感',
    customHighlightAspects: '只找复仇爽感:蛰伏布局后的连环清算、恶人当场受罚的爽点。',
    customHookAspects: '优先复仇将至:计划启动、仇人渐近、惩罚临头的止点。',
  },
];

/** applyPreset:预设→两键补丁(键名与 PARAM_SCHEMA 逐字一致,不新增键) */
export function applyPreset(p: StylePreset): StyleAspectPatch {
  return { customHighlightAspects: p.customHighlightAspects, customHookAspects: p.customHookAspects };
}

/** 一键清除回退:两键清空=恢复手填基准(schema 默认值为空串) */
export const CLEAR_STYLE_PRESET: StyleAspectPatch = { customHighlightAspects: '', customHookAspects: '' };

/** 激活态派生:config 两键与预设常量逐字一致才返回该预设 id,否则空串 */
export function activePresetId(highlight: unknown, hook: unknown): string {
  const hit = STYLE_PRESETS.find(
    (p) => p.customHighlightAspects === highlight && p.customHookAspects === hook,
  );
  return hit?.id ?? '';
}
