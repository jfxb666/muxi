/**
 * 设置页的白话文案表：所有对外可见的说明都在这里写，页面组件只管排版。
 * 规则：不复述参数名，不用行话（venv / statfs / 退出码 / 裸错误码）。
 */

/** 体检项 id → 用户看得懂的名字（主进程给的 label 是英文 id） */
export const ENV_CHECK_LABEL: Record<string, string> = {
  jianying: '剪映是否装好',
  'jianying-draft-root': '剪映草稿文件夹',
  ffmpeg: '视频处理组件',
  ffprobe: '视频信息组件',
  python: '应用自带运行环境',
  'python-venv-packages': '运行组件',
  'dir-material': '素材目录',
  'dir-ending': '片尾目录',
  'dir-draft': '草稿输出目录',
  disk: '磁盘空间',
  'ocr-env': '字幕识别设置',
};

export const envCheckLabel = (id: string, fallback?: string): string =>
  ENV_CHECK_LABEL[id] ?? fallback ?? id;

/** 体检项的「这是什么」：一句人话说明它在检查什么 */
export const ENV_CHECK_HELP: Record<string, string> = {
  jianying: '检查这台电脑上有没有装剪映，以及应用能不能找到它。',
  'jianying-draft-root': '检查剪映放草稿的文件夹能不能读到——生成的草稿要写进那里。',
  ffmpeg: '读写视频用的核心组件，切条、导出都靠它。',
  ffprobe: '读视频时长、画面尺寸这类信息的组件，用来判断每集多长。',
  python: '应用自带的运行环境，负责跑切条和建稿；也可以手动换成你自己装的那份。',
  'python-venv-packages': '切条需要的运行组件是否装齐了。缺了就跑不动。',
  'dir-material': '素材所在的文件夹：应用要能读到里面的剧集文件。',
  'dir-ending': '片尾素材所在的文件夹：要不要加片尾、从哪儿取。',
  'dir-draft': '生成的剪映草稿会写到这个文件夹，所以它必须能写入。',
  disk: '看磁盘还剩多少空间，避免跑到一半没地方写。',
  'ocr-env': '字幕识别用的运行设置是否可用——它决定能不能把台词听成文字。',
};

/** 错误码的白话解释：界面上不直接甩编号，点「这是什么」才看得到编号与含义 */
export const ERROR_CODE_MEANING: Record<string, string> = {
  'E-7001': '这个文件夹不让写文件，一般是权限或只读设置造成的。换一个自己建的文件夹通常就好了。',
  'E-7002': '没找到需要的运行组件，应用可能装得不完整，重装一次一般能修好。',
  'E-7003': '上一个步骤没有正常结束，可能是文件被别的程序占用，关掉剪映再试一次。',
  'E-7004': '素材文件读不出来，检查文件是不是被移动、改名，或者还在下载中。',
};

export interface PlainError {
  /** 去掉错误码后的说明文字 */
  text: string;
  code?: string;
  meaning?: string;
}

/** 把「该目录不可写（E-7001）」这类文本拆成白话 + 可选错误码解释 */
export function splitErrorCode(raw: string): PlainError {
  const source = (raw || '').trim();
  const match = source.match(/[（(]?\b([EW]-\d{4})\b[）)]?/);
  if (!match) return { text: source };
  const code = match[1];
  const text = source.replace(match[0], '').replace(/\s{2,}/g, ' ').replace(/[（(]\s*[）)]/g, '').trim();
  return {
    text: text || '这一步没成功。',
    code,
    meaning: ERROR_CODE_MEANING[code] ?? '这是应用内部的错误编号，属于程序问题。把这段说明发给技术支持即可。',
  };
}

/** 把后端文案里的行话换成用户能懂的说法（错误码只留「内部编号」，展开里再解释） */
export function plainJargon(raw: string): string {
  return (raw || '')
    .replace(/python[\s-]*venv|venv/gi, '应用自带运行环境')
    .replace(/statfs/gi, '磁盘空间检查')
    .replace(/退出码/g, '出错时的状态')
    .replace(/归一化/g, '统一画面尺寸')
    .replace(/画幅混档/g, '画面尺寸不一致')
    .replace(/产线依赖包/g, '运行组件')
    .replace(/\b[EW]-\d{4}\b/g, '（内部编号见「这是什么」）')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export interface ParamFaq {
  what: string;
  when: string;
  effect: string;
}

/** 参数的白话解释：是什么 / 什么时候要改 / 改了会怎样（按参数 key 索引） */
export const PARAM_FAQ: Record<string, ParamFaq> = {
  language: {
    what: '告诉应用剧里的台词是什么语言，用来把字幕断成一句一句。',
    when: '台词里中英文混着说、或者断句老是断错的时候改。',
    effect: '选错语言，字幕会被切得很碎；拿不准就用「自动识别」。',
  },
  orientation: {
    what: '决定成品是竖屏还是横屏。',
    when: '要发到只收竖屏的平台，或者素材本身就是横屏的时候改。',
    effect: '「跟随素材」不改动画面；强制某个画幅会另存一份转好的视频，处理时间更长。',
  },
  endingSegmentCount: {
    what: '一条成片里最多能放几段片尾。',
    when: '片尾素材少，或者想让每条成片带不同片尾的时候改。',
    effect: '段数越多，组合越不容易重复；段数太少时，能出多少条会被片尾限制。',
  },
  ocrFps: {
    what: '识别字幕时每秒抽多少张画面来读字。',
    when: '台词说得很快、字幕老是漏字的时候调高。',
    effect: '调高更准但更慢；一般保持默认就够用。',
  },
  crop: {
    what: '告诉应用画面里哪一块是字幕区，写法是「宽:高:横坐标:纵坐标」。',
    when: '字幕不在画面底部，或者画面上下有大黑边的时候改。',
    effect: '填错就读不到字幕。不确定这一项就别动。',
  },
  llmEnabled: {
    what: '是否让 AI 读台词来挑开头和结尾。',
    when: '不想联网、或者暂时没有 Key 的时候关掉。',
    effect: '关掉后走本地规则，照样能出片，但选段不如 AI 贴剧情。',
  },
  llmProvider: {
    what: 'AI 是从网上的服务调用，还是连本机自己跑的服务。',
    when: '用 Ollama 这类本地模型时选「本机服务」。',
    effect: '选错会连不上，点「测试连接」会直接报错。',
  },
  llmBaseUrl: {
    what: 'AI 服务的网址。',
    when: '换服务商、或者要走代理的时候改。',
    effect: '填错就调不通；在「常用」里选一张服务商卡片会自动填好。',
  },
  llmModel: {
    what: '具体用哪个 AI 模型。',
    when: '服务商出了新模型，或者想换更便宜、更强的模型。',
    effect: '名字写错会调用失败，可以先点「测试连接」再跑正片。',
  },
  llmTimeoutMs: {
    what: '单次请求最多等多久（按毫秒算，60 万就是 10 分钟）。',
    when: '剧集很长、AI 经常等到超时的时候调大。',
    effect: '调太小会频繁超时；调太大，真出错时要等很久才知道。',
  },
  llmBatchEpisodes: {
    what: '一次送给 AI 几集的台词。',
    when: 'AI 提示内容太长、给不出结果的时候调小。',
    effect: '调小更稳，但请求次数变多、整体更慢。',
  },
  withNarration: {
    what: '是否给高光片段配一句旁白。',
    when: '不想要旁白，或者旁白风格和账号调性不合的时候关掉。',
    effect: '关掉后只出画面，不生成旁白文案。',
  },
  narrationStyle: {
    what: '旁白说话的调子。',
    when: '成片风格看腻了，想换个讲法的时候换。',
    effect: '只影响旁白怎么写，不影响画面和时长。',
  },
  narrationCandidates: {
    what: '每个高光点让 AI 写几句候选旁白。',
    when: '想让旁白更有得挑的时候调高。',
    effect: '候选越多越慢，最后仍然只留一句。',
  },
  customHighlightAspects: {
    what: '额外告诉 AI：挑高光要从哪些角度看。',
    when: '默认挑出来的高光不合口味，想按自己的判断来。',
    effect: '写得越具体越贴你的口味；留空就用默认角度。',
  },
  customHookAspects: {
    what: '额外告诉 AI：开头要抓什么点。',
    when: '成片开头总是平淡、不够抓人的时候补几句。',
    effect: '只影响开头怎么挑，不影响后面的内容。',
  },
  preferMode: {
    what: '整体上偏向「条数更多」还是「每条更完整」。',
    when: '想先冲量、或者先保质量的时候切。',
    effect: '会连带影响开头占比、每集产出等好几项；新手层选预设就行。',
  },
  headRangeEpisodes: {
    what: '只用前几集当开头的来源。',
    when: '剧集很多，但只想从前几集挑开头的时候改小。',
    effect: '范围越小，开头越容易重复。',
  },
  headSharePct: {
    what: '开头素材里，有多大比例来自前几集。',
    when: '想让开头更集中、或者更分散的时候改。',
    effect: '比例越高，开头越挤在前几集里。',
  },
  openPerHead: {
    what: '同一个开头可以配几段不同的后文。',
    when: '素材不多但要出更多条的时候调高。',
    effect: '调高会让不同成片用同一个开头，观众容易认出重复。',
  },
  endMatch: {
    what: '结尾怎么选：优先贴剧情，还是就近取一段。',
    when: '结尾总是拖太长、或者接不上的时候换。',
    effect: '「就近取用」更快，但结尾可能不够贴。',
  },
  avoidSimilar: {
    what: '是否避免出两条内容很像的成片。',
    when: '要冲条数、不在乎相似的时候关掉。',
    effect: '关掉后条数更多，但可能撞车。',
  },
  firstEpisodeExtra: {
    what: '第一集额外多产出几条。',
    when: '第一集是引流重点的时候调高。',
    effect: '只影响第一集的条数，其他集不受影响。',
  },
  quantityMode: {
    what: '条数是「能出多少出多少」，还是「按指定条数出」。',
    when: '客户要固定条数、或者要交一批固定数量的成片。',
    effect: '选「尽量多」时，最终条数由素材决定。',
  },
  customQuantity: {
    what: '指定要出多少条。',
    when: '选了「指定条数」之后在这里填数字。',
    effect: '素材不够时会少出几条，结果里会提示。',
  },
  minTotal: {
    what: '一条成片最短多少秒。',
    when: '平台对最短时长有要求的时候改。',
    effect: '调太高会砍掉很多本来可用的组合。',
  },
  maxTotal: {
    what: '一条成片最长多少秒。',
    when: '平台限时长，或者想让节奏更快的时候改。',
    effect: '调太低会把完整剧情切掉。',
  },
  videoSpeed: {
    what: '成片是否加速播放。',
    when: '素材节奏太慢、想压时长的时候开。',
    effect: '加速后声音会变调，观众容易听出来。',
  },
  endFreeze: {
    what: '结尾是否定格一帧。',
    when: '想让结尾更收得住的时候开。',
    effect: '末尾会多出一点静止画面。',
  },
  frontSticker: {
    what: '开头是否加贴纸或花字。',
    when: '要做封面感更强的开头时开。',
    effect: '会多一道处理步骤，贴纸位置由应用决定。',
  },
  narrationToDraft: {
    what: '旁白是否写进剪映草稿的文本层。',
    when: '想进剪映之后再改旁白文案的时候开。',
    effect: '开启后草稿里会多出一条文字轨道。',
  },
  maxOverlapPct: {
    what: '两条成片之间最多能重复多少内容。',
    when: '觉得成片之间太像、观众会认出来的时候调低。',
    effect: '调低会减少可用组合，可能出不满条数。',
  },
  endPad: {
    what: '每段结尾多留多少秒安静时间。',
    when: '结尾被切得太急、话没说完的时候调大。',
    effect: '调大会让每条略长一点点。',
  },
  startLead: {
    what: '每段开头提前多少秒开始。',
    when: '开头总是从半句话开始、听不清的时候调大。',
    effect: '调大会把上一句的尾巴也带进来。',
  },
  maxValidateRounds: {
    what: '自检发现不合格时，最多重排几轮。',
    when: '自检总是反复调整、跑得很慢的时候调小。',
    effect: '轮次少更快，但可能留下小瑕疵。',
  },
  goldenCut: {
    what: '成片开头的前 3 秒改成钩子画面，并叠上剧名和一句悬念标题。',
    when: '想让成片开头更抓人、提升完播率时保持开启。',
    effect: '开启后每条成片的开头会换到冲突钩子处起剪；关闭就恢复原来的剪法。',
  },
};

export const paramFaq = (item: { key: string; hint?: string; label: string }): ParamFaq =>
  PARAM_FAQ[item.key] ?? {
    what: item.hint || '这一项影响成片结果，改之前建议先记下原值。',
    when: '默认值一般就够用，遇到具体问题再调。',
    effect: '改动会直接写进下一次生成的设置里，随时可以改回来。',
  };

/** 枚举值的白话标签（按参数 key 分开，避免同一个 auto 在不同参数里含义不同） */
export const ENUM_LABEL: Record<string, Record<string, string>> = {
  language: { auto: '自动识别', 'zh-CN': '中文', en: '英文' },
  orientation: { follow: '跟随素材', portrait: '一律竖屏', landscape: '一律横屏' },
  llmProvider: { api: '联网服务', ollama: '本机服务' },
  preferMode: { rich: '丰富度优先', count: '数量优先' },
  quantityMode: { max: '尽量多出', custom: '指定条数' },
  endMatch: { smart: '贴合剧情', nearest: '就近取用' },
  videoSpeed: { none: '不加速', fast: '开加速' },
  frontSticker: { none: '不加', custom: '自定义贴纸', ai: 'AI 生成' },
};

export const enumLabel = (key: string, value: unknown): string => {
  const raw = String(value ?? '');
  return ENUM_LABEL[key]?.[raw] ?? raw;
};

/** 产线每一步在干什么（给进度条用，不出现技术步骤名） */
export const PIPELINE_STEP_PLAIN: Record<string, string> = {
  probe: '看看每集多长、画面是什么样',
  ocr: '把台词听成文字',
  merge: '把重复的台词合成一句',
  plan: '挑开头，给每条配上后文',
  validate: '检查每条有没有重复、时长够不够',
  draft: '把这些切点在剪映里排成草稿',
  verify: '再打开草稿自检一遍',
  snapshot: '存一份这次的结果备查',
};

export const pipelineStepPlain = (task?: string): string =>
  (task && PIPELINE_STEP_PLAIN[task]) || '正在处理素材';

/** 自救动作:fix-env=环境一键配置;open-settings=去设置页;retry=重试生成 */
export type SelfHelpActionKind = 'fix-env' | 'open-settings' | 'retry';

export interface SelfHelpAction {
  kind: SelfHelpActionKind;
  /** 按钮文案(人话,见动词表) */
  label: string;
}

export interface SelfHelp {
  /** 人话说明(已查错误码含义时替换原文) */
  text: string;
  action?: SelfHelpAction;
}

/** 环境类关键词 → 体检项 id(envcheck/envfix 一键配置用) */
const ENV_FIX_KEYWORDS: { pattern: RegExp; checkId: string }[] = [
  { pattern: /ffmpeg|ffprobe/i, checkId: 'ffmpeg' },
  { pattern: /运行组件|依赖包|python[\s-]*venv|venv/i, checkId: 'python-venv-packages' },
];

/** W3.3 E3:错误文本 → {人话, 自救动作}。ffmpeg 缺失→一键配置;key 无效→去设置;未知错误只解释不乱指 */
export function selfHelpFor(raw: string): SelfHelp | null {
  const text = (raw || '').trim();
  if (!text) return null;
  // 1) 已带错误码:含义 + 按码给动作
  const parsed = splitErrorCode(text);
  if (parsed.code) {
    const action: SelfHelpAction | undefined =
      parsed.code === 'E-7002'
        ? { kind: 'fix-env', label: '一键配置' }
        : parsed.code === 'E-7001'
          ? { kind: 'open-settings', label: '去设置目录' }
          : parsed.code === 'E-7003' || parsed.code === 'E-7004'
            ? { kind: 'retry', label: '重试生成' }
            : undefined;
    return { text: parsed.meaning ?? parsed.text, action };
  }
  // 2) API Key / 鉴权类:去设置页配 Key
  if (/api[\s-]?key|access[\s-]?key|\bkey\b|密钥|鉴权|\b401\b|unauthorized|invalid[\s_-]*key/i.test(text)) {
    return {
      text: /未配置|没有配置|not[\s_-]*set/i.test(text)
        ? '还没有配置 AI 服务的 Key,配好 Key 才能用 AI 挑片段。'
        : 'AI 服务的 Key 没通过验证,可能是填错了、过期了,或者账户额度用完了。',
      action: { kind: 'open-settings', label: '去设置' },
    };
  }
  // 3) 环境类缺失:一键配置(ffmpeg / 运行组件)
  for (const { pattern, checkId } of ENV_FIX_KEYWORDS) {
    if (pattern.test(text)) {
      return {
        text: '运行需要的组件还没就绪,可以在应用里一键配置好再试。',
        action: { kind: 'fix-env', label: '一键配置' },
        ...(checkId ? {} : {}),
      };
    }
  }
  // 4) 未知错误:不乱给动作,只回原文
  return { text };
}

/** W3.3 E2:进度阶段文案——「分析中 · 第 3/12 集」,不再只有百分比 */
export function progressStageText(options: {
  label: string;
  current?: number;
  total?: number;
  unit?: string;
}): string {
  const { label, unit = '集' } = options;
  const current = Math.max(0, Math.floor(options.current ?? 0));
  const total = Math.max(0, Math.floor(options.total ?? 0));
  if (total <= 0) return label;
  const safeCurrent = Math.min(current, total);
  const piece = safeCurrent > 0 ? `第 ${safeCurrent}/${total} ${unit}` : `${safeCurrent}/${total} ${unit}`;
  return `${label} · ${piece}`;
}
