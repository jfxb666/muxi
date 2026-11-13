'use strict';

function toNum(value) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function parseSubsTsv(text) {
  if (typeof text !== 'string' || text === '') return [];
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  // 与产线 llm_hooks.load_subs 同口径：只认 n/no/idx 表头，无表头时保留第一行
  const first = lines.length ? lines[0].split('\t')[0].trim().toLowerCase() : '';
  const body = first === 'n' || first === 'no' || first === 'idx' ? lines.slice(1) : lines;
  const rows = [];
  for (const line of body) {
    const cells = line.split('\t');
    if (cells.length < 6) continue;
    const episode = toNum(cells[0]);
    const a_abs = toNum(cells[3]);
    const b_abs = toNum(cells[4]);
    if (episode === null || a_abs === null || b_abs === null) continue;
    const rowText = cells.slice(5).join('\t').trim();
    if (rowText === '') continue;
    rows.push({ episode: Math.trunc(episode), a_abs, b_abs, text: rowText });
  }
  return rows;
}

function finiteOrZero(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function durationFor(probeMap, episode) {
  const entry = probeMap && typeof probeMap === 'object' ? probeMap[episode] : null;
  if (entry && Number.isFinite(entry.durationSec)) return entry.durationSec;
  return null;
}

function buildMaterialTags(subsRows, points, probeMap = {}) {
  const subs = Array.isArray(subsRows) ? subsRows : [];
  const pts = Array.isArray(points) ? points : [];

  const episodeSet = new Set();
  for (const row of subs) {
    if (row && Number.isFinite(row.episode)) episodeSet.add(row.episode);
  }
  // 分集全集 = 台词行 ∪ probe 清单:无台词但有片源的分集(及其打点位)不再静默不可见;
  // 这类分集 durationSec 取 probeMap、无打点即空数组(键由 readProbeMap 归一为正整数)。
  if (probeMap && typeof probeMap === 'object' && !Array.isArray(probeMap)) {
    for (const key of Object.keys(probeMap)) {
      const ep = Number(key);
      if (Number.isFinite(ep)) episodeSet.add(Math.trunc(ep));
    }
  }
  const episodes = [...episodeSet].sort((a, b) => a - b);

  const buckets = new Map();
  for (const ep of episodes) {
    buckets.set(ep, { highlightCount: 0, hookCount: 0, points: [] });
  }

  for (const p of pts) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) continue;
    if (p.type !== 'highlight' && p.type !== 'hook') continue;
    // 点里的集号可能是字符串（如 JSON 手写），统一数值化再归并
    const ep = Number(p.episode);
    if (!Number.isFinite(ep) || !buckets.has(Math.trunc(ep))) continue;
    const bucket = buckets.get(Math.trunc(ep));
    bucket.points.push({
      point_id: p.point_id,
      type: p.type,
      start_ms: finiteOrZero(p.start_ms),
      end_ms: finiteOrZero(p.end_ms),
      score: finiteOrZero(p.score),
    });
    if (p.type === 'highlight') bucket.highlightCount += 1;
    else bucket.hookCount += 1;
  }

  const result = [];
  let totalPoints = 0;
  for (const ep of episodes) {
    const bucket = buckets.get(ep);
    bucket.points.sort((a, b) => a.start_ms - b.start_ms);
    const pointCount = bucket.points.length;
    totalPoints += pointCount;
    result.push({
      episode: ep,
      durationSec: durationFor(probeMap, ep),
      highlightCount: bucket.highlightCount,
      hookCount: bucket.hookCount,
      pointCount,
      points: bucket.points,
    });
  }

  return { episodes: result, totalPoints };
}

module.exports = { buildMaterialTags, parseSubsTsv };
