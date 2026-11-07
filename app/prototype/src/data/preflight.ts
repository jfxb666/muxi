import type { TemplateOrientation } from '../stores/start.store';

export type PreflightLevel = 'pass' | 'warn' | 'fail';

export interface PreflightItem {
  id: string;
  title: string;
  level: PreflightLevel;
  /** 命中的证据（真实数字 / 集号） */
  detail: string;
  /** 命中的兜底动作；通过项也写清「无需兜底 + 已核验什么」 */
  fallback: string;
  /** 后续结果页里的标注文案 */
  annotation?: string;
  /** 该检查属于素材侧还是文本侧 */
  scope: '素材' | '片尾' | '环境' | '排片';
}

/** 素材侧预检：静态演示数据（真实产品由 ffprobe + 音频包络分析产出） */
export const MATERIAL_PREFLIGHT: PreflightItem[] = [
  {
    id: 'mixed-resolution',
    title: '素材分辨率混档',
    scope: '素材',
    level: 'warn',
    detail: '36 集 1920×1080 + 4 集 1922×1080（E08 / E23 / E31 / E47），宽度差 2px',
    fallback: '按 1–2px 对齐裁切归一化到 1920×1080，不改 scale；归一化副本单独存放到 \\Normalized 目录，不可删',
    annotation: '4 集已对齐裁切（副本不可删）',
  },
  {
    id: 'ending-size',
    title: '片尾尺寸与画布不一致',
    scope: '片尾',
    level: 'warn',
    detail: '片尾 2 为 1920×1082，与画布 1920×1080 差 2px',
    fallback: '片尾等比缩放 + 上下各留 1px 边，不裁内容；片尾时间轴按缩放后时长换算',
    annotation: '片尾 2 已等比缩放 + 留边',
  },
  {
    id: 'bgm-episode',
    title: '整集几乎只有 BGM',
    scope: '素材',
    level: 'warn',
    detail: 'E26 人声包络覆盖率 3.7%（阈值 ≥ 35%），该集无可用台词',
    fallback: 'E26 标记为「不可收口」，结尾落点回退到字幕分组判定；排片结果里该集打 BGM 标',
    annotation: 'E26 不可用于收口（回退字幕分组）',
  },
  {
    id: 'fps-mismatch',
    title: '素材帧率不一致',
    scope: '素材',
    level: 'warn',
    detail: '24fps / 25fps / 30fps 三档混用（E02、E07、E14 为 30fps）',
    fallback: '统一按 25fps 时间基重算切点，切点以源片时间码为准，不补帧、不改播放速度',
    annotation: '3 集帧率不同，切点按源片时间码',
  },
  {
    id: 'portrait-ending',
    title: '竖屏片尾缺失',
    scope: '片尾',
    level: 'warn',
    detail: '片尾库 4 段全部为 16:9，没有 9:16 竖屏片尾',
    fallback: '本横屏项目不受影响；竖屏项目建稿前必须先补竖屏片尾，缺失会阻断建稿（不降级拿横屏片尾裁切）',
    annotation: '本横屏项目不受影响',
  },
  {
    id: 'draft-dir',
    title: '草稿目录可写性',
    scope: '环境',
    level: 'pass',
    detail: 'D:\\JianYingPro\\Projects\\Drafts 测试写入 4KB 成功，剪映 6.2.0 草稿目录已识别',
    fallback: '无需兜底；建稿前会再试写一次',
  },
  {
    id: 'disk-space',
    title: '磁盘剩余空间',
    scope: '环境',
    level: 'pass',
    detail: '剩余 148.2 GB，预计需要 96.4 GB（50 集无损缓存 + 15 条草稿 + 快照）',
    fallback: '无需兜底；低于 20 GB 会阻断建稿',
  },
];

/** 竖屏项目的素材侧批次：竖屏片尾已有，横屏片尾告警不阻断 */
export const materialPreflightFor = (orientation: TemplateOrientation): PreflightItem[] =>
  MATERIAL_PREFLIGHT.map((item) => {
    if (item.id !== 'portrait-ending') return item;
    if (orientation === 'portrait') {
      return {
        ...item,
        level: 'pass',
        detail: '竖屏片尾 3 段已就绪（1080×1920），与画布一致',
        fallback: '无需兜底；建稿时按段数均分',
        annotation: undefined,
      };
    }
    return item;
  });

export const preflightSummary = (items: PreflightItem[]) => ({
  pass: items.filter((i) => i.level === 'pass').length,
  warn: items.filter((i) => i.level === 'warn').length,
  fail: items.filter((i) => i.level === 'fail').length,
});
