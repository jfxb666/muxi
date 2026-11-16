'use strict';

/**
 * spec / result JSON 契约校验(照 01-启动说明 §3、m1-design §3)。
 * 纯函数、不依赖 electron:主进程写 spec.json 前调 validateSpec,
 * 读 result.json 后调 validateResult。
 */

/** spec 必填的字符串字段 */
const REQUIRED_STRING_FIELDS = [
  'jobId',
  'draftName',
  'materialDir',
  'endingDir',
  'draftOutputDir',
];

const { PARAM_SCHEMA } = require('./project-config.cjs');

/** 数值 target 字段 → schema 项（单一真源；默认值与范围都从这里取） */
const SCHEMA_BY_TARGET = new Map(
  PARAM_SCHEMA.filter((p) => p.target && p.type === 'number').map((p) => [p.target, p]),
);

const NUMERIC_FIELDS = [
  'timelineCount', 'minTotal', 'maxTotal', 'maxOverlapPct', 'endPad', 'startLead', 'endingSegmentCount',
];

/** spec 数值字段缺省默认值：逐字段取自 schema，不再各写一份 */
const NUMERIC_DEFAULTS = Object.fromEntries(
  NUMERIC_FIELDS.map((f) => [f, SCHEMA_BY_TARGET.get(f).default]),
);

/** 片尾段数常用档(横屏 4 段 / 竖屏 6 段);档外给警告不挡流程 */
const COMMON_ENDING_SEGMENT_COUNTS = new Set([2, 4, 6, 8]);

/** 时长软口径:常用 2–8 分钟(D-S5a);越界只警告,硬界仍由 schema 派生 0–600 */
const COMMON_TOTAL_SECONDS = { min: 120, max: 480 };

const isMissing = (value) => value === undefined || value === null;

/**
 * 校验切片 spec 并补齐默认值。
 * @param {object} spec - 主进程准备写入 spec.json 的对象
 * @returns {{ok: boolean, errors: string[], warnings: string[], spec: object}}
 *   ok=errors 为空;spec 为补完默认值的浅拷贝(入参不被修改)
 */
const validateSpec = (spec) => {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { ok: false, errors: ['spec 必须是对象'], warnings: [], spec: {} };
  }

  const errors = [];
  const warnings = [];

  // 必填字符串字段:缺 / 空 / 非字符串都算错
  for (const field of REQUIRED_STRING_FIELDS) {
    const value = spec[field];
    if (isMissing(value)) {
      errors.push(`spec.${field} 缺失`);
    } else if (typeof value !== 'string') {
      errors.push(`spec.${field} 必须是字符串`);
    } else if (value.trim() === '') {
      errors.push(`spec.${field} 不能为空字符串`);
    }
  }

  // workDir 可选,给了就必须是字符串
  if (!isMissing(spec.workDir) && typeof spec.workDir !== 'string') {
    errors.push('spec.workDir 必须是字符串');
  }

  // ffmpegPath/pythonPath 可选(主进程探测后补齐),给了就必须是字符串,
  // 否则坏值会一路传到 spawn 才爆
  if (!isMissing(spec.ffmpegPath) && typeof spec.ffmpegPath !== 'string') {
    errors.push('spec.ffmpegPath 必须是字符串');
  }
  if (!isMissing(spec.pythonPath) && typeof spec.pythonPath !== 'string') {
    errors.push('spec.pythonPath 必须是字符串');
  }

  // legacySplit 可选布尔(8.9 等旧版剪映兼容拆分),给了非布尔报错
  if (!isMissing(spec.legacySplit) && typeof spec.legacySplit !== 'boolean') {
    errors.push('spec.legacySplit 必须是布尔');
  }

  // MP4 直出(本轮新功能):renderMp4 可选布尔;mp4OutDir 可选字符串(空 = 草稿库同级 mp4/)
  if (!isMissing(spec.renderMp4) && typeof spec.renderMp4 !== 'boolean') {
    errors.push('spec.renderMp4 必须是布尔');
  }
  if (!isMissing(spec.mp4OutDir) && typeof spec.mp4OutDir !== 'string') {
    errors.push('spec.mp4OutDir 必须是字符串');
  }

  // projectConfig 可选(U1 参数中心随运行下发):给了必须是普通对象,坏值不进产线 spec.json
  if (!isMissing(spec.projectConfig) &&
      (typeof spec.projectConfig !== 'object' || Array.isArray(spec.projectConfig))) {
    errors.push('spec.projectConfig 必须是对象');
  }

  // projectWorkDir 可选(主进程注入的工程工作区):给了必须是字符串;
  // 渲染层不可控此字段,但坏值同样拦在 spawn 之前
  if (!isMissing(spec.projectWorkDir) && typeof spec.projectWorkDir !== 'string') {
    errors.push('spec.projectWorkDir 必须是字符串');
  }

  // combos 可选(阶段 3 勾选组合):给了必须是数组,每行含有限数值 no/startMs/endMs
  // 且 endMs > startMs(产线按 start/end 直接出片,坏行会导致计划错乱)
  if (!isMissing(spec.combos)) {
    if (!Array.isArray(spec.combos)) {
      errors.push('spec.combos 必须是数组');
    } else {
      spec.combos.forEach((row, index) => {
        const where = `spec.combos[${index}]`;
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          errors.push(`${where} 必须是对象`);
          return;
        }
        for (const field of ['no', 'startMs', 'endMs']) {
          if (typeof row[field] !== 'number' || !Number.isFinite(row[field])) {
            errors.push(`${where}.${field} 必须是有限数字`);
          }
        }
        if (
          typeof row.startMs === 'number' && Number.isFinite(row.startMs) &&
          typeof row.endMs === 'number' && Number.isFinite(row.endMs) &&
          row.endMs <= row.startMs
        ) {
          errors.push(`${where}.endMs 必须 > startMs`);
        }
      });
    }
  }

  // templateVideo 可选(T20 模板步):缺省/空串 = 不用模板,行为与无模板一致;
  // 给了就必须是字符串,否则坏值会一路传进产线子进程 argv
  if (!isMissing(spec.templateVideo) && typeof spec.templateVideo !== 'string') {
    errors.push('spec.templateVideo 必须是字符串');
  }

  // orientation 可选枚举:缺省 = follow(跟随素材);给了必须在白名单内
  const ORIENTATIONS = ['follow', 'portrait', 'landscape', 'square'];
  if (!isMissing(spec.orientation) && !ORIENTATIONS.includes(spec.orientation)) {
    errors.push(`spec.orientation 必须是 ${ORIENTATIONS.join('/')} 之一`);
  }

  // 片头/片尾模板(T4):可选路径,空串 = 不使用;给了必须是字符串(snake 与产线键一致)
  for (const field of ['head_template', 'tail_template']) {
    if (!isMissing(spec[field]) && typeof spec[field] !== 'string') {
      errors.push(`spec.${field} 必须是字符串(模板视频路径,空串=不使用)`);
    }
  }

  // 多模板池(U5d):可选字符串数组,顺序即配比;空数组 = 未启用,
  // 给了非数组或混入非字符串都算错,坏值会一路传进产线子进程 spec.json
  for (const field of ['head_templates', 'tail_templates']) {
    if (isMissing(spec[field])) continue;
    if (!Array.isArray(spec[field]) || !spec[field].every((item) => typeof item === 'string')) {
      errors.push(`spec.${field} 必须是字符串数组(多模板池,顺序即配比)`);
    }
  }

  // 轻随机变速(T6):可选枚举,缺省 = none
  const VIDEO_SPEEDS = ['none', 'random'];
  if (!isMissing(spec.video_speed) && !VIDEO_SPEEDS.includes(spec.video_speed)) {
    errors.push(`spec.video_speed 必须是 ${VIDEO_SPEEDS.join('/')} 之一`);
  }

  // 数值字段:缺省补默认;给了但不是有限数字则报错并按默认值继续,
  // 避免同字段连锁报错
  const numbers = {};
  for (const [field, defaultValue] of Object.entries(NUMERIC_DEFAULTS)) {
    const value = spec[field];
    if (isMissing(value)) {
      numbers[field] = defaultValue;
    } else if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(`spec.${field} 必须是数字`);
      numbers[field] = defaultValue;
    } else {
      numbers[field] = value;
    }
  }

  const { timelineCount, minTotal, maxTotal, maxOverlapPct, endPad, startLead, endingSegmentCount } =
    numbers;

  const rangeOf = (f) => SCHEMA_BY_TARGET.get(f);

  const tc = rangeOf('timelineCount');
  if (!Number.isInteger(timelineCount) || timelineCount < tc.min || timelineCount > tc.max) {
    errors.push(`spec.timelineCount 必须是 ${tc.min}–${tc.max} 的整数`);
  }
  const mi = rangeOf('minTotal');
  if (minTotal < mi.min || minTotal > mi.max) {
    errors.push(`spec.minTotal 必须在 ${mi.min}–${mi.max} 秒`);
  }
  // 硬界 0–600 与 minTotal 同源(schema);软口径 2–8 分钟只出 warning,不挡流程
  const ma = rangeOf('maxTotal');
  if (maxTotal < ma.min || maxTotal > ma.max) {
    errors.push(`spec.maxTotal 必须在 ${ma.min}–${ma.max} 秒`);
  }
  if (maxTotal < minTotal) {
    errors.push('spec.maxTotal 必须 ≥ minTotal(总时长上限不能小于下限)');
  }
  if (maxTotal < COMMON_TOTAL_SECONDS.min || maxTotal > COMMON_TOTAL_SECONDS.max) {
    warnings.push(
      `spec.maxTotal=${maxTotal} 超出常用 2–8 分钟口径(${COMMON_TOTAL_SECONDS.min}–${COMMON_TOTAL_SECONDS.max} 秒),请确认`,
    );
  }
  const mo = rangeOf('maxOverlapPct');
  if (maxOverlapPct < mo.min || maxOverlapPct > mo.max) {
    errors.push(`spec.maxOverlapPct 必须满足 ${mo.min} ≤ maxOverlapPct ≤ ${mo.max}`);
  }
  const ep = rangeOf('endPad');
  if (endPad < ep.min || endPad > ep.max) {
    errors.push(`spec.endPad 必须在 ${ep.min}–${ep.max} 秒(硬约束下限:句尾至少 0.35s 静音)`);
  }
  const sl = rangeOf('startLead');
  if (startLead < sl.min || startLead > sl.max) {
    errors.push(`spec.startLead 必须在 [${sl.min}, ${sl.max}] 区间(硬约束:起点偏差上限)`);
  }
  const es = rangeOf('endingSegmentCount');
  if (!Number.isInteger(endingSegmentCount) || endingSegmentCount < es.min || endingSegmentCount > es.max) {
    errors.push(`spec.endingSegmentCount 必须是 ${es.min}–${es.max} 的整数`);
  } else if (!COMMON_ENDING_SEGMENT_COUNTS.has(endingSegmentCount)) {
    warnings.push(
      `spec.endingSegmentCount=${endingSegmentCount} 不在常用档 {2, 4, 6, 8}(横屏 4 段 / 竖屏 6 段),请确认`,
    );
  }

  // normalized = 入参浅拷贝 + 补完默认值;未知字段(ffmpegPath 等)原样保留
  const normalized = { ...spec, ...numbers };

  return { ok: errors.length === 0, errors, warnings, spec: normalized };
};

/**
 * 校验 Python 产线写出的 result.json。
 * @param {object} result - result.json 的解析结果
 * @returns {{ok: boolean, errors: string[]}}
 */
const validateResult = (result) => {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    return { ok: false, errors: ['result 必须是对象'] };
  }

  const errors = [];

  // ok 字段本身必须是布尔,否则只报这一条,不做后续字段检查
  if (typeof result.ok !== 'boolean') {
    errors.push('result.ok 必须是布尔');
    return { ok: false, errors };
  }

  if (result.ok === true) {
    // 成功形态:draftPath / planTsv 必须是非空字符串,timelines ≥ 0
    for (const field of ['draftPath', 'planTsv']) {
      const value = result[field];
      if (isMissing(value)) {
        errors.push(`result.${field} 缺失`);
      } else if (typeof value !== 'string') {
        errors.push(`result.${field} 必须是字符串`);
      } else if (value.trim() === '') {
        errors.push(`result.${field} 不能为空字符串`);
      }
    }
    if (
      typeof result.timelines !== 'number' ||
      !Number.isFinite(result.timelines) ||
      result.timelines < 0
    ) {
      errors.push('result.timelines 必须是 ≥ 0 的数字');
    }
  } else {
    // 失败形态:error 必须是非空字符串(空串也算缺失)
    const value = result.error;
    if (isMissing(value)) {
      errors.push('result.error 缺失(失败结果必须带错误说明)');
    } else if (typeof value !== 'string') {
      errors.push('result.error 必须是字符串');
    } else if (value.trim() === '') {
      errors.push('result.error 不能为空字符串');
    }
  }

  // warnings 可选,但只要给了就必须是字符串数组(向前兼容,不要求其他字段)
  if (!isMissing(result.warnings)) {
    if (!Array.isArray(result.warnings)) {
      errors.push('result.warnings 必须是数组');
    } else if (result.warnings.some((item) => typeof item !== 'string')) {
      errors.push('result.warnings 元素必须是字符串');
    }
  }

  return { ok: errors.length === 0, errors };
};

module.exports = {
  validateSpec,
  validateResult,
  NUMERIC_DEFAULTS,
  COMMON_ENDING_SEGMENT_COUNTS,
};
