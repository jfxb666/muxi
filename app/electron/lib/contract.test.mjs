import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSpec, validateResult } from './contract.cjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PARAM_SCHEMA } = require('./project-config.cjs');
const NUMERIC_BY_TARGET = new Map(
  PARAM_SCHEMA.filter((p) => p.target && p.type === 'number').map((p) => [p.target, p]),
);

/** 合法 spec(全字段,照 01-启动说明 §3 样例缩写) */
const baseSpec = () => ({
  jobId: '1108-shenzong',
  draftName: '1108-沈总的掌心宠-原创-达',
  materialDir: 'D:/原素材/1108/沈总的掌心宠',
  endingDir: 'D:/片尾/片尾',
  draftOutputDir: 'D:/草稿/JianyingPro Drafts',
  workDir: 'E:/work/1108-shenzong',
  timelineCount: 20,
  minTotal: 120,
  maxTotal: 300,
  maxOverlapPct: 65,
  endPad: 0.35,
  startLead: 0.04,
  endingSegmentCount: 6,
});

/** 最小合法 spec(只带必填字符串字段) */
const minSpec = () => ({
  jobId: '1108-shenzong',
  draftName: '1108-沈总的掌心宠-原创-达',
  materialDir: 'D:/原素材/1108/沈总的掌心宠',
  endingDir: 'D:/片尾/片尾',
  draftOutputDir: 'D:/草稿/JianyingPro Drafts',
});

/** 合法 result(ok=true 形态,照 01-启动说明 §3 样例) */
const okResult = () => ({
  ok: true,
  draftPath: 'D:/草稿/JianyingPro Drafts/1108-沈总的掌心宠-原创-达',
  planTsv: 'E:/work/1108-shenzong/plan.tsv',
  timelines: 20,
  warnings: ['第3↔4条重叠 65.5%，已回退起点'],
});

// ---------- validateSpec ----------

test('validateSpec: 合法 spec(全字段)→ ok true 且 normalized 数值原样', () => {
  const spec = baseSpec();
  const r = validateSpec(spec);
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.spec.timelineCount, 20);
  assert.equal(r.spec.minTotal, 120);
  assert.equal(r.spec.maxTotal, 300);
  assert.equal(r.spec.maxOverlapPct, 65);
  assert.equal(r.spec.endPad, 0.35);
  assert.equal(r.spec.startLead, 0.04);
  assert.equal(r.spec.endingSegmentCount, 6);
  assert.equal(r.spec.jobId, '1108-shenzong');
  assert.equal(r.spec.workDir, 'E:/work/1108-shenzong');
});

test('validateSpec: 额外字段(ffmpegPath/pythonPath)原样保留', () => {
  const spec = { ...baseSpec(), ffmpegPath: 'E:/tools/ffmpeg/bin/ffmpeg.exe', pythonPath: 'E:/tools/pyenv/.venv/Scripts/python.exe' };
  const r = validateSpec(spec);
  assert.equal(r.ok, true);
  assert.equal(r.spec.ffmpegPath, 'E:/tools/ffmpeg/bin/ffmpeg.exe');
  assert.equal(r.spec.pythonPath, 'E:/tools/pyenv/.venv/Scripts/python.exe');
});

test('validateSpec: 最小合法 spec → 默认值补齐(20/120/300/65/0.35/0.04/6)', () => {
  const spec = minSpec();
  const r = validateSpec(spec);
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.spec.timelineCount, 20);
  assert.equal(r.spec.minTotal, 120);
  assert.equal(r.spec.maxTotal, 300);
  assert.equal(r.spec.maxOverlapPct, 65);
  assert.equal(r.spec.endPad, 0.35);
  assert.equal(r.spec.startLead, 0.04);
  assert.equal(r.spec.endingSegmentCount, 6);
  // normalized 是浅拷贝,不污染入参
  assert.equal(spec.timelineCount, undefined);
  assert.equal(spec.endPad, undefined);
});

test('validateSpec: orientation 合法枚举放行,缺省合法,非法值报错(T3 画幅策略)', () => {
  // 缺省 = follow(跟随素材),不报错
  const missing = validateSpec(minSpec());
  assert.equal(missing.ok, true);
  // 四个合法枚举都放行
  for (const o of ['follow', 'portrait', 'landscape', 'square']) {
    const r = validateSpec({ ...minSpec(), orientation: o });
    assert.equal(r.ok, true, `orientation=${o} 应放行`);
    assert.deepEqual(r.errors, []);
  }
  // 非法值报错并点名枚举
  const bad = validateSpec({ ...minSpec(), orientation: 'diagonal' });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes('orientation')), `errors: ${bad.errors.join('; ')}`);
});

test('validateSpec: head_template/tail_template 空串合法,非字符串报错(T4 模板)', () => {
  const r = validateSpec({ ...minSpec(), head_template: 'D:/lib/head.mp4', tail_template: '' });
  assert.equal(r.ok, true);
  const bad = validateSpec({ ...minSpec(), head_template: 42 });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes('head_template')), `errors: ${bad.errors.join('; ')}`);
  const badTail = validateSpec({ ...minSpec(), tail_template: [] });
  assert.equal(badTail.ok, false);
  assert.ok(badTail.errors.some((e) => e.includes('tail_template')));
});

test('validateSpec: projectConfig 可选,必须是普通对象(U1 参数中心随运行下发)', () => {
  // 缺省与合法对象都放行
  assert.equal(validateSpec(minSpec()).ok, true);
  const ok = validateSpec({ ...minSpec(), projectConfig: { llmModel: 'glm-5.3-flash' } });
  assert.equal(ok.ok, true, ok.errors.join('; '));
  // 非对象 / 数组拒绝
  for (const bad of ['oops', 42, [], true]) {
    const r = validateSpec({ ...minSpec(), projectConfig: bad });
    assert.equal(r.ok, false, `projectConfig=${JSON.stringify(bad)} 应拒绝`);
    assert.ok(r.errors.some((e) => e.includes('projectConfig')), r.errors.join('; '));
  }
});

test('validateSpec: video_speed 枚举白名单(T6 轻随机变速)', () => {
  assert.equal(validateSpec({ ...minSpec(), video_speed: 'none' }).ok, true);
  assert.equal(validateSpec({ ...minSpec(), video_speed: 'random' }).ok, true);
  const bad = validateSpec({ ...minSpec(), video_speed: 'fast' });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes('video_speed')));
});

test('validateSpec: 缺 jobId → ok false,errors 含字段名', () => {
  const spec = baseSpec();
  delete spec.jobId;
  const r = validateSpec(spec);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('jobId')), `errors 里应有 jobId: ${r.errors.join('; ')}`);
});

test('validateSpec: 缺 materialDir → ok false,errors 含字段名', () => {
  const spec = baseSpec();
  delete spec.materialDir;
  const r = validateSpec(spec);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('materialDir')), `errors 里应有 materialDir: ${r.errors.join('; ')}`);
});

test('validateSpec: 必填字段空串 / 非字符串 → ok false 且 errors 含字段名', () => {
  const empty = validateSpec({ ...baseSpec(), jobId: '   ' });
  assert.equal(empty.ok, false);
  assert.ok(empty.errors.some((e) => e.includes('jobId')));

  const notString = validateSpec({ ...baseSpec(), draftName: 123 });
  assert.equal(notString.ok, false);
  assert.ok(notString.errors.some((e) => e.includes('draftName')));
});

test('validateSpec: workDir 缺省合法;非字符串报错', () => {
  const without = validateSpec({ ...baseSpec(), workDir: undefined });
  assert.equal(without.ok, true);
  assert.equal(without.spec.workDir, undefined);

  const bad = validateSpec({ ...baseSpec(), workDir: 42 });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes('workDir')));
});

test('validateSpec: endPad 0.2 → fail;0.35 → pass(硬约束边界)', () => {
  const low = validateSpec({ ...baseSpec(), endPad: 0.2 });
  assert.equal(low.ok, false);
  assert.ok(low.errors.some((e) => e.includes('endPad')));

  const edge = validateSpec({ ...baseSpec(), endPad: 0.35 });
  assert.equal(edge.ok, true);
  assert.equal(edge.spec.endPad, 0.35);
});

test('validateSpec: startLead 0.08 → fail;0.05 → pass;0 → fail(硬约束)', () => {
  const high = validateSpec({ ...baseSpec(), startLead: 0.08 });
  assert.equal(high.ok, false);
  assert.ok(high.errors.some((e) => e.includes('startLead')));

  const edge = validateSpec({ ...baseSpec(), startLead: 0.05 });
  assert.equal(edge.ok, true);

  const zero = validateSpec({ ...baseSpec(), startLead: 0 });
  assert.equal(zero.ok, false);
});

test('validateSpec: minTotal 350 > maxTotal 300 → fail', () => {
  const r = validateSpec({ ...baseSpec(), minTotal: 350, maxTotal: 300 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.length > 0);
});

test('validateSpec: minTotal 0 → pass;负值 → fail（拉拽条 0–10 分钟）', () => {
  assert.equal(validateSpec({ ...baseSpec(), minTotal: 0, maxTotal: 60 }).ok, true);
  const r = validateSpec({ ...baseSpec(), minTotal: -10 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('minTotal')));
});

test('validateSpec: timelineCount 0 / 3.5 / 501 → fail;1 / 500 → pass（范围来自 schema）', () => {
  for (const bad of [0, 3.5, 501, -5]) {
    const r = validateSpec({ ...baseSpec(), timelineCount: bad });
    assert.equal(r.ok, false, `timelineCount=${bad} 应 fail`);
    assert.ok(r.errors.some((e) => e.includes('timelineCount')));
  }
  assert.equal(validateSpec({ ...baseSpec(), timelineCount: 1 }).ok, true);
  assert.equal(validateSpec({ ...baseSpec(), timelineCount: 500 }).ok, true);
});

test('validateSpec: maxOverlapPct 0 / 65 → pass;-1 / 100 → fail', () => {
  assert.equal(validateSpec({ ...baseSpec(), maxOverlapPct: 0 }).ok, true);
  assert.equal(validateSpec({ ...baseSpec(), maxOverlapPct: 65 }).ok, true);
  const neg = validateSpec({ ...baseSpec(), maxOverlapPct: -1 });
  assert.equal(neg.ok, false);
  assert.ok(neg.errors.some((e) => e.includes('maxOverlapPct')));
  const hundred = validateSpec({ ...baseSpec(), maxOverlapPct: 100 });
  assert.equal(hundred.ok, false);
});

test('validateSpec: 数值字段传非数字(字符串/NaN)→ fail 且含字段名', () => {
  const str = validateSpec({ ...baseSpec(), timelineCount: '20' });
  assert.equal(str.ok, false);
  assert.ok(str.errors.some((e) => e.includes('timelineCount')));

  const nan = validateSpec({ ...baseSpec(), endPad: Number.NaN });
  assert.equal(nan.ok, false);
  assert.ok(nan.errors.some((e) => e.includes('endPad')));
});

test('validateSpec: endingSegmentCount 5 → ok true 但 warnings 非空', () => {
  const r = validateSpec({ ...baseSpec(), endingSegmentCount: 5 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.length > 0, '5 不在常用档 {2,4,6,8},应有警告');
  assert.ok(r.warnings.some((w) => w.includes('endingSegmentCount')));
});

test('validateSpec: endingSegmentCount 4 / 6 / 2 / 8 → ok 且 warnings 空', () => {
  for (const count of [2, 4, 6, 8]) {
    const r = validateSpec({ ...baseSpec(), endingSegmentCount: count });
    assert.equal(r.ok, true, `endingSegmentCount=${count} 应 pass`);
    assert.deepEqual(r.warnings, []);
    assert.equal(r.spec.endingSegmentCount, count);
  }
});

test('validateSpec: endingSegmentCount 0 / 3.5 → fail(非法段数)', () => {
  const zero = validateSpec({ ...baseSpec(), endingSegmentCount: 0 });
  assert.equal(zero.ok, false);
  assert.ok(zero.errors.some((e) => e.includes('endingSegmentCount')));

  const frac = validateSpec({ ...baseSpec(), endingSegmentCount: 3.5 });
  assert.equal(frac.ok, false);
});

test('validateSpec: 传 null / 非对象 → ok false', () => {
  assert.equal(validateSpec(null).ok, false);
  assert.equal(validateSpec('spec').ok, false);
  assert.equal(validateSpec([1, 2]).ok, false);
});

// ---------- validateResult ----------

test('validateResult: ok=true 全字段 → pass', () => {
  const r = validateResult(okResult());
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
});

test('validateResult: ok=true 无 warnings(可选)→ pass', () => {
  const result = okResult();
  delete result.warnings;
  const r = validateResult(result);
  assert.equal(r.ok, true);
});

test('validateResult: ok=true 额外字段缺失(snapshotPath 等)不报错 → pass', () => {
  const r = validateResult(okResult());
  assert.equal('snapshotPath' in okResult(), false);
  assert.equal(r.ok, true);
});

test('validateResult: ok=true 缺 draftPath → fail,errors 含 draftPath', () => {
  const result = okResult();
  delete result.draftPath;
  const r = validateResult(result);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('draftPath')));
});

test('validateResult: ok=true draftPath 空串 → fail', () => {
  const r = validateResult({ ...okResult(), draftPath: '' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('draftPath')));
});

test('validateResult: ok=true 缺 planTsv / timelines 非法 → fail', () => {
  const noTsv = validateResult({ ...okResult(), planTsv: undefined });
  assert.equal(noTsv.ok, false);
  assert.ok(noTsv.errors.some((e) => e.includes('planTsv')));

  const negTimelines = validateResult({ ...okResult(), timelines: -1 });
  assert.equal(negTimelines.ok, false);
  assert.ok(negTimelines.errors.some((e) => e.includes('timelines')));

  const strTimelines = validateResult({ ...okResult(), timelines: '20' });
  assert.equal(strTimelines.ok, false);
});

test('validateResult: ok=false 带 error → pass', () => {
  const r = validateResult({ ok: false, error: '04_validate_plan 退出码 2\nstderr 尾部…' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
});

test('validateResult: ok=false 缺 error → fail,errors 含 error', () => {
  const r = validateResult({ ok: false });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('error')));
});

test('validateResult: ok=false error 空串 → fail(空串也算缺失)', () => {
  const r = validateResult({ ok: false, error: '' });
  assert.equal(r.ok, false);
});

test('validateResult: ok 非布尔 → fail 且提示 result.ok 必须是布尔', () => {
  for (const bad of ['true', 1, null, undefined]) {
    const r = validateResult({ ...okResult(), ok: bad });
    assert.equal(r.ok, false, `ok=${String(bad)} 应 fail`);
    assert.ok(r.errors.some((e) => e.includes('result.ok 必须是布尔')), `errors: ${r.errors.join('; ')}`);
  }
});

test('validateResult: warnings 传字符串(非数组)→ fail', () => {
  const r = validateResult({ ...okResult(), warnings: '第3↔4条重叠' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('warnings')));
});

test('validateResult: warnings 元素非字符串 → fail', () => {
  const r = validateResult({ ...okResult(), warnings: ['ok', 3] });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('warnings')));
});

test('validateResult: ok=false 时 warnings 非法同样报错', () => {
  const r = validateResult({ ok: false, error: 'boom', warnings: 'not-array' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('warnings')));
});

test('validateResult: 传 null / 非对象 → fail', () => {
  assert.equal(validateResult(null).ok, false);
  assert.equal(validateResult('result').ok, false);
});

test('validateSpec: ffmpegPath/pythonPath 给了非字符串 → error', () => {
  const r = validateSpec({ ...baseSpec(), ffmpegPath: 123, pythonPath: true });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('ffmpegPath')));
  assert.ok(r.errors.some((e) => e.includes('pythonPath')));
});

test('validateSpec: ffmpegPath/pythonPath 合法字符串或缺省 → 通过', () => {
  const withPaths = validateSpec({ ...baseSpec(), ffmpegPath: 'C:\\ffmpeg\\bin\\ffmpeg.exe', pythonPath: 'C:\\py\\python.exe' });
  assert.equal(withPaths.ok, true);
  const minimal = validateSpec(minSpec());
  assert.equal(minimal.ok, true);
});

test('validateSpec: templateVideo 可选 —— 缺省/空串(不用模板)合法;非字符串报错', () => {
  // 缺省:合法且 normalized 不补造该字段(与 Python 侧「缺省 = 无模板」同口径)
  const absent = validateSpec(minSpec());
  assert.equal(absent.ok, true);
  assert.equal(absent.spec.templateVideo, undefined);

  // 空串 = 不用模板,合法(run_pipeline 按「空 → 无模板」处理)
  const empty = validateSpec({ ...baseSpec(), templateVideo: '' });
  assert.equal(empty.ok, true);
  assert.equal(empty.spec.templateVideo, '');

  // 给了非字符串 → 报错(坏值不许一路传到 spawn 才爆)
  const bad = validateSpec({ ...baseSpec(), templateVideo: 42 });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes('templateVideo')), `errors: ${bad.errors.join('; ')}`);

  // 合法路径原样保留
  const ok = validateSpec({ ...baseSpec(), templateVideo: 'E:/素材/template.mp4' });
  assert.equal(ok.ok, true);
  assert.equal(ok.spec.templateVideo, 'E:/素材/template.mp4');
});

test('SSOT: validateSpec 补的默认值逐字段 === schema 默认值', () => {
  const r = validateSpec(minSpec());
  assert.equal(r.ok, true);
  for (const field of ['timelineCount', 'minTotal', 'maxTotal', 'maxOverlapPct', 'endPad', 'startLead', 'endingSegmentCount']) {
    assert.equal(r.spec[field], NUMERIC_BY_TARGET.get(field).default, `${field} 默认值必须来自 schema`);
  }
});

test('SSOT: 非关系数值字段 schema 上界通过、上界+step 失败', () => {
  for (const field of ['timelineCount', 'maxOverlapPct', 'endPad', 'startLead', 'endingSegmentCount']) {
    const item = NUMERIC_BY_TARGET.get(field);
    const step = item.step || 1;
    assert.equal(validateSpec({ ...baseSpec(), [field]: item.max }).ok, true, `${field}=${item.max} 应通过`);
    assert.equal(validateSpec({ ...baseSpec(), [field]: item.max + step }).ok, false, `${field}=${item.max + step} 应失败`);
  }
});

test('validateSpec: maxTotal 软口径 —— <120 / >480 只出 warning 且 ok 不变;硬界 601 → fail（D-S5a）', () => {
  // 常用口径边界(含端点):无 warning
  for (const edge of [120, 300, 480]) {
    const r = validateSpec({ ...baseSpec(), maxTotal: edge });
    assert.equal(r.ok, true, `maxTotal=${edge} 应通过`);
    assert.deepEqual(r.warnings, [], `maxTotal=${edge} 不应有 warning`);
  }

  // 软口径外、硬界(0–600)内:只警告,不挡流程
  const low = validateSpec({ ...baseSpec(), minTotal: 60, maxTotal: 119 });
  assert.equal(low.ok, true, 'maxTotal=119 在硬界内应放行');
  assert.deepEqual(low.errors, []);
  assert.ok(low.warnings.some((w) => w.includes('maxTotal')), `warnings: ${low.warnings.join('; ')}`);
  assert.ok(low.warnings.some((w) => w.includes('2–8 分钟')), 'warning 文案应点名常用口径');

  const high = validateSpec({ ...baseSpec(), maxTotal: 590 });
  assert.equal(high.ok, true, 'maxTotal=590 在硬界内应放行');
  assert.ok(high.warnings.some((w) => w.includes('maxTotal')), `warnings: ${high.warnings.join('; ')}`);

  // 硬界外:挡流程(error),不是 warning
  const over = validateSpec({ ...baseSpec(), maxTotal: 601 });
  assert.equal(over.ok, false);
  assert.ok(over.errors.some((e) => e.includes('maxTotal')), `errors: ${over.errors.join('; ')}`);
});
