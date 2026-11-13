'use strict';

/**
 * 把组合的绝对毫秒区间拆成按集的连续播放片段（PRD F6）。
 * offsets.json 的 files[].start 是该集在拼接时间轴上的起点秒。
 * 纯函数：路径解析与存在性由调用方注入，便于单测。
 */
const buildPreviewSegments = ({ files = [], startMs = 0, endMs = 0, resolvePath, exists }) => {
  if (!Array.isArray(files) || files.length === 0) {
    return { ok: false, reason: '缺少 offsets.json，请先完成素材分析', segments: [] };
  }
  if (!(Number(endMs) > Number(startMs))) {
    return { ok: false, reason: '组合终点早于起点，无法预览', segments: [] };
  }

  const sorted = [...files].sort((a, b) => (Number(a.n) || 0) - (Number(b.n) || 0));
  const comboStart = Number(startMs) / 1000;
  const comboEnd = Number(endMs) / 1000;
  const segments = [];

  for (let index = 0; index < sorted.length; index += 1) {
    const file = sorted[index] || {};
    const fileStart = Number(file.start);
    const fileDur = Number(file.dur);
    if (!Number.isFinite(fileStart) || !Number.isFinite(fileDur) || fileDur <= 0) continue;
    const fileEnd = fileStart + fileDur;
    const overlapStart = Math.max(comboStart, fileStart);
    const overlapEnd = Math.min(comboEnd, fileEnd);
    if (overlapEnd - overlapStart <= 0.05) continue;

    const mediaPath = typeof resolvePath === 'function' ? resolvePath(file, index) : '';
    if (!mediaPath || (typeof exists === 'function' && !exists(mediaPath))) continue;

    segments.push({
      episode: Number(file.n ?? index + 1),
      path: mediaPath,
      atSec: Math.max(0, overlapStart - fileStart),
      durationSec: Math.max(0.05, overlapEnd - overlapStart),
    });
  }

  if (segments.length === 0) {
    return { ok: false, reason: '组合区间没有可播放的原片，请检查 offsets.json 与素材目录', segments: [] };
  }
  const tailSec = segments.slice(1).reduce((sum, item) => sum + item.durationSec, 0);
  return { ok: true, segments, tailSec };
};

module.exports = { buildPreviewSegments };
