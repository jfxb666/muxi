'use strict';
/**
 * perf-store.cjs — W4.3 投放回流 MVP:平台投放报表 CSV 解析与落盘。
 * 纯 node(fs/path),零第三方依赖;所有函数纯/幂等,错误折进返回值不抛。
 *
 * 数据模型(一行 = 一个素材的投放效果):
 *   { name: string, spend: number, ctr: number, conversions: number }
 *   - spend 消耗(元);ctr 点击率(%);conversions 转化数。
 * 落盘:<workDir>/perf/perf.json = { platform, importedAt, rows: [...] }
 * 重复导入整体覆盖(最新报表即真相;合并语义由 matchByName 消费侧处理)。
 */

const fs = require('node:fs');
const path = require('node:path');

/** 表头别名 → 归一字段(素材名/消耗/点击率/转化数;覆盖巨量/磁力/视频号常见导出) */
const HEADER_ALIASES = {
  name: ['素材名称', '广告素材名称', '素材', '创意名称', '素材名'],
  spend: ['消耗', '总消耗', '花费', '花费金额', '消费'],
  ctr: ['点击率', 'ctr'],
  conversions: ['转化数', '转化量', '转化', '成交数', '转化次数'],
};

/** "1,234.56" / " 3.5% " / "¥120" → 1234.56 / 3.5 / 120;非法 → null */
const toNumber = (raw) => {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[,\s¥￥%]/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
};

/** 简易 CSV 行切分:支持双引号包裹(内含逗号);不支持跨行引号(平台报表不出现) */
const splitCsvLine = (line) => {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i += 1; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur); cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((cell) => cell.trim());
};

/** 表头行 → 列索引映射 {name: 0, spend: 1, ...};缺关键列(素材名或消耗)返回 null */
const mapHeaders = (cells) => {
  const map = {};
  cells.forEach((raw, index) => {
    const header = String(raw || '').trim().toLowerCase();
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (map[field] === undefined && aliases.some((alias) => alias.toLowerCase() === header)) {
        map[field] = index;
      }
    }
  });
  return map.name !== undefined && map.spend !== undefined ? map : null;
};

/**
 * 解析平台导出 CSV 文本 → rows[]。
 * - 坏行(缺素材名/数值非法)跳过,不抛;
 * - 同名素材多行合并:消耗/转化累加,CTR 按消耗加权(空白里更接近真实);
 * - 空输入/无表头/无数据 → []。
 */
const parsePerfCsv = (text) => {
  if (typeof text !== 'string' || !text.trim()) return [];
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const headerMap = mapHeaders(splitCsvLine(lines[0]));
  if (!headerMap) return [];

  const byName = new Map();
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const name = (cells[headerMap.name] || '').trim();
    const spend = toNumber(cells[headerMap.spend]);
    if (!name || spend === null) continue; // 坏行跳过
    const ctrRaw = headerMap.ctr !== undefined ? toNumber(cells[headerMap.ctr]) : null;
    const convRaw = headerMap.conversions !== undefined ? toNumber(cells[headerMap.conversions]) : null;
    const row = {
      name,
      spend,
      ctr: ctrRaw === null ? 0 : ctrRaw,
      conversions: convRaw === null ? 0 : Math.round(convRaw),
    };
    const prev = byName.get(name);
    if (!prev) {
      byName.set(name, row);
    } else {
      // CTR 加权合并:(ctr1*spend1 + ctr2*spend2) / (spend1+spend2)
      const totalSpend = prev.spend + row.spend;
      const weightedCtr = totalSpend > 0
        ? (prev.ctr * prev.spend + row.ctr * row.spend) / totalSpend
        : 0;
      byName.set(name, {
        name,
        spend: totalSpend,
        ctr: Math.round(weightedCtr * 100) / 100,
        conversions: prev.conversions + row.conversions,
      });
    }
  }
  return [...byName.values()];
};

/** 落盘(目录自动创建);data 透传 platform/importedAt 元信息。返回 {ok, file|error} */
const savePerfRows = (file, rows, meta = {}) => {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const payload = {
      platform: String(meta.platform || ''),
      importedAt: String(meta.importedAt || new Date().toISOString()),
      rows: Array.isArray(rows) ? rows : [],
    };
    fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf-8');
    return { ok: true, file };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
};

/** 读取落盘报表;缺失/损坏 → {ok:false, rows:[]} 不抛 */
const loadPerfRows = (file) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const rows = Array.isArray(parsed?.rows)
      ? parsed.rows.filter((row) => row && typeof row.name === 'string')
      : [];
    return { ok: true, rows, platform: parsed?.platform || '', importedAt: parsed?.importedAt || '' };
  } catch {
    return { ok: false, rows: [], platform: '', importedAt: '' };
  }
};

/** rows → Map<素材名, row>(消费侧按素材名匹配组合/点);空入参 → 空 Map */
const matchByName = (rows) => {
  const map = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row && typeof row.name === 'string' && row.name) map.set(row.name, row);
  }
  return map;
};

/** 汇总:素材数/总消耗/加权平均 CTR/总转化 */
const perfSummary = (rows) => {
  const list = Array.isArray(rows) ? rows : [];
  const spend = list.reduce((sum, row) => sum + (Number(row?.spend) || 0), 0);
  const conversions = list.reduce((sum, row) => sum + (Number(row?.conversions) || 0), 0);
  const ctr = spend > 0
    ? list.reduce((sum, row) => sum + (Number(row?.ctr) || 0) * (Number(row?.spend) || 0), 0) / spend
    : 0;
  return {
    count: list.length,
    spend: Math.round(spend * 100) / 100,
    ctr: Math.round(ctr * 100) / 100,
    conversions,
  };
};

// ── W4.4 回流评分接入排序(与前端 hook-tiers.ts 同口径的镜像实现) ────────
const PERF_CTR_BASELINE = 1.5;
const PERF_CTR_GAIN = 20;
const PERF_SPEND_HALF = 250;

const clamp100 = (n) => Math.max(0, Math.min(100, n));

/** CTR 加成:rule + GAIN×(ctr/BASELINE − 1),钳位 0-100;ctr 非法/≤0 → 原分 */
const perfLiftedScore = (ruleScore, ctr) => {
  const base = Number.isFinite(ruleScore) ? ruleScore : 0;
  const c = Number(ctr);
  if (!Number.isFinite(c) || c <= 0) return clamp100(base);
  return clamp100(base + PERF_CTR_GAIN * (c / PERF_CTR_BASELINE - 1));
};

/** 消耗置信(0~1):spend/(spend+HALF);无消耗 → 0(完全不信回流) */
const perfConfidence = (spend) => {
  const s = Number(spend);
  if (!Number.isFinite(s) || s <= 0) return 0;
  return s / (s + PERF_SPEND_HALF);
};

/** 回流加权分 = 置信×CTR 加成分 + (1−置信)×规则分;无回流/无消耗 → 规则分 */
const perfWeightedTierScore = (ruleScore, perf, totalSpend) => {
  const base = Number.isFinite(ruleScore) ? ruleScore : 0;
  if (!perf || typeof perf.ctr !== 'number') return clamp100(base);
  const confidence = perfConfidence(totalSpend);
  if (confidence <= 0) return clamp100(base);
  const lifted = perfLiftedScore(base, perf.ctr);
  return clamp100(confidence * lifted + (1 - confidence) * base);
};

module.exports = {
  parsePerfCsv,
  savePerfRows,
  loadPerfRows,
  matchByName,
  perfSummary,
  perfLiftedScore,
  perfConfidence,
  perfWeightedTierScore,
};
