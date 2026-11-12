'use strict';

function safeDoc(doc) {
  return doc && typeof doc === 'object' && !Array.isArray(doc) ? doc : {};
}

function safePoints(doc) {
  return doc && Array.isArray(doc.points) ? doc.points : [];
}

function nextPointId(doc, type) {
  const prefix = type === 'hook' ? 'hk_' : 'hp_';
  let max = 0;
  for (const p of safePoints(doc)) {
    if (p && typeof p.point_id === 'string' && p.point_id.startsWith(prefix)) {
      const n = Number(p.point_id.slice(prefix.length));
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `${prefix}${max + 1}`;
}

function normalizePoint(raw, doc) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const type = src.type === 'hook' || src.type === 'highlight' ? src.type : 'highlight';
  const point = { ...src };
  point.point_id = typeof src.point_id === 'string' && src.point_id
    ? src.point_id
    : nextPointId(doc, type);
  point.type = type;
  if (point.source === undefined) point.source = 'manual';
  // AI 点回传时可能只带 source:'ai'，不能补成 is_ai:false 自相矛盾
  if (point.is_ai === undefined) point.is_ai = src.source === 'ai';
  if (point.episode === undefined) point.episode = 0;
  if (point.start_ms === undefined) point.start_ms = 0;
  if (point.end_ms === undefined) point.end_ms = 0;
  if (point.score === undefined) point.score = 0;
  if (point.description === undefined) point.description = '';
  return point;
}

function upsertPoint(doc, point) {
  const base = safeDoc(doc);
  const normalized = normalizePoint(point, base);
  const points = safePoints(base);
  const idx = points.findIndex((p) => p && p.point_id === normalized.point_id);
  const nextPoints = points.slice();
  if (idx >= 0) nextPoints[idx] = normalized;
  else nextPoints.push(normalized);
  return { ...base, points: nextPoints };
}

function removePoint(doc, pointId) {
  const base = safeDoc(doc);
  const nextPoints = safePoints(base).filter((p) => !(p && p.point_id === pointId));
  return { ...base, points: nextPoints };
}

module.exports = { normalizePoint, upsertPoint, removePoint, nextPointId };
