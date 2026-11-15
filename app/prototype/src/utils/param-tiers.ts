/**
 * W3.3 E5 参数分层(纯数据 + 纯函数,不碰参数语义与落盘):
 * 把 ParamPanel 原 5 组 11 键重排为三层——新手 3 组默认露出 / 进阶折叠 / 专家折叠。
 * W5.1 新增「题材结构」组(genre)进新手层:结构库入口,选择题材后结构建议 +
 * 组合排序偏置随预估实时生效(白名单键)。
 * 键集合 = 旧 11 键 + genre(全覆盖、不重复),只改「露出策略」;
 * 每组默认值仍取 PARAM_SCHEMA 原值(默认值即最优,不在本层改任何默认)。
 */

export type ParamTier = 'novice' | 'advanced' | 'expert';

export interface TieredParamGroup {
  title: string;
  tier: ParamTier;
  keys: string[];
  desc?: string;
  hint?: string;
}

export const PARAM_TIER_LABEL: Record<ParamTier, string> = {
  novice: '新手',
  advanced: '进阶',
  expert: '专家',
};

/** 分层分组:与 ParamPanel 旧 GROUPS 同键集 + W5.1 genre,仅按用户熟练度重排 */
export const TIERED_PARAM_GROUPS: TieredParamGroup[] = [
  { title: '每条时长', tier: 'novice', keys: ['minTotal', 'maxTotal'], desc: '拉拽条 0–10 分钟,常用 2–8 分钟' },
  {
    title: '出片数量',
    tier: 'novice',
    keys: ['quantityMode', 'customQuantity'],
    hint: '默认「指定 20 条」;素材不够时会少出几条并在结果里提示。',
  },
  { title: '整体偏好', tier: 'novice', keys: ['preferMode'], desc: '默认「丰富度优先」;改这里会连带影响好几项,新手保持默认即可。' },
  {
    title: '题材结构',
    tier: 'novice',
    keys: ['genre'],
    hint: '按题材给钩子/卡点结构建议;选择题材后组合排序优先贴合题材的结尾钩子,不指定保持通用策略。',
  },
  {
    title: '片头设置',
    tier: 'advanced',
    keys: ['headRangeEpisodes', 'headSharePct', 'openPerHead'],
    desc: '只约束片头起点落在前 N 集,结尾全剧自由',
  },
  {
    title: '片尾设置',
    tier: 'advanced',
    keys: ['endMatch'],
    hint: '钩子止点得分 ≥ 0.7 优先作结尾;无可用钩子止点时,出点自动用高光段兜底(原片结尾口径),不硬凑。',
  },
  {
    title: '相似控制',
    tier: 'advanced',
    keys: ['avoidSimilar'],
    hint: '默认开启:避免出两条内容很像的成片;要冲条数时可关。',
  },
  {
    title: '特殊规则',
    tier: 'expert',
    keys: ['firstEpisodeExtra'],
    hint: '额外条数只从第一集的开头里出,在主策略配额之外叠加。',
  },
];

/** 参数 key → 所属层(找不到 = 不在分层白名单,返回 null 由调用方兜底) */
export const groupTier = (key: string): ParamTier | null =>
  TIERED_PARAM_GROUPS.find((group) => group.keys.includes(key))?.tier ?? null;

/** 某一层的全部参数 key(按分组顺序) */
export const keysByTier = (tier: ParamTier): string[] =>
  TIERED_PARAM_GROUPS.filter((group) => group.tier === tier).flatMap((group) => group.keys);

/** 手风琴初始展开态:只展开新手 3 组,进阶/专家折叠(收起时显示项数) */
export const defaultOpenGroups = (): Record<string, boolean> =>
  Object.fromEntries(TIERED_PARAM_GROUPS.map((group) => [group.title, group.tier === 'novice']));
