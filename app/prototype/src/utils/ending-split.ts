/** 片尾探测条目(目录导入 probeDirectory 产物里取路径与秒数) */
export interface EndingProbe {
  path: string;
  durationSec: number;
}

/** 分配结果:一条片尾落在某段,带越界标记 */
export interface AssignedEnding {
  path: string;
  durationSec: number;
  /** 时长越界(<1s 或 >15s)只标黄提示,不阻断分配 */
  warn: boolean;
}

/** 时长越界阈值(秒):短于 1s 或长于 15s 标 warn */
const WARN_MIN_SEC = 1;
const WARN_MAX_SEC = 15;

/**
 * 按段数把片尾均分到 segmentCount 段:余数从第 1 段起依次多分。
 * 用 round-robin(第 i 条落第 i % segmentCount 段)分配,同一片尾的相邻两次分配天然不落同段。
 * 返回按段序平铺的结果(第 1 段的条目排最前);空清单或段数小于 1 返回空数组。
 */
export function splitEndings(probes: EndingProbe[], segmentCount: number): AssignedEnding[] {
  if (probes.length === 0 || !Number.isFinite(segmentCount) || segmentCount < 1) return [];
  const segments: AssignedEnding[][] = Array.from({ length: Math.floor(segmentCount) }, () => []);
  probes.forEach((probe, index) => {
    segments[index % segments.length].push({
      path: probe.path,
      durationSec: probe.durationSec,
      warn: probe.durationSec < WARN_MIN_SEC || probe.durationSec > WARN_MAX_SEC,
    });
  });
  return segments.flat();
}
