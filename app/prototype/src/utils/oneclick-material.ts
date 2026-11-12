/**
 * oneclick 工作台左栏(Task 3)纯逻辑:分集网格行聚合、演示数据集、增量分析提示文案。
 * 全部为纯函数,node:test 直测;桌面数据类型来自 desktop/bridge(只读类型,不改 bridge)。
 */
import type { AiAnalyzeResult, MaterialTagsResult } from '../desktop/bridge';
import { fmtMMSS } from './cut-mapping';

/** 分集网格一行(spec §8:集号 / 时长 / 高光数 / 钩子数,与 material-tags 聚合对齐) */
export interface GridRow {
  episode: number;
  /** 「mm:ss」;无实测时长显示「—」,不做估算 */
  durationText: string;
  highlightCount: number;
  hookCount: number;
  pointCount: number;
}

/** material-tags 聚合结果 → 网格行(按集号升序);失败结果如实显示空网格 */
export function gridRowsFromTags(tags: MaterialTagsResult): GridRow[] {
  if (!tags.ok) return [];
  return [...tags.episodes]
    .sort((a, b) => a.episode - b.episode)
    .map((episode) => ({
      episode: episode.episode,
      durationText: fmtMMSS(episode.durationSec),
      highlightCount: episode.highlightCount,
      hookCount: episode.hookCount,
      pointCount: episode.pointCount,
    }));
}

/** 演示集:渲染态常量(与 v6 原型「最近工程」三套一致);真实路径仍指向示例项目素材 */
export interface DemoDataset {
  id: string;
  /** 展示用剧名,切入时填充 projectName */
  name: string;
  totalEpisodes: number;
  /** 已分析集数(渲染态演示,不代表真实分析进度) */
  analyzedEpisodes: number;
}

export const DEMO_DATASETS: DemoDataset[] = [
  { id: 'demo-dangni-taitoushi', name: '当你抬头时 · 第一季', totalEpisodes: 12, analyzedEpisodes: 6 },
  { id: 'demo-lanxin-jijia', name: '蓝芯机甲:觉醒时刻', totalEpisodes: 12, analyzedEpisodes: 12 },
  { id: 'demo-reganmian', name: '热干面里的良心', totalEpisodes: 12, analyzedEpisodes: 0 },
];

/** 示例项目根 → 素材目录(演示集加载的真实落点);根为空返回空串 */
export function demoMaterialDir(sampleDir: string): string {
  const root = sampleDir.replace(/[\\/]+$/, '');
  return root ? `${root}/素材` : '';
}

/** 演示集 → 渲染态 MaterialTagsResult(确定性合成,不调用产线;未分析集无时长无打点) */
export function demoTagsFor(demo: DemoDataset): MaterialTagsResult {
  const episodes = Array.from({ length: demo.totalEpisodes }, (_, i) => {
    const no = i + 1;
    const analyzed = no <= demo.analyzedEpisodes;
    const highlightCount = analyzed ? ((no * 7) % 5) + 2 : 0;
    const hookCount = analyzed ? ((no * 11) % 4) + 1 : 0;
    return {
      episode: no,
      durationSec: analyzed ? 1200 + no * 37 : null,
      highlightCount,
      hookCount,
      pointCount: highlightCount + hookCount,
      points: [],
    };
  });
  return {
    ok: true,
    episodes,
    totalPoints: episodes.reduce((sum, e) => sum + e.pointCount, 0),
  };
}

/**
 * ai-analyze 主进程实际返回(spec §4 F2 含批次统计;bridge 的 AiAnalyzeResult
 * 尚未声明批次字段,这里按结构消费,不改动 desktop/bridge)。
 */
export type AiAnalyzeBatches = AiAnalyzeResult & {
  batchesTotal?: number;
  batchesCached?: number;
  batchesCalled?: number;
};

/**
 * 增量分析三态提示(ui-upgrade-plan §5,Task 3 文案逐字):
 * 未配 Key →「未使用 LLM,已用本地规则」;全量命中缓存 →「本次 0 次模型调用」;
 * 增量复用 →「复用 N 批,新分析 M 批」;其余(失败 / 无批次统计)返回 null 走 reason 行。
 */
export function analyzeHintText(result: AiAnalyzeBatches | null): string | null {
  if (!result || !result.ok) return null;
  if (!result.used) return '未使用 LLM,已用本地规则';
  const cached = result.batchesCached ?? 0;
  const called = result.batchesCalled ?? 0;
  if (cached > 0 && called === 0) return '本次 0 次模型调用';
  if (cached > 0 && called > 0) return `复用 ${cached} 批,新分析 ${called} 批`;
  return null;
}
