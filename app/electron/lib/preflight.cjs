'use strict';

/**
 * 预检真算(M2 / T15):从产线产物 + coverage.json + 片尾探测 + 环境位实算 10 项预检。
 * 前 7 项素材/环境类(分辨率混档 / 片尾尺寸 / BGM 集 / 帧率 / 竖屏片尾 / 草稿可写 / 磁盘),
 * 后 3 项编排类(结尾句重复 / 相邻重叠 / 片尾复用率)——口径见 02-PRD.md §17。
 * T20 增第 11 项 template-video(可选):仅 spec 选了模板视频(input.templateVideo 非空)才输出,
 * 探 pix_fmt 判 alpha 三态(带 alpha 可直叠 / 无 alpha 走纯黑底抠图 / 不可探测)。
 *
 * 纯 node,不 import electron,除 probeEndings / probeTemplateVideo(均可注入假探测)外不做 IO:
 * - 数据齐不齐由调用方(main.cjs IPC)负责收集;
 * - 缺数据折成该项 warn + unrun 标记 + detail「未运行…(数据缺失)」,绝不抛异常、绝不造 pass,
 *   也绝不把「产线尚未运行」误判成失败而锁死流程;
 * - 三态口径:pass 通过 / warn 警告 / fail 阻断(02-PRD.md §17.1),只有真实业务失败才是 fail;
 * - 顶层 runState:not-run(产物整体缺失) / ready(已可判定),unrunCount 为依赖产线产物的未判定项数。
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const media = require('./media.cjs');

// ---------------------------------------------------------------------------
// 阈值(具名常量,出处注释;不许散落在分支里)
// ---------------------------------------------------------------------------

/** 相邻重叠软上限 60%:02-PRD.md「默认参数」——相邻两条正片重叠 ≤ 60%(超过转警告)。 */
const OVERLAP_WARN_RATIO = 0.6;
/** 相邻重叠硬上限 65%:03-现状与坑位.md §坑位——相邻重叠上限 65%,实测 65.5% 出过翻车案例。 */
const OVERLAP_FAIL_RATIO = 0.65;
/** 片尾复用 ≤ 6 次/段:02-PRD.md 验收表「片尾复用率合理:每段平均引用 ≤ 6 次/段」,汇总条 >6 转警告色。 */
const TAIL_REUSE_WARN = 6;
/** 片尾复用 > 8 次/段 判失败:PRD 只给 6 次警告色;同一片尾 8 次以上判重风险显著升高,取硬线(工程决定,PRD 无此值)。 */
const TAIL_REUSE_FAIL = 8;
/** 混档 1–2px 可对齐裁切:02-PRD.md §17.2「对齐裁切 1–2px,不改 scale」。 */
const ALIGN_CUT_MAX_PX = 2;
/** 磁盘 <10GB 警告 / <1GB 失败:与 envcheck.cjs buildDiskCheck 同口径(同一套建稿盘健康线)。 */
const DISK_WARN_GB = 10;
const DISK_FAIL_GB = 1;
/** 片尾段数探测上限:与 auto_planner.py MAX_TAIL_SEGMENTS=12 同口径(防瞎扫)。 */
const MAX_TAIL_SEGMENTS = 12;
/**
 * 模板 pix_fmt 判「素材自带 alpha」的子串口径(T20 任务书定死:含 rgba|argb|yuva 即带 alpha)。
 * 注意:这只是预检提示,硬门在产线 template 步;template_extract.py 的 ALPHA_PIX_FMTS 集合更全,
 * 此处偏窄只会对 bgra/pal8 等罕见格式给出保守 warn,不会给出假 pass。
 */
const TEMPLATE_ALPHA_PIX_FMT_RE = /rgba|argb|yuva/;

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** 宽松取数:有限数字原样,纯数字字符串转数字,其余 → null */
const toFinite = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

/** 集号显示:n 缺失显示 ? */
const fmtN = (n) => (n === null || n === undefined ? '?' : String(n));

const makeItem = (id, label, status, detail) => ({ id, label, status, detail });

/**
 * 「数据缺失」不是「检查失败」:产线没跑时这些项根本没有被判定过。
 * 折成 warn + unrun,并如实写明「未运行」,既不造 pass 也不误触发 E-1510 阻断。
 */
const unrunItem = (id, label, reason) => ({
  ...makeItem(id, label, 'warn', `未运行:${reason}(数据缺失,请先运行产线)`),
  unrun: true,
});

/** 与 envcheck.cjs summarize 同口径:有 fail → fail,有 warn → warn,否则 pass。 */
const summarizeItems = (items) => {
  let pass = 0;
  let warn = 0;
  let fail = 0;
  for (const item of items) {
    if (item.status === 'pass') pass += 1;
    else if (item.status === 'warn') warn += 1;
    else fail += 1;
  }
  return { pass, warn, fail, worst: fail > 0 ? 'fail' : warn > 0 ? 'warn' : 'pass' };
};

/** artifacts 整体不可用(workDir 缺失 / ok:false)→ null;内部字段仍可能各自为 null。 */
const normalizeArtifacts = (artifacts) => {
  if (!isPlainObject(artifacts) || artifacts.ok === false) return null;
  const plan = isPlainObject(artifacts.plan) && artifacts.plan.ok !== false ? artifacts.plan : null;
  const offsets =
    isPlainObject(artifacts.offsets) && artifacts.offsets.ok !== false ? artifacts.offsets : null;
  return {
    plan,
    rows: plan && Array.isArray(plan.rows) ? plan.rows : [],
    offsets,
    files: offsets && Array.isArray(offsets.files) ? offsets.files : [],
    specDraft: isPlainObject(artifacts.specDraft) ? artifacts.specDraft : null,
  };
};

/**
 * 分辨率众数:同票数取高最大 / 宽最大。
 * 与 auto_planner.py pick_canvas_fps 完全同口径(画布 = 分辨率档众数)。
 * @returns {{w:number,h:number,count:number}|null}
 */
const whMode = (files) => {
  const counter = new Map();
  for (const f of files) {
    const w = toFinite(f && f.w);
    const h = toFinite(f && f.h);
    if (w === null || h === null || w <= 0 || h <= 0) continue;
    const key = `${Math.round(w)}x${Math.round(h)}`;
    counter.set(key, (counter.get(key) || 0) + 1);
  }
  let best = null;
  for (const [key, count] of counter) {
    const dash = key.indexOf('x');
    const w = Number(key.slice(0, dash));
    const h = Number(key.slice(dash + 1));
    if (
      !best ||
      count > best.count ||
      (count === best.count && (h > best.h || (h === best.h && w > best.w)))
    ) {
      best = { w, h, count };
    }
  }
  return best;
};

/** 帧率众数:按 3 位小数量化(与 pick_canvas_fps 一致),同票数取高值。@returns {{fps:number,count:number}|null} */
const fpsMode = (files) => {
  const counter = new Map();
  for (const f of files) {
    const fps = toFinite(f && f.fps);
    if (fps === null || fps <= 0) continue;
    const key = Math.round(fps * 1000) / 1000;
    counter.set(key, (counter.get(key) || 0) + 1);
  }
  let best = null;
  for (const [fps, count] of counter) {
    if (!best || count > best.count || (count === best.count && fps > best.fps)) {
      best = { fps, count };
    }
  }
  return best;
};

/**
 * 画布:spec_draft.canvas 有效则用(产线权威值),否则退回 offsets w/h 众数。
 * @returns {{w:number,h:number,source:'spec_draft'|'offsets_mode'}|null}
 */
const resolveCanvas = (a) => {
  const canvas = a && a.specDraft && isPlainObject(a.specDraft.canvas) ? a.specDraft.canvas : null;
  const w = toFinite(canvas && canvas.width);
  const h = toFinite(canvas && canvas.height);
  if (w !== null && h !== null && w > 0 && h > 0) {
    return { w: Math.round(w), h: Math.round(h), source: 'spec_draft' };
  }
  const mode = a ? whMode(a.files) : null;
  if (mode) return { w: mode.w, h: mode.h, source: 'offsets_mode' };
  return null;
};

// ---------------------------------------------------------------------------
// 片尾探测(main.cjs IPC 调用;probeVideoFn 可注入便于测试)
// ---------------------------------------------------------------------------

/**
 * 探测片尾目录 `<endingRoot>/1.mp4..12.mp4`:断号即止(与产线 probe_tail_durations 同口径),
 * 单文件 ffprobe 失败记 {file, ok:false} 继续下一个(文件在而探测败 ≠ 目录断号)。
 * @param {string} endingRoot - config.paths.endingRoot
 * @param {string} ffprobePath - detectFfmpeg(config).ffprobe.path
 * @param {Function} [probeVideoFn] - 默认 media.probeVideo;测试注入假实现
 * @returns {Promise<Array<{file:string,ok:boolean,w:number|null,h:number|null,dur:number|null,error:string}>|null>}
 *   endingRoot 为空 / 目录不存在 / 无 ffprobe → null(调用方传 null → 预检该项「未探测片尾」)。
 */
const probeEndings = async (endingRoot, ffprobePath, probeVideoFn) => {
  const root = typeof endingRoot === 'string' ? endingRoot.trim() : '';
  if (!root || !ffprobePath) return null;
  let isDir = false;
  try {
    isDir = fs.statSync(root).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) return null;

  const probe = probeVideoFn || media.probeVideo;
  const probes = [];
  for (let i = 1; i <= MAX_TAIL_SEGMENTS; i += 1) {
    const file = `${i}.mp4`;
    const full = path.join(root, file);
    if (!fs.existsSync(full)) break; // 断号即止
    const result = await probe(full, ffprobePath);
    const ok = Boolean(result && result.ok);
    probes.push({
      file,
      ok,
      w: ok ? toFinite(result.width) : null,
      h: ok ? toFinite(result.height) : null,
      dur: ok ? toFinite(result.duration) : null,
      error: ok ? '' : String((result && result.error) || '探测失败'),
    });
  }
  return probes;
};

/**
 * 探测模板视频 pix_fmt(T20,任务书定死的 argv,与 template_extract.py probe_video 同款 show_entries):
 *   ffprobe -v error -select_streams v:0 -show_entries stream=pix_fmt,width,height -of csv=p=0 <file>
 * csv=p=0 输出单行「pix_fmt,width,height」。默认 spawnSync(单文件 ffprobe 毫秒级,预检在
 * main.cjs IPC handler 里同步跑);runFn 可注入便于测试。
 * @param {string} videoPath - 模板视频绝对路径
 * @param {string} ffprobePath - ffprobe 全路径
 * @param {Function} [runFn] - 注入点:(argv) => {status, stdout, stderr}
 * @returns {{ok:true, pixFmt:string, width:number|null, height:number|null}|{ok:false, error:string}}
 */
const probeTemplateVideo = (videoPath, ffprobePath, runFn) => {
  const run =
    runFn || ((argv) => spawnSync(argv[0], argv.slice(1), { encoding: 'utf-8', windowsHide: true }));
  const argv = [
    String(ffprobePath),
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=pix_fmt,width,height',
    '-of',
    'csv=p=0',
    String(videoPath),
  ];
  let res;
  try {
    res = run(argv);
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
  if (!res || res.status !== 0) {
    const spawnMsg = res && res.error ? String(res.error.message || res.error) : '';
    const stderrMsg = res && typeof res.stderr === 'string' ? res.stderr.trim().slice(-200) : '';
    const why = spawnMsg || stderrMsg || `ffprobe 退出码 ${res ? res.status : '无输出'}`;
    return { ok: false, error: why };
  }
  const line = (String(res.stdout || '').trim().split(/\r?\n/)[0] || '').trim();
  const parts = line.split(',');
  const pixFmt = (parts[0] || '').trim();
  if (!pixFmt) {
    return { ok: false, error: 'ffprobe 输出缺 pix_fmt(无视频流或输出为空)' };
  }
  return {
    ok: true,
    pixFmt,
    width: Number(parts[1]) || null,
    height: Number(parts[2]) || null,
  };
};

// ---------------------------------------------------------------------------
// 各检查项(素材/环境 7 项)
// ---------------------------------------------------------------------------

/** 1. res-mix 分辨率混档:offsets w/h 众数为画布,非众数档列出。 */
const checkResMix = (a) => {
  const id = 'res-mix';
  const label = '素材分辨率混档';
  if (!a || a.files.length === 0) {
    return unrunItem(id, label, '无探测数据:offsets.json 缺失或无分集');
  }
  const mode = whMode(a.files);
  if (!mode) {
    return unrunItem(id, label, '无探测数据:全部分集未探测到分辨率');
  }
  const outliers = [];
  let unprobed = 0;
  for (const f of a.files) {
    const w = toFinite(f && f.w);
    const h = toFinite(f && f.h);
    if (w === null || h === null) {
      unprobed += 1;
      continue;
    }
    const rw = Math.round(w);
    const rh = Math.round(h);
    if (rw !== mode.w || rh !== mode.h) {
      outliers.push({
        n: f && f.n,
        w: rw,
        h: rh,
        diff: Math.max(Math.abs(rw - mode.w), Math.abs(rh - mode.h)),
      });
    }
  }
  if (outliers.length === 0) {
    return makeItem(
      id,
      label,
      'pass',
      `${a.files.length - unprobed} 集全部为 ${mode.w}×${mode.h} 画布档${
        unprobed > 0 ? `(${unprobed} 集未探测到分辨率)` : ''
      }`,
    );
  }
  const list = outliers.map((o) => `E${fmtN(o.n)} ${o.w}×${o.h}`).join('、');
  const maxDiff = Math.max(...outliers.map((o) => o.diff));
  if (maxDiff <= ALIGN_CUT_MAX_PX) {
    return makeItem(
      id,
      label,
      'warn',
      `${list} 与画布 ${mode.w}×${mode.h} 差 ${maxDiff}px:可对齐裁切归一(不改 scale,归一化副本不可删)`,
    );
  }
  return makeItem(
    id,
    label,
    'warn',
    `${list} 与画布 ${mode.w}×${mode.h} 分辨率档不同(最大差 ${maxDiff}px),建稿时需缩放/裁切归一到画布`,
  );
};

/** 2. ending-size 片尾尺寸差:endingProbes 与画布比。 */
const checkEndingSize = (a, ctx) => {
  const id = 'ending-size';
  const label = '片尾尺寸与画布不一致';
  const probes = ctx.endingProbes;
  if (!Array.isArray(probes)) {
    return makeItem(id, label, 'warn', '未探测片尾:片尾目录未配置、不存在或缺 ffprobe(数据缺失)');
  }
  if (probes.length === 0) {
    return makeItem(id, label, 'warn', '片尾目录里没有片尾文件(1.mp4..N.mp4 均不存在)(数据缺失)');
  }
  const okProbes = probes.filter((p) => p && p.ok);
  if (okProbes.length === 0) {
    const firstError = probes.find((p) => p && p.error);
    return makeItem(
      id,
      label,
      'fail',
      `片尾探测全部失败(${probes.length} 个):${(firstError && firstError.error) || 'ffprobe 全部退出非零'}`,
    );
  }
  const canvas = resolveCanvas(a);
  if (!canvas) {
    return makeItem(
      id,
      label,
      'warn',
      '画布未知(spec_draft 与 offsets 均无分辨率),无法比对片尾尺寸(数据缺失)',
    );
  }
  const diffs = [];
  for (const p of okProbes) {
    const w = toFinite(p.w);
    const h = toFinite(p.h);
    if (w === null || h === null) continue; // 探测 ok 但缺尺寸,跳过不造差异
    const rw = Math.round(w);
    const rh = Math.round(h);
    if (rw !== canvas.w || rh !== canvas.h) {
      diffs.push({ file: p.file || '?', w: rw, h: rh, dw: rw - canvas.w, dh: rh - canvas.h });
    }
  }
  if (diffs.length === 0) {
    return makeItem(
      id,
      label,
      'pass',
      `${okProbes.length} 段片尾尺寸与画布 ${canvas.w}×${canvas.h} 一致`,
    );
  }
  const list = diffs
    .map((d) => `${d.file} ${d.w}×${d.h}(宽 ${d.dw >= 0 ? '+' : ''}${d.dw}px / 高 ${d.dh >= 0 ? '+' : ''}${d.dh}px)`)
    .join('、');
  return makeItem(
    id,
    label,
    'warn',
    `${list} 与画布 ${canvas.w}×${canvas.h} 不一致;建稿时等比缩放 + 短边留边,不裁内容`,
  );
};

/** 3. bgm-sets BGM 集:coverage.json 里 bgm=true 的集列出。 */
const checkBgmSets = (a, ctx) => {
  const id = 'bgm-sets';
  const label = 'BGM 集(无人声集)';
  const coverage = ctx.coverage;
  if (!isPlainObject(coverage)) {
    return makeItem(id, label, 'warn', '无 coverage.json(未运行产线或旧版产物,音频分析未落盘)(数据缺失)');
  }
  const entries = Array.isArray(coverage.files) ? coverage.files : [];
  if (entries.length === 0) {
    return makeItem(id, label, 'warn', 'coverage.json 无分集音频数据(数据缺失)');
  }
  if (coverage.all_bgm === true) {
    // 偏离 PRD §17.2(PRD 对 BGM 集整体定为警告):整剧无人声时音频句尾判据全局失效,
    // 出片必切半句,属阻断级,故收紧为 fail(单/少数 BGM 集仍按 PRD 给 warn)。
    return makeItem(
      id,
      label,
      'fail',
      `整剧 ${entries.length} 集几乎只有 BGM、无人声,句尾判定不可靠(止点避让解除,不建议出片)`,
    );
  }
  const bgmEntries = entries.filter((e) => e && e.bgm === true);
  if (bgmEntries.length === 0) {
    return makeItem(id, label, 'pass', `${entries.length} 集均有人声覆盖,可正常收口`);
  }
  const list = bgmEntries
    .map((e) => {
      const cov = toFinite(e.coverage);
      const pct = cov === null ? '' : `(人声覆盖 ${(cov * 100).toFixed(1)}%,< 10% 判 BGM 集)`;
      if (e.error || cov === null) {
        return `E${fmtN(e && e.n)} 音频分析失败${e.error ? `:${String(e.error).slice(0, 60)}` : ''},按无人声处理`;
      }
      return `E${fmtN(e && e.n)} ${pct}`;
    })
    .join('、');
  return makeItem(
    id,
    label,
    'warn',
    `${bgmEntries.length} 集判 BGM(不可收口,结尾落点回退字幕分组):${list}`,
  );
};

/** 4. fps-mix 帧率不一致:offsets fps 众数外档列出。 */
const checkFpsMix = (a) => {
  const id = 'fps-mix';
  const label = '素材帧率不一致';
  if (!a || a.files.length === 0) {
    return unrunItem(id, label, '无探测数据:offsets.json 缺失或无分集');
  }
  const mode = fpsMode(a.files);
  if (!mode) {
    return unrunItem(id, label, '无探测数据:全部分集未探测到帧率');
  }
  const outliers = [];
  let unprobed = 0;
  for (const f of a.files) {
    const fps = toFinite(f && f.fps);
    if (fps === null || fps <= 0) {
      unprobed += 1;
      continue;
    }
    const key = Math.round(fps * 1000) / 1000;
    if (key !== mode.fps) outliers.push({ n: f && f.n, fps: key });
  }
  if (outliers.length === 0) {
    return makeItem(
      id,
      label,
      'pass',
      `${a.files.length - unprobed} 集帧率一致(${mode.fps.toFixed(2)}fps)${
        unprobed > 0 ? `(${unprobed} 集未探测到帧率)` : ''
      }`,
    );
  }
  const list = outliers.map((o) => `E${fmtN(o.n)} ${o.fps.toFixed(2)}fps`).join('、');
  return makeItem(
    id,
    label,
    'warn',
    `${outliers.length} 集帧率 ${list} 与众数 ${mode.fps.toFixed(2)}fps 不同;切点按源片时间码重算,不补帧不改速`,
  );
};

/** 5. ending-portrait 竖屏片尾缺失:画布竖屏而片尾无竖屏 → fail。
 * 偏离 PRD §17.2(该项 PRD 定为警告):竖屏素材配横屏片尾会直接破坏片尾画幅,属阻断级,故收紧为 fail。 */
const checkEndingPortrait = (a, ctx) => {
  const id = 'ending-portrait';
  const label = '竖屏片尾缺失';
  const canvas = resolveCanvas(a);
  if (!canvas) {
    return makeItem(id, label, 'warn', '画布未知,无法判定是否需要竖屏片尾(数据缺失)');
  }
  const probes = ctx.endingProbes;
  if (canvas.h <= canvas.w) {
    // 横屏项目:本项恒通过(PRD §17.2 横屏为通过)
    const okCount = Array.isArray(probes) ? probes.filter((p) => p && p.ok).length : null;
    return makeItem(
      id,
      label,
      'pass',
      `画布 ${canvas.w}×${canvas.h} 为横屏,不要求竖屏片尾${
        okCount === null ? '(片尾未探测)' : `(横屏片尾 ${okCount} 段)`
      }`,
    );
  }
  if (!Array.isArray(probes)) {
    return makeItem(
      id,
      label,
      'fail',
      `画布 ${canvas.w}×${canvas.h} 为竖屏,但片尾未探测(目录未配置或缺 ffprobe),无法确认 9:16 片尾`,
    );
  }
  const okProbes = probes.filter((p) => p && p.ok);
  if (okProbes.length === 0) {
    return makeItem(
      id,
      label,
      'fail',
      `画布 ${canvas.w}×${canvas.h} 为竖屏,片尾探测全部失败/无片尾文件,竖屏建稿前必须先补 9:16 片尾`,
    );
  }
  const portrait = okProbes.filter((p) => {
    const w = toFinite(p.w);
    const h = toFinite(p.h);
    return w !== null && h !== null && h > w;
  });
  if (portrait.length === 0) {
    return makeItem(
      id,
      label,
      'fail',
      `画布 ${canvas.w}×${canvas.h} 为竖屏,片尾 ${okProbes.length} 段全部为横屏,没有 9:16 竖屏片尾(缺失会阻断建稿)`,
    );
  }
  return makeItem(
    id,
    label,
    'pass',
    `竖屏片尾 ${portrait.length} 段已就绪(共 ${okProbes.length} 段,画布 ${canvas.w}×${canvas.h})`,
  );
};

/** 6. draft-writable 草稿目录可写:envBits.draftWritable 透传三态。 */
const checkDraftWritable = (ctx) => {
  const id = 'draft-writable';
  const label = '草稿目录可写';
  const bit = ctx.envBits && isPlainObject(ctx.envBits) ? ctx.envBits.draftWritable : null;
  if (!isPlainObject(bit) || typeof bit.ok !== 'boolean') {
    return makeItem(id, label, 'warn', '数据缺失:未做草稿目录可写检测');
  }
  const where = bit.dir ? `(${bit.dir})` : '';
  if (bit.ok) {
    return makeItem(id, label, 'pass', `草稿目录写入探测通过${where}`);
  }
  return makeItem(id, label, 'fail', `草稿目录不可写${where}:${bit.error || '写入探测失败'}`);
};

/** 7. disk 磁盘剩余空间:envBits.disk.freeGb,<10GB 警告 / <1GB 失败。 */
const checkDisk = (ctx) => {
  const id = 'disk';
  const label = '磁盘剩余空间';
  const bit = ctx.envBits && isPlainObject(ctx.envBits) ? ctx.envBits.disk : null;
  const freeGb = isPlainObject(bit) ? toFinite(bit.freeGb) : null;
  if (freeGb === null || freeGb < 0) {
    return makeItem(id, label, 'warn', '数据缺失:未取到磁盘余量(statfs 失败)');
  }
  if (freeGb < DISK_FAIL_GB) {
    return makeItem(id, label, 'fail', `剩余空间仅 ${freeGb.toFixed(2)} GB(< 1GB,建稿可能失败)`);
  }
  if (freeGb < DISK_WARN_GB) {
    return makeItem(id, label, 'warn', `剩余空间 ${freeGb.toFixed(1)} GB(< 10GB,偏紧)`);
  }
  return makeItem(id, label, 'pass', `剩余 ${freeGb.toFixed(1)} GB(阈值 ≥ 10GB)`);
};

// ---------------------------------------------------------------------------
// 各检查项(编排 3 项)
// ---------------------------------------------------------------------------

/** 8. dup-endings 结尾句重复:plan.rows 的 endq 两两相同 → fail 列条号。
 * 偏离 PRD §17.3(PRD 定为警告+兜底重排候选):M2 无候选重排通道,重复结尾句只能靠建稿前阻断,故收紧为 fail。 */
const checkDupEndings = (a) => {
  const id = 'dup-endings';
  const label = '结尾句重复';
  if (!a || a.rows.length === 0) {
    return unrunItem(id, label, '无切点:plan.tsv 缺失或 0 行');
  }
  const groups = new Map();
  let empty = 0;
  a.rows.forEach((row, index) => {
    const endq = typeof row.endq === 'string' ? row.endq.trim() : '';
    if (!endq) {
      empty += 1;
      return;
    }
    if (!groups.has(endq)) groups.set(endq, []);
    groups.get(endq).push({ no: row.no, index: index + 1 });
  });
  if (groups.size === 0) {
    return makeItem(id, label, 'warn', '无结尾句数据:plan.tsv 的 endq 列全为空(数据缺失)');
  }
  const dups = [...groups.entries()].filter(([, list]) => list.length > 1);
  if (dups.length === 0) {
    return makeItem(
      id,
      label,
      'pass',
      `${groups.size}/${a.rows.length} 条结尾句互不重复${empty > 0 ? `(${empty} 条 endq 为空不计)` : ''}`,
    );
  }
  const list = dups
    .map(([endq, list]) => `T${list.map((r) => r.index).join('/')} 同句「${endq.slice(0, 16)}」`)
    .join('、');
  return makeItem(
    id,
    label,
    'fail',
    `${dups.length} 组结尾句重复:${list};建稿前先在切点表换成次选落点,不自动改写台词`,
  );
};

/** 9. overlap 相邻重叠:相邻两切点交集 / min(主片长)。主片长按 plan end−start 近似(含片尾,口径注明)。 */
const checkOverlap = (a) => {
  const id = 'overlap';
  const label = '相邻切点重叠';
  if (!a || a.rows.length === 0) {
    return unrunItem(id, label, '无切点:plan.tsv 缺失或 0 行');
  }
  if (a.rows.length === 1) {
    return makeItem(id, label, 'pass', '仅 1 条切点,无相邻对');
  }
  const hot = [];
  let maxRatio = 0;
  for (let i = 1; i < a.rows.length; i += 1) {
    const prev = a.rows[i - 1];
    const curr = a.rows[i];
    const durPrev = toFinite(prev.end) - toFinite(prev.start);
    const durCurr = toFinite(curr.end) - toFinite(curr.start);
    const denom = Math.min(durPrev, durCurr);
    if (!(denom > 0)) continue; // 退化行(0 长)不参与
    const overlap = Math.max(
      0,
      Math.min(toFinite(prev.end), toFinite(curr.end)) -
        Math.max(toFinite(prev.start), toFinite(curr.start)),
    );
    const ratio = overlap / denom;
    if (ratio > maxRatio) maxRatio = ratio;
    if (ratio > OVERLAP_WARN_RATIO) {
      hot.push({ i, prev: prev.no, curr: curr.no, pct: ratio * 100 });
    }
  }
  const caliber = '(主片长按 plan end−start 近似,含片尾)';
  if (hot.length === 0) {
    return makeItem(
      id,
      label,
      'pass',
      `${a.rows.length - 1} 对相邻切点最大重叠 ${(maxRatio * 100).toFixed(1)}%,阈值 ≤ 60%${caliber}`,
    );
  }
  const list = hot.map((h) => `T${h.i}↔T${h.i + 1}(第${fmtN(h.prev)}/${fmtN(h.curr)}条)重叠 ${h.pct.toFixed(1)}%`).join('、');
  const worst = Math.max(...hot.map((h) => h.pct));
  if (worst > OVERLAP_FAIL_RATIO * 100) {
    return makeItem(
      id,
      label,
      'fail',
      `${hot.length} 对相邻切点重叠超 60%:${list};超 65% 硬上限,后一条起点需顺延${caliber}`,
    );
  }
  return makeItem(
    id,
    label,
    'warn',
    `${hot.length} 对相邻切点重叠超 60%:${list};后一条起点顺延收口${caliber}`,
  );
};

/** 10. tail-reuse 片尾复用率:tail 列每段次数,>6 次/段 warn,>8 fail。 */
const checkTailReuse = (a) => {
  const id = 'tail-reuse';
  const label = '片尾复用率';
  if (!a || a.rows.length === 0) {
    return unrunItem(id, label, '无切点:plan.tsv 缺失或 0 行');
  }
  const counts = new Map();
  let unassigned = 0;
  for (const row of a.rows) {
    const m = typeof row.tail === 'string' ? row.tail.match(/(\d+)/) : null;
    if (!m) {
      unassigned += 1;
      continue;
    }
    const seg = Number(m[1]);
    counts.set(seg, (counts.get(seg) || 0) + 1);
  }
  if (counts.size === 0) {
    return makeItem(id, label, 'warn', '无片尾分配数据:plan.tsv 的 tail 列全为空(数据缺失)');
  }
  const pairs = [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0]);
  const maxCount = pairs[0][1];
  const usedCount = a.rows.length - unassigned;
  const avg = usedCount / counts.size;
  const head = `片尾 t${pairs[0][0]} 被引用 ${maxCount} 次/段(最高),平均 ${avg.toFixed(1)} 次/段,共 ${counts.size} 段被引用`;
  // 口径偏离 PRD §14.2(「每段平均引用 ≤6」):判级用最高单段次数而非平均——
  // 平均达标但单段爆表(如 12 条全堆一段)同样会被平台判重,单段峰值才是判重风险面;平均值在 detail 里如实展示。
  if (maxCount > TAIL_REUSE_FAIL) {
    return makeItem(
      id,
      label,
      'fail',
      `${head};超过 ${TAIL_REUSE_FAIL} 次/段硬线,同段重复过多会被平台判重,先增加片尾段数`,
    );
  }
  if (maxCount > TAIL_REUSE_WARN) {
    return makeItem(
      id,
      label,
      'warn',
      `${head};超过 ${TAIL_REUSE_WARN} 次/段警告线,同一片尾重复过多会被判重,建议增加段数`,
    );
  }
  return makeItem(id, label, 'pass', `${head};阈值 ≤ ${TAIL_REUSE_WARN} 次/段`);
};

// ---------------------------------------------------------------------------
// 第 11 项(可选,T20)
// ---------------------------------------------------------------------------

/**
 * 11. template-video 模板视频 alpha 预检:ffprobe 探 pix_fmt 三态。
 * 仅 input.templateVideo 非空才输出该项(不选模板 = 该项不出现在 items 里,行为与 M2 完全一致):
 * - pix_fmt 含 rgba|argb|yuva → pass「模板带 alpha,可直接叠加」;
 * - 其他(yuv420p 等)→ warn「无 alpha:产线将按纯黑底抠图路线,字幕带冲突在 template 步硬校验」;
 * - 探测失败/文件不存在/缺 ffprobe → warn「模板视频不可探测:…」。
 * probe 注入点 input.templateProbeFn(测试);缺省用 probeTemplateVideo(spawnSync)。
 */
const checkTemplateVideo = (ctx) => {
  const id = 'template-video';
  const label = '模板视频可叠加';
  const video = typeof ctx.templateVideo === 'string' ? ctx.templateVideo.trim() : '';
  if (!video) return null; // 不选模板:不输出该项
  if (!fs.existsSync(video)) {
    return makeItem(id, label, 'warn', `模板视频不可探测: 文件不存在(${video})`);
  }
  const ffprobePath = typeof ctx.ffprobePath === 'string' ? ctx.ffprobePath.trim() : '';
  if (!ffprobePath) {
    return makeItem(id, label, 'warn', `模板视频不可探测: 缺 ffprobe,无法探 pix_fmt(${video})`);
  }
  const probeFn =
    typeof ctx.templateProbeFn === 'function' ? ctx.templateProbeFn : probeTemplateVideo;
  let probe = null;
  try {
    probe = probeFn(video, ffprobePath);
  } catch (error) {
    return makeItem(id, label, 'warn', `模板视频不可探测: ${String((error && error.message) || error)}`);
  }
  if (!isPlainObject(probe) || probe.ok !== true) {
    const why = isPlainObject(probe) ? String(probe.error || 'ffprobe 探测失败') : '探测无结果';
    return makeItem(id, label, 'warn', `模板视频不可探测: ${why}`);
  }
  const pixFmt = String(probe.pixFmt || '');
  if (TEMPLATE_ALPHA_PIX_FMT_RE.test(pixFmt)) {
    return makeItem(id, label, 'pass', `模板带 alpha(pix_fmt=${pixFmt}),可直接叠加`);
  }
  return makeItem(
    id,
    label,
    'warn',
    `无 alpha(pix_fmt=${pixFmt}):产线将按纯黑底抠图路线,字幕带冲突在 template 步硬校验`,
  );
};

// ---------------------------------------------------------------------------
// 总检
// ---------------------------------------------------------------------------

/**
 * 计算预检报告。输入缺失一律折成 warn+unrun,不抛、不造 pass、不误判为 fail。
 * @param {object} input
 * @param {object|null} input.artifacts - collectArtifacts(lastWorkDir) 的返回
 * @param {object|null} input.coverage - workDir/coverage.json 解析结果 {files:[{n,coverage,bgm,error?}],all_bgm}
 * @param {Array|null} input.endingProbes - probeEndings() 的返回(未探测 → null)
 * @param {object|null} input.envBits - {draftWritable:{ok,error,dir?}|null, disk:{freeGb}|null}
 * @param {string} [input.ffprobePath] - 预留:片尾探测由调用方经 probeEndings 完成;template-video 项用它探 pix_fmt
 * @param {string} [input.templateVideo] - 模板视频路径(T20);非空才输出第 11 项 template-video
 * @param {Function} [input.templateProbeFn] - template-video 探测注入点(测试用),缺省 probeTemplateVideo
 * @returns {{items:Array<{id,label,status,detail,unrun?}>, summary:{pass,warn,fail,worst}, runState:'not-run'|'ready', unrunCount:number}}
 */
const computePreflight = (input) => {
  const ctx = isPlainObject(input) ? input : {};
  // artifacts 归一也在防线内:字段带毒(getter 抛错)时折成 null,走「数据缺失」而不是炸总检
  let a = null;
  try {
    a = normalizeArtifacts(ctx.artifacts);
  } catch {
    a = null;
  }

  const builders = [
    () => checkResMix(a),
    () => checkEndingSize(a, ctx),
    () => checkBgmSets(a, ctx),
    () => checkFpsMix(a),
    () => checkEndingPortrait(a, ctx),
    () => checkDraftWritable(ctx),
    () => checkDisk(ctx),
    () => checkDupEndings(a),
    () => checkOverlap(a),
    () => checkTailReuse(a),
    () => checkTemplateVideo(ctx), // T20:可选第 11 项,不选模板返回 null(不出现在 items)
  ];

  const items = builders
    .map((build, index) => {
      try {
        return build();
      } catch (error) {
        return makeItem(
          `item-${index + 1}`,
          `预检项 ${index + 1}`,
          'fail',
          `检测项内部异常: ${String((error && error.message) || error)}`,
        );
      }
    })
    .filter(Boolean); // 只有显式「不选模板」的 template-video 返回 null,其余项永不返回 null

  // 产线整体未跑(artifacts.ok=false / 无 artifacts / 归一后为 null)才算 not-run;
  // 跑过但单个产物缺失属 ready 下的「数据缺失」warn,不冒充未运行、也不阻断。
  const artifactsUnavailable = !isPlainObject(ctx.artifacts) || ctx.artifacts.ok === false;
  const runState = artifactsUnavailable || a === null ? 'not-run' : 'ready';
  const unrunCount = items.filter((item) => item.unrun === true).length;
  return { items, summary: summarizeItems(items), runState, unrunCount };
};

module.exports = {
  OVERLAP_WARN_RATIO,
  OVERLAP_FAIL_RATIO,
  TAIL_REUSE_WARN,
  TAIL_REUSE_FAIL,
  ALIGN_CUT_MAX_PX,
  DISK_WARN_GB,
  DISK_FAIL_GB,
  MAX_TAIL_SEGMENTS,
  TEMPLATE_ALPHA_PIX_FMT_RE,
  whMode,
  fpsMode,
  resolveCanvas,
  probeEndings,
  probeTemplateVideo,
  computePreflight,
};
