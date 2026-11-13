'use strict';

/**
 * 工程注册表（PRD F1）。
 * - 一个素材目录对应一个 projectId（目录规范化后的 SHA-256 前 8 位）；
 * - 每个工程的工作产物落在 <userData>/projects/<id>/，互不串扰；
 * - 注册表只存元数据（标题、素材目录、上次阶段、打开时间），产物不入注册表；
 * - 模块不依赖 electron，便于单测。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const readJsonSafe = (file, fallback) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};

/** 目录规范化：解析绝对路径、统一分隔符、去掉尾部斜杠；Windows 驱动器/路径不做大小写折叠（由 ID 哈希兜底区分）。 */
const normalizeSourceDir = (dir) => {
  const resolved = path.resolve(String(dir || '')).replace(/[\\/]+$/, '');
  return resolved;
};

/** 目录 → projectId：SHA-256 前 8 位，短且足够本地区分；相同目录必然同 ID。 */
const projectIdOf = (sourceDir) => {
  const norm = normalizeSourceDir(sourceDir);
  return crypto.createHash('sha256').update(norm, 'utf-8').digest('hex').slice(0, 8);
};

class ProjectRegistry {
  /**
   * @param {object} opts
   * @param {string} opts.dir - userData 目录；注册表写 dir/project-registry.json，工程产物目录 dir/projects/<id>
   */
  constructor({ dir } = {}) {
    if (!dir || typeof dir !== 'string') throw new Error('ProjectRegistry: dir 必填');
    this.dir = dir;
    this.projectsDir = path.join(dir, 'projects');
    this.file = path.join(dir, 'project-registry.json');
    const stored = readJsonSafe(this.file, { entries: {}, currentId: null });
    this.entries = stored && typeof stored.entries === 'object' && stored.entries !== null
      ? stored.entries
      : {};
    this.currentId = typeof stored.currentId === 'string' && stored.currentId ? stored.currentId : null;
  }

  persist() {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ entries: this.entries, currentId: this.currentId }, null, 2), 'utf-8');
    fs.renameSync(tmp, this.file);
  }

  /** 工程工作目录（产物根），不在这里创建；调用方需要时 mkdir recursive。 */
  workDir(projectId) {
    return path.join(this.projectsDir, projectId);
  }

  get(projectId) {
    return this.entries[projectId] || null;
  }

  current() {
    return this.currentId ? this.entries[this.currentId] || null : null;
  }

  list() {
    return Object.values(this.entries)
      .map((entry) => ({
        ...entry,
        workDir: this.workDir(entry.id),
      }))
      .sort((a, b) => String(b.lastOpenedAt || '').localeCompare(String(a.lastOpenedAt || '')));
  }

  create(sourceDir, patch = {}) {
    const normalized = normalizeSourceDir(sourceDir);
    if (!normalized) throw new Error('素材目录不能为空');
    const id = projectIdOf(normalized);
    const now = new Date().toISOString();
    const existing = this.entries[id];
    const entry = existing
      ? { ...existing, ...patch, sourceDir: normalized, updatedAt: now }
      : {
          id,
          sourceDir: normalized,
          title: String(patch.title || path.basename(normalized) || id),
          stage: 1,
          createdAt: now,
          lastOpenedAt: now,
          updatedAt: now,
        };
    if (patch.title !== undefined) entry.title = String(patch.title);
    if (patch.stage !== undefined) entry.stage = Number(patch.stage) || 1;
    this.entries[id] = entry;
    fs.mkdirSync(this.workDir(id), { recursive: true });
    this.currentId = id;
    this.persist();
    return entry;
  }

  open(projectId) {
    const entry = this.get(projectId);
    if (!entry) return null;
    entry.lastOpenedAt = new Date().toISOString();
    this.currentId = entry.id;
    this.persist();
    return entry;
  }

  update(projectId, patch = {}) {
    const entry = this.get(projectId);
    if (!entry) return null;
    const allowed = { title: patch.title, stage: patch.stage, canvas: patch.canvas,
      rightsConfirmedAt: patch.rightsConfirmedAt };
    for (const [key, value] of Object.entries(allowed)) {
      if (value !== undefined) entry[key] = value;
    }
    entry.updatedAt = new Date().toISOString();
    this.persist();
    return entry;
  }
}

module.exports = { ProjectRegistry, normalizeSourceDir, projectIdOf };
