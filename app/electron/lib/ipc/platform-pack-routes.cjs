'use strict';

/**
 * W4.1 平台适配出包路由:desktop:platform-pack
 * - 输入:{ platform, combos: [{no,startMs,endMs,startEpisode,endEpisode,narration,hookType,...}], projectName }
 *   combos 由渲染层从 estimate.combos 传入(勾选集),hookType 取结尾点 hook_type(渲染层映射)。
 * - 行为:校验每条组合对平台规格的合规性 → 生成标题/话题/meta → 写 <workDir>/platform-pack/<platform>/ 目录:
 *   每条一个子目录 packDirName(no_range_剧名),内含 meta.json + title.txt。
 *   真实媒体转码仍由产线 renderMp4 / 草稿导出负责;本路由只做「规格校验 + 出包目录 + 文案落盘」。
 * - 纯 node 依赖 fs/path + platform-pack.cjs 纯函数;错误折进返回值不抛。
 */

const fs = require('node:fs');
const path = require('node:path');
const {
  PLATFORM_SPECS,
  validateForPlatform,
  buildPackMeta,
  packDirName,
} = require('../platform-pack.cjs');
const { buildCoverPlan } = require('../cover-overlay.cjs');

const readJsonSafe = (file, fallback) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};

const registerPlatformPackRoutes = ({ ipcMain, registry }) => {
  ipcMain.handle('desktop:platform-pack', async (_event, payload = {}) => {
    const platform = String(payload.platform || '').trim();
    const projectName = String(payload.projectName || '').trim();
    const combos = Array.isArray(payload.combos) ? payload.combos : [];
    if (!PLATFORM_SPECS[platform]) {
      return { ok: false, reason: `未知平台「${platform || '(空)'}」`, items: [] };
    }
    if (!combos.length) {
      return { ok: false, reason: '没有勾选任何组合，请先在成片工位勾选要出包的条目', items: [] };
    }
    const current = registry?.current?.();
    if (!current) return { ok: false, reason: '尚未打开工程', items: [] };
    const workDir = registry.workDir(current.id);

    // 分辨率探测:首条组合的起始集做代表(同剧同源分辨率);ffprobe 不可用则 null(校验只提醒不拦)
    let resolution = null;
    const offsets = readJsonSafe(path.join(workDir, 'offsets.json'), null);
    const files = Array.isArray(offsets?.files) ? offsets.files : [];
    const firstEpisode = Number(combos[0]?.startEpisode) || 1;
    const firstFile = files.find((f) => Number(f?.n) === firstEpisode);
    const extension = String(firstFile?.name || '').match(/\.[a-z0-9]+$/i)?.[0] || '.mp4';
    const mediaPath = firstFile?.name
      ? path.join(current.sourceDir, String(firstFile.name))
      : path.join(current.sourceDir, `${firstEpisode}${extension}`);
    if (fs.existsSync(mediaPath) && typeof payload.probeVideo === 'function') {
      try {
        const probe = await payload.probeVideo(mediaPath);
        if (probe?.ok && probe.width && probe.height) {
          resolution = { width: probe.width, height: probe.height };
        }
      } catch { /* 探测失败按未知分辨率处理 */ }
    }

    const root = path.join(workDir, 'platform-pack', platform);
    try { fs.mkdirSync(root, { recursive: true }); } catch (error) {
      return { ok: false, reason: `创建出包目录失败: ${String((error && error.message) || error)}`, items: [] };
    }

    const items = [];
    let invalid = 0;
    // W4.2 封面随出包落盘:covers = { comboNo: file };coverPlans 供渲染层回显布局
    const covers = {};
    const coverPlans = covers ? [] : null;
    const coversDir = covers ? path.join(root, 'covers') : null;
    if (coversDir) {
      try { fs.mkdirSync(coversDir, { recursive: true }); } catch { /* covers 失败不拦出包 */ }
    }
    for (const combo of combos) {
      const validation = validateForPlatform(combo, platform, resolution);
      if (!validation.ok) invalid += 1;
      const meta = buildPackMeta(combo, {
        platform, projectName,
        width: resolution?.width, height: resolution?.height,
      });
      const dir = path.join(root, packDirName(combo, projectName));
      let written = false;
      let writeError = '';
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf-8');
        fs.writeFileSync(path.join(dir, 'title.txt'), `${meta.title}\n\n${meta.topics.map((t) => `#${t.replace(/^#/, '')}`).join(' ')}`, 'utf-8');
        // W4.2 封面:渲染层传入的组合带 coverFrame(sampleFrames 帧)与 coverTemplate 时落 covers/
        if (covers && combo.coverFrame) {
          const plan = buildCoverPlan(
            { ...combo, title: meta.title, topics: meta.topics },
            combo.coverFrame,
            combo.coverTemplate,
          );
          if (plan.ok && typeof combo.coverFrame.url === 'string' && combo.coverFrame.url.startsWith('data:image/')) {
            try {
              const base64 = combo.coverFrame.url.slice(combo.coverFrame.url.indexOf(',') + 1);
              fs.writeFileSync(path.join(coversDir, plan.fileName), Buffer.from(base64, 'base64'));
              covers[plan.comboNo] = path.join(coversDir, plan.fileName);
              coverPlans.push({ comboNo: plan.comboNo, fileName: plan.fileName, templateId: plan.templateId, titleText: plan.titleText, topicText: plan.topicText });
            } catch { /* 单张封面失败不拦出包 */ }
          }
        }
        written = true;
      } catch (error) {
        writeError = String((error && error.message) || error);
      }
      items.push({
        comboNo: Number(combo?.no) || 0,
        dir,
        title: meta.title,
        topics: meta.topics,
        valid: validation.ok,
        suggestions: validation.suggestions,
        written,
        ...(covers && covers[Number(combo?.no)] ? { cover: covers[Number(combo?.no)] } : {}),
        ...(writeError ? { error: writeError } : {}),
      });
    }

    return {
      ok: items.some((item) => item.written),
      platform,
      platformLabel: PLATFORM_SPECS[platform].label,
      packRoot: root,
      resolution,
      invalidCount: invalid,
      items,
      ...(covers ? { coverCount: Object.keys(covers).length, coverPlans } : {}),
      reason: items.some((item) => item.written)
        ? (invalid ? `${invalid} 条不满足平台规格,已给出修正建议` : '')
        : '出包目录写入失败',
    };
  });
};

module.exports = { registerPlatformPackRoutes };
