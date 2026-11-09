import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const preflight = require('./preflight.cjs');

const {
  OVERLAP_WARN_RATIO,
  OVERLAP_FAIL_RATIO,
  TAIL_REUSE_WARN,
  TAIL_REUSE_FAIL,
  ALIGN_CUT_MAX_PX,
  DISK_WARN_GB,
  DISK_FAIL_GB,
  MAX_TAIL_SEGMENTS,
  whMode,
  fpsMode,
  resolveCanvas,
  probeEndings,
  probeTemplateVideo,
  computePreflight,
} = preflight;

const here = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// 夹具:合成 artifacts / coverage / endingProbes / envBits
// ---------------------------------------------------------------------------

const file = (n, w, h, fps, extra = {}) => ({
  n,
  dur: 120,
  start: (n - 1) * 120,
  name: `E${String(n).padStart(2, '0')}.mp4`,
  w,
  h,
  fps,
  ...extra,
});

const row = (no, start, end, tail, endq) => ({
  no,
  start,
  end,
  tail,
  title: `剧-${String(no).padStart(2, '0')}`,
  open: `开头第${no}句`,
  endq,
});

const artifactsOf = ({ files, rows, canvas } = {}) => ({
  ok: true,
  workDir: 'X:\\work',
  plan: rows === null ? null : { ok: true, rows: rows ?? [], skipped: 0 },
  offsets: files === null ? null : { ok: true, files: files ?? [], total: 240 },
  subs: null,
  specDraft: canvas ? { canvas } : null,
  result: null,
  missing: [],
});

const endingProbe = (file, w, h, ok = true, extra = {}) => ({
  file,
  ok,
  w: ok ? w : null,
  h: ok ? h : null,
  dur: ok ? 5 : null,
  error: ok ? '' : 'ffprobe 退出码 1',
  ...extra,
});

const envBitsOf = (over = {}) => ({
  draftWritable: { ok: true, error: '', dir: 'D:\\JianYingDrafts' },
  disk: { freeGb: 200 },
  ...over,
});

/** 全绿基线:两集 1920×1080/25fps、画布一致、片尾一致、coverage 正常、编排干净、环境健康 */
const goodInput = () => ({
  artifacts: artifactsOf({
    files: [file(1, 1920, 1080, 25), file(2, 1920, 1080, 25)],
    rows: [
      row(1, 0, 60, 't1', '他终于说出了真相'),
      row(2, 60, 120, 't2', '她转身离开了城市'),
    ],
    canvas: { width: 1920, height: 1080 },
  }),
  coverage: {
    files: [
      { n: 1, coverage: 0.42, bgm: false },
      { n: 2, coverage: 0.38, bgm: false },
    ],
    all_bgm: false,
  },
  endingProbes: [endingProbe('1.mp4', 1920, 1080), endingProbe('2.mp4', 1920, 1080)],
  envBits: envBitsOf(),
  ffprobePath: 'ffprobe',
});

const itemOf = (report, id) => report.items.find((item) => item.id === id);
const statusOf = (report, id) => {
  const item = itemOf(report, id);
  assert.ok(item, `缺少检查项 ${id}`);
  return item.status;
};

// ---------------------------------------------------------------------------
// 常量导出
// ---------------------------------------------------------------------------

describe('阈值常量与出处', () => {
  it('重叠 60% 警告 / 65% 失败(PRD 默认参数 + 03 坑位)', () => {
    assert.equal(OVERLAP_WARN_RATIO, 0.6);
    assert.equal(OVERLAP_FAIL_RATIO, 0.65);
  });

  it('片尾复用 6 次警告 / 8 次失败(PRD 验收 ≤6 次/段)', () => {
    assert.equal(TAIL_REUSE_WARN, 6);
    assert.equal(TAIL_REUSE_FAIL, 8);
  });

  it('对齐裁切 2px / 磁盘 10GB·1GB / 片尾探测上限 12', () => {
    assert.equal(ALIGN_CUT_MAX_PX, 2);
    assert.equal(DISK_WARN_GB, 10);
    assert.equal(DISK_FAIL_GB, 1);
    assert.equal(MAX_TAIL_SEGMENTS, 12);
  });
});

// ---------------------------------------------------------------------------
// 纯函数:众数与画布
// ---------------------------------------------------------------------------

describe('whMode / fpsMode / resolveCanvas', () => {
  it('分辨率众数:同票数取高最大/宽最大(与 pick_canvas_fps 同口径)', () => {
    assert.deepEqual(whMode([file(1, 1920, 1080), file(2, 1280, 720), file(3, 1280, 720)]), {
      w: 1280,
      h: 720,
      count: 2,
    });
    // 1920×1080 与 1080×1920 各一票 → 取 h 大者
    assert.deepEqual(whMode([file(1, 1920, 1080), file(2, 1080, 1920)]), {
      w: 1080,
      h: 1920,
      count: 1,
    });
    assert.equal(whMode([file(1, null, 1080)]), null);
    assert.equal(whMode([]), null);
  });

  it('帧率众数:量化到 3 位小数,同票数取高值', () => {
    assert.deepEqual(fpsMode([file(1, 1920, 1080, 25), file(2, 1920, 1080, 29.97)]), {
      fps: 29.97,
      count: 1,
    });
    assert.deepEqual(
      fpsMode([file(1, 1920, 1080, 25.0000001), file(2, 1920, 1080, 25), file(3, 1920, 1080, 30)]),
      { fps: 25, count: 2 },
    );
    assert.equal(fpsMode([file(1, 1920, 1080, null)]), null);
  });

  it('resolveCanvas:spec_draft.canvas 优先,缺则退 offsets 众数,再缺 null', () => {
    assert.deepEqual(resolveCanvas({ specDraft: { canvas: { width: 1080, height: 1920 } }, files: [] }), {
      w: 1080,
      h: 1920,
      source: 'spec_draft',
    });
    assert.deepEqual(
      resolveCanvas({ specDraft: null, files: [file(1, 1920, 1080), file(2, 1920, 1080)] }),
      { w: 1920, h: 1080, source: 'offsets_mode' },
    );
    assert.equal(resolveCanvas({ specDraft: null, files: [] }), null);
  });
});

// ---------------------------------------------------------------------------
// probeEndings(注入假 probeVideo)
// ---------------------------------------------------------------------------

describe('probeEndings', () => {
  const makeEndingDir = (names) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-preflight-'));
    for (const name of names) {
      fs.writeFileSync(path.join(dir, name), 'x');
    }
    return dir;
  };

  it('endingRoot 为空 / 目录不存在 / 无 ffprobe → null(未探测)', async () => {
    assert.equal(await probeEndings('', 'ffprobe'), null);
    assert.equal(await probeEndings('Z:\\不存在的目录\\xx', 'ffprobe'), null);
    const dir = makeEndingDir(['1.mp4']);
    try {
      assert.equal(await probeEndings(dir, ''), null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('断号即止:1/2/4.mp4 存在只探 1、2(MAX_TAIL_SEGMENTS 内)', async () => {
    const dir = makeEndingDir(['1.mp4', '2.mp4', '4.mp4']);
    try {
      const calls = [];
      const probes = await probeEndings(dir, 'ffprobe', async (p) => {
        calls.push(p);
        return { ok: true, width: 1080, height: 1920, duration: 5 };
      });
      assert.equal(calls.length, 2);
      assert.ok(calls[0].endsWith('1.mp4') && calls[1].endsWith('2.mp4'));
      assert.equal(probes.length, 2);
      assert.deepEqual(probes[0], {
        file: '1.mp4',
        ok: true,
        w: 1080,
        h: 1920,
        dur: 5,
        error: '',
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('单文件探测失败记 {ok:false,error} 并继续下一个;ok 时尺寸缺失折成 null', async () => {
    const dir = makeEndingDir(['1.mp4', '2.mp4']);
    try {
      const probes = await probeEndings(dir, 'ffprobe', async (p) => {
        if (p.endsWith('1.mp4')) return { ok: false, error: 'Invalid data' };
        return { ok: true, duration: 5.2 };
      });
      assert.equal(probes.length, 2);
      assert.equal(probes[0].ok, false);
      assert.equal(probes[0].error, 'Invalid data');
      assert.equal(probes[1].ok, true);
      assert.equal(probes[1].w, null);
      assert.equal(probes[1].h, null);
      assert.equal(probes[1].dur, 5.2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// 素材/环境 7 项:每项三态 + 数据缺失
// ---------------------------------------------------------------------------

describe('res-mix 分辨率混档', () => {
  it('pass:全部分集与画布同档', () => {
    const report = computePreflight(goodInput());
    assert.equal(statusOf(report, 'res-mix'), 'pass');
    assert.ok(itemOf(report, 'res-mix').detail.includes('1920×1080'));
  });

  it(`warn:差 ${ALIGN_CUT_MAX_PX}px 内 → 对齐裁切提示`, () => {
    const input = goodInput();
    // 三集两档:两集 1920×1080 为众数,一集 1922×1080 为离群档
    input.artifacts.offsets.files = [
      file(1, 1920, 1080, 25),
      file(2, 1922, 1080, 25),
      file(3, 1920, 1080, 25),
    ];
    const report = computePreflight(input);
    const item = itemOf(report, 'res-mix');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('对齐裁切'));
    assert.ok(item.detail.includes('E2 1922×1080'));
  });

  it('warn:档位差得多 → 缩放/裁切归一提示', () => {
    const input = goodInput();
    input.artifacts.offsets.files[1] = file(2, 1280, 720, 25);
    const report = computePreflight(input);
    const item = itemOf(report, 'res-mix');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('分辨率档不同'));
    assert.ok(!item.detail.includes('对齐裁切'));
  });

  it('unrun:offsets 缺失 / 全部未探测到分辨率 → 未运行,不判 fail', () => {
    const noOffsets = goodInput();
    noOffsets.artifacts.offsets = null;
    const noOffsetsItem = itemOf(computePreflight(noOffsets), 'res-mix');
    assert.equal(noOffsetsItem.status, 'warn');
    assert.equal(noOffsetsItem.unrun, true);
    assert.match(noOffsetsItem.detail, /未运行/);

    const noDims = goodInput();
    noDims.artifacts.offsets.files = [file(1, null, null, 25)];
    const item = itemOf(computePreflight(noDims), 'res-mix');
    assert.equal(item.status, 'warn');
    assert.equal(item.unrun, true);
    assert.ok(item.detail.includes('数据缺失'));
  });
});

describe('ending-size 片尾尺寸差', () => {
  it('pass:片尾与画布一致', () => {
    const report = computePreflight(goodInput());
    assert.equal(statusOf(report, 'ending-size'), 'pass');
  });

  it('warn:差 2px → 等比缩放+留边并注明具体 px', () => {
    const input = goodInput();
    input.endingProbes[1] = endingProbe('2.mp4', 1920, 1082);
    const report = computePreflight(input);
    const item = itemOf(report, 'ending-size');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('等比缩放'));
    assert.ok(item.detail.includes('高 +2px'));
  });

  it('fail:片尾探测全部失败', () => {
    const input = goodInput();
    input.endingProbes = [endingProbe('1.mp4', 0, 0, false), endingProbe('2.mp4', 0, 0, false)];
    const report = computePreflight(input);
    const item = itemOf(report, 'ending-size');
    assert.equal(item.status, 'fail');
    assert.ok(item.detail.includes('全部失败'));
  });

  it('warn:endingProbes 为 null(未探测)/ 空数组(目录无文件)', () => {
    const noProbes = goodInput();
    noProbes.endingProbes = null;
    const item = itemOf(computePreflight(noProbes), 'ending-size');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('未探测片尾'));

    const empty = goodInput();
    empty.endingProbes = [];
    const item2 = itemOf(computePreflight(empty), 'ending-size');
    assert.equal(item2.status, 'warn');
    assert.ok(item2.detail.includes('没有片尾文件'));
  });

  it('warn:画布未知时无法比对(数据缺失)', () => {
    const input = goodInput();
    input.artifacts.specDraft = null;
    input.artifacts.offsets = null;
    const report = computePreflight(input);
    const item = itemOf(report, 'ending-size');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('画布未知'));
  });
});

describe('bgm-sets BGM 集', () => {
  it('pass:全部集有人声覆盖', () => {
    const report = computePreflight(goodInput());
    assert.equal(statusOf(report, 'bgm-sets'), 'pass');
  });

  it('warn:部分 BGM 集 + 分析失败集注明「音频分析失败」', () => {
    const input = goodInput();
    input.coverage = {
      files: [
        { n: 1, coverage: 0.42, bgm: false },
        { n: 2, coverage: 0.04, bgm: true },
        { n: 3, coverage: null, bgm: true, error: 'no audio stream' },
      ],
      all_bgm: false,
    };
    const report = computePreflight(input);
    const item = itemOf(report, 'bgm-sets');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('音频分析失败'));
    assert.ok(item.detail.includes('E2'));
    assert.ok(item.detail.includes('4.0%'));
  });

  it('fail:all_bgm=true 整剧无人声', () => {
    const input = goodInput();
    input.coverage = {
      files: [
        { n: 1, coverage: 0.02, bgm: true },
        { n: 2, coverage: 0.05, bgm: true },
      ],
      all_bgm: true,
    };
    const report = computePreflight(input);
    const item = itemOf(report, 'bgm-sets');
    assert.equal(item.status, 'fail');
    assert.ok(item.detail.includes('整剧'));
    assert.ok(item.detail.includes('句尾判定不可靠'));
  });

  it('warn:无 coverage.json(未运行产线或旧版产物)', () => {
    const input = goodInput();
    input.coverage = null;
    const item = itemOf(computePreflight(input), 'bgm-sets');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('未运行产线或旧版产物'));
  });
});

describe('fps-mix 帧率不一致', () => {
  it('pass:帧率全一致', () => {
    const report = computePreflight(goodInput());
    assert.equal(statusOf(report, 'fps-mix'), 'pass');
  });

  it('warn:众数外档列出(E2 30fps)', () => {
    const input = goodInput();
    // 三集两档:两集 25fps 为众数,一集 30fps 为离群档
    input.artifacts.offsets.files = [
      file(1, 1920, 1080, 25),
      file(2, 1920, 1080, 30),
      file(3, 1920, 1080, 25),
    ];
    const report = computePreflight(input);
    const item = itemOf(report, 'fps-mix');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('E2 30.00fps'));
    assert.ok(item.detail.includes('源片时间码'));
  });

  it('unrun:offsets 缺失 → 未运行,不判 fail', () => {
    const input = goodInput();
    input.artifacts.offsets = null;
    const item = itemOf(computePreflight(input), 'fps-mix');
    assert.equal(item.status, 'warn');
    assert.equal(item.unrun, true);
    assert.match(item.detail, /未运行/);
  });
});

describe('ending-portrait 竖屏片尾缺失', () => {
  it('pass:竖屏画布且有竖屏片尾', () => {
    const input = goodInput();
    input.artifacts.specDraft = { canvas: { width: 1080, height: 1920 } };
    input.endingProbes = [endingProbe('1.mp4', 1080, 1920)];
    const report = computePreflight(input);
    assert.equal(statusOf(report, 'ending-portrait'), 'pass');
  });

  it('fail:竖屏画布而片尾全横屏', () => {
    const input = goodInput();
    input.artifacts.specDraft = { canvas: { width: 1080, height: 1920 } };
    const report = computePreflight(input);
    const item = itemOf(report, 'ending-portrait');
    assert.equal(item.status, 'fail');
    assert.ok(item.detail.includes('没有 9:16 竖屏片尾'));
  });

  it('pass:横屏画布 detail 注明「横屏片尾 N 段」', () => {
    const report = computePreflight(goodInput());
    const item = itemOf(report, 'ending-portrait');
    assert.equal(item.status, 'pass');
    assert.ok(item.detail.includes('横屏片尾 2 段'));
  });

  it('fail:竖屏画布但片尾未探测(null);画布未知 → warn', () => {
    const portrait = goodInput();
    portrait.artifacts.specDraft = { canvas: { width: 1080, height: 1920 } };
    portrait.endingProbes = null;
    assert.equal(statusOf(computePreflight(portrait), 'ending-portrait'), 'fail');

    const unknown = goodInput();
    unknown.artifacts.specDraft = null;
    unknown.artifacts.offsets = null;
    const item = itemOf(computePreflight(unknown), 'ending-portrait');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('画布未知'));
  });
});

describe('draft-writable 草稿目录可写', () => {
  it('pass:ok:true 透传(含目录)', () => {
    const report = computePreflight(goodInput());
    const item = itemOf(report, 'draft-writable');
    assert.equal(item.status, 'pass');
    assert.ok(item.detail.includes('D:\\JianYingDrafts'));
  });

  it('fail:ok:false 透传 error', () => {
    const input = goodInput();
    input.envBits = envBitsOf({
      draftWritable: { ok: false, error: '目录不存在', dir: 'D:\\nope' },
    });
    const report = computePreflight(input);
    const item = itemOf(report, 'draft-writable');
    assert.equal(item.status, 'fail');
    assert.ok(item.detail.includes('目录不存在'));
  });

  it('warn:envBits 缺失 → 数据缺失,不造 pass', () => {
    const input = goodInput();
    input.envBits = null;
    const item = itemOf(computePreflight(input), 'draft-writable');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('数据缺失'));
  });
});

describe('disk 磁盘剩余空间', () => {
  it('pass:≥10GB', () => {
    const report = computePreflight(goodInput());
    assert.equal(statusOf(report, 'disk'), 'pass');
  });

  it('warn:1-10GB 之间', () => {
    const input = goodInput();
    input.envBits = envBitsOf({ disk: { freeGb: 5.3 } });
    const report = computePreflight(input);
    const item = itemOf(report, 'disk');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('5.3 GB'));
  });

  it('fail:<1GB', () => {
    const input = goodInput();
    input.envBits = envBitsOf({ disk: { freeGb: 0.4 } });
    const report = computePreflight(input);
    const item = itemOf(report, 'disk');
    assert.equal(item.status, 'fail');
  });

  it('warn:disk 缺失 → 数据缺失', () => {
    const input = goodInput();
    input.envBits = envBitsOf({ disk: null });
    const item = itemOf(computePreflight(input), 'disk');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('数据缺失'));
  });
});

// ---------------------------------------------------------------------------
// 编排 3 项:每项三态 + 数据缺失
// ---------------------------------------------------------------------------

describe('dup-endings 结尾句重复', () => {
  it('pass:结尾句互不重复', () => {
    const report = computePreflight(goodInput());
    assert.equal(statusOf(report, 'dup-endings'), 'pass');
  });

  it('fail:endq 两两相同 → fail 列条号', () => {
    const input = goodInput();
    input.artifacts.plan.rows = [
      row(1, 0, 60, 't1', '同一句结尾'),
      row(2, 60, 120, 't2', '同一句结尾'),
      row(3, 120, 180, 't1', '另一句'),
    ];
    const report = computePreflight(input);
    const item = itemOf(report, 'dup-endings');
    assert.equal(item.status, 'fail');
    assert.ok(item.detail.includes('T1/2'));
    assert.ok(item.detail.includes('同一句结尾'));
  });

  it('warn:endq 全空 → 无结尾句数据', () => {
    const input = goodInput();
    input.artifacts.plan.rows = [row(1, 0, 60, 't1', ''), row(2, 60, 120, 't2', '')];
    const report = computePreflight(input);
    const item = itemOf(report, 'dup-endings');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('无结尾句数据'));
  });

  it('unrun:plan 缺失 → 未运行,不判 fail', () => {
    const input = goodInput();
    input.artifacts.plan = null;
    const item = itemOf(computePreflight(input), 'dup-endings');
    assert.equal(item.status, 'warn');
    assert.equal(item.unrun, true);
    assert.match(item.detail, /未运行/);
    assert.ok(item.detail.includes('数据缺失'));
  });
});

describe('overlap 相邻切点重叠', () => {
  it('pass:相邻无重叠(阈值 ≤ 60%)', () => {
    const report = computePreflight(goodInput());
    assert.equal(statusOf(report, 'overlap'), 'pass');
  });

  it('warn:60% < 重叠 ≤ 65%', () => {
    const input = goodInput();
    // T1 0-100,T2 38-138:交集 62s / 主片长 100s = 62%
    input.artifacts.plan.rows = [
      row(1, 0, 100, 't1', '结尾一'),
      row(2, 38, 138, 't2', '结尾二'),
    ];
    const report = computePreflight(input);
    const item = itemOf(report, 'overlap');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('62.0%'));
    assert.ok(item.detail.includes('主片长'));
  });

  it('fail:重叠 > 65%', () => {
    const input = goodInput();
    // T1 0-100,T2 20-120:交集 80s / 100s = 80%
    input.artifacts.plan.rows = [
      row(1, 0, 100, 't1', '结尾一'),
      row(2, 20, 120, 't2', '结尾二'),
    ];
    const report = computePreflight(input);
    const item = itemOf(report, 'overlap');
    assert.equal(item.status, 'fail');
    assert.ok(item.detail.includes('80.0%'));
    assert.ok(item.detail.includes('65%'));
  });

  it('unrun:plan 缺失 / 0 行不判 fail;单行 pass', () => {
    const noPlan = goodInput();
    noPlan.artifacts.plan = null;
    const noPlanItem = itemOf(computePreflight(noPlan), 'overlap');
    assert.equal(noPlanItem.status, 'warn');
    assert.equal(noPlanItem.unrun, true);

    const empty = goodInput();
    empty.artifacts.plan.rows = [];
    const emptyItem = itemOf(computePreflight(empty), 'overlap');
    assert.equal(emptyItem.status, 'warn');
    assert.equal(emptyItem.unrun, true);

    const single = goodInput();
    single.artifacts.plan.rows = [row(1, 0, 60, 't1', '唯一结尾')];
    assert.equal(statusOf(computePreflight(single), 'overlap'), 'pass');
  });
});

describe('tail-reuse 片尾复用率', () => {
  it('pass:每段 ≤ 6 次', () => {
    const input = goodInput();
    input.artifacts.plan.rows = Array.from({ length: 12 }, (_, i) =>
      row(i + 1, i * 60, (i + 1) * 60, `t${(i % 3) + 1}`, `结尾句${i}`),
    );
    // t1/t2/t3 各 4 次
    const report = computePreflight(input);
    const item = itemOf(report, 'tail-reuse');
    assert.equal(item.status, 'pass');
    assert.ok(item.detail.includes('4 次/段'));
  });

  it('warn:最高 7 次/段(>6 ≤8)', () => {
    const input = goodInput();
    input.artifacts.plan.rows = Array.from({ length: 7 }, (_, i) =>
      row(i + 1, i * 60, (i + 1) * 60, 't3', `结尾句${i}`),
    );
    const report = computePreflight(input);
    const item = itemOf(report, 'tail-reuse');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('t3 被引用 7 次/段'));
  });

  it('fail:最高 9 次/段(>8)', () => {
    const input = goodInput();
    input.artifacts.plan.rows = Array.from({ length: 9 }, (_, i) =>
      row(i + 1, i * 60, (i + 1) * 60, 't2', `结尾句${i}`),
    );
    const report = computePreflight(input);
    const item = itemOf(report, 'tail-reuse');
    assert.equal(item.status, 'fail');
  });

  it('warn:tail 全空 → 无片尾分配数据;fail:plan 缺失', () => {
    const noTail = goodInput();
    noTail.artifacts.plan.rows = [row(1, 0, 60, '', '结尾一'), row(2, 60, 120, '', '结尾二')];
    const item = itemOf(computePreflight(noTail), 'tail-reuse');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('无片尾分配数据'));

    const noPlan = goodInput();
    noPlan.artifacts.plan = null;
    const noPlanItem = itemOf(computePreflight(noPlan), 'tail-reuse');
    assert.equal(noPlanItem.status, 'warn');
    assert.equal(noPlanItem.unrun, true);
  });
});

// ---------------------------------------------------------------------------
// 第 11 项 template-video(T20):选了模板才出现,pix_fmt 三态 + 不选模板不输出
// ---------------------------------------------------------------------------

describe('template-video 模板视频 alpha 预检(第 11 项,选了模板才出现)', () => {
  // 模板路径必须是真实存在的文件(existsSync 在 probe 之前短路),照 probeEndings 测试用 tmp 夹具
  const tplDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muxi-tpl-'));
  const templateFile = path.join(tplDir, 'template.mp4');
  fs.writeFileSync(templateFile, 'x');
  after(() => fs.rmSync(tplDir, { recursive: true, force: true }));

  /** 基线 + 选了模板;probe 默认注入「yuv420p 无 alpha」假实现,单项测试可覆盖 */
  const withTemplate = (over = {}) => ({
    ...goodInput(),
    templateVideo: templateFile,
    templateProbeFn: () => ({ ok: true, pixFmt: 'yuv420p', width: 1080, height: 1920 }),
    ...over,
  });

  it('不选模板:items 里没有 template-video,总数仍 10(与 M2 现状一致)', () => {
    const report = computePreflight(goodInput());
    assert.equal(itemOf(report, 'template-video'), undefined);
    assert.equal(report.items.length, 10);
    assert.equal(report.summary.pass, 10);
  });

  it('pass:pix_fmt 带 alpha(rgba)→ 模板带 alpha 可直接叠加,items 总数 11', () => {
    const report = computePreflight(
      withTemplate({ templateProbeFn: () => ({ ok: true, pixFmt: 'rgba', width: 1080, height: 1920 }) }),
    );
    assert.equal(report.items.length, 11);
    const item = itemOf(report, 'template-video');
    assert.equal(item.status, 'pass');
    assert.ok(item.detail.includes('模板带 alpha'));
    assert.ok(item.detail.includes('rgba'));
    assert.ok(item.detail.includes('可直接叠加'));
    assert.deepEqual(report.summary, { pass: 11, warn: 0, fail: 0, worst: 'pass' });
  });

  it('pass:yuva 也判带 alpha(rgba|argb|yuva 口径)', () => {
    const report = computePreflight(
      withTemplate({ templateProbeFn: () => ({ ok: true, pixFmt: 'yuva420p' }) }),
    );
    assert.equal(itemOf(report, 'template-video').status, 'pass');
  });

  it('warn:pix_fmt yuv420p 无 alpha → 纯黑底抠图路线提示 + template 步硬校验兜底', () => {
    const report = computePreflight(withTemplate());
    const item = itemOf(report, 'template-video');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('无 alpha'));
    assert.ok(item.detail.includes('yuv420p'));
    assert.ok(item.detail.includes('纯黑底抠图'));
    assert.ok(item.detail.includes('template 步硬校验'));
    assert.equal(report.summary.worst, 'warn');
  });

  it('warn:探测失败(ok:false)→ 模板视频不可探测 + 原因', () => {
    const report = computePreflight(
      withTemplate({ templateProbeFn: () => ({ ok: false, error: 'ffprobe 退出码 1: Invalid data' }) }),
    );
    const item = itemOf(report, 'template-video');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('模板视频不可探测'));
    assert.ok(item.detail.includes('Invalid data'));
  });

  it('warn:probe 抛异常折 warn,总检不炸', () => {
    const report = computePreflight(
      withTemplate({
        templateProbeFn: () => {
          throw new Error('boom');
        },
      }),
    );
    const item = itemOf(report, 'template-video');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('模板视频不可探测'));
    assert.ok(item.detail.includes('boom'));
  });

  it('warn:文件不存在(直接调 computePreflight 才会遇到;main 只在文件存在时传),且不调 probe', () => {
    let probeCalls = 0;
    const report = computePreflight(
      withTemplate({
        templateVideo: 'Z:/不存在的盘/template.mp4',
        templateProbeFn: () => {
          probeCalls += 1;
          return { ok: true, pixFmt: 'rgba' };
        },
      }),
    );
    const item = itemOf(report, 'template-video');
    assert.equal(item.status, 'warn');
    assert.ok(item.detail.includes('模板视频不可探测'));
    assert.ok(item.detail.includes('文件不存在'));
    assert.equal(probeCalls, 0);
  });

  it('warn:缺 ffprobe → 模板视频不可探测,不调 probe', () => {
    let probeCalls = 0;
    const report = computePreflight(
      withTemplate({
        ffprobePath: '',
        templateProbeFn: () => {
          probeCalls += 1;
          return { ok: true, pixFmt: 'rgba' };
        },
      }),
    );
    assert.equal(itemOf(report, 'template-video').status, 'warn');
    assert.equal(probeCalls, 0);
  });

  it('probeTemplateVideo:argv 逐字对齐任务书,解析 csv=p=0 单行(runFn 注入,不依赖真 ffprobe)', () => {
    const okRes = probeTemplateVideo('X:/t.mp4', 'E:/ff/ffprobe.exe', (argv) => {
      assert.deepEqual(argv, [
        'E:/ff/ffprobe.exe',
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=pix_fmt,width,height',
        '-of',
        'csv=p=0',
        'X:/t.mp4',
      ]);
      return { status: 0, stdout: 'yuv420p,1080,1920\n', stderr: '' };
    });
    assert.deepEqual(okRes, { ok: true, pixFmt: 'yuv420p', width: 1080, height: 1920 });

    const failRes = probeTemplateVideo('X:/t.mp4', 'ffprobe', () => ({
      status: 1,
      stdout: '',
      stderr: 'Invalid data\n',
    }));
    assert.equal(failRes.ok, false);
    assert.ok(failRes.error.includes('Invalid data'));

    // 输出缺 pix_fmt 也算探测失败,不造 pass
    const emptyRes = probeTemplateVideo('X:/t.mp4', 'ffprobe', () => ({
      status: 0,
      stdout: '',
      stderr: '',
    }));
    assert.equal(emptyRes.ok, false);
  });
});

// ---------------------------------------------------------------------------
// 汇总与兜底语义
// ---------------------------------------------------------------------------

describe('summary 聚合', () => {
  it('基线输入:10 项全 pass,worst=pass', () => {
    const report = computePreflight(goodInput());
    assert.equal(report.items.length, 10);
    assert.deepEqual(report.summary, { pass: 10, warn: 0, fail: 0, worst: 'pass' });
  });

  it('混入 warn 与 fail:计数与 worst 正确', () => {
    const input = goodInput();
    input.endingProbes[1] = endingProbe('2.mp4', 1920, 1082); // warn
    input.envBits = envBitsOf({ disk: { freeGb: 0.4 } }); // fail
    const report = computePreflight(input);
    assert.deepEqual(report.summary, { pass: 8, warn: 1, fail: 1, worst: 'fail' });
  });

  it('只有 warn 时 worst=warn', () => {
    const input = goodInput();
    input.artifacts.offsets.files[1] = file(2, 1922, 1080, 25); // res-mix warn
    input.endingProbes = null; // ending-size warn
    const report = computePreflight(input);
    assert.deepEqual(report.summary, { pass: 8, warn: 2, fail: 0, worst: 'warn' });
  });
});

describe('输入缺失兜底:不抛、不造 pass、不误判为失败', () => {
  it('全空输入 → 10 项全为 warn,标记尚未运行产线,绝不误判为 fail', () => {
    for (const input of [undefined, {}, null]) {
      const report = computePreflight(input);
      assert.equal(report.items.length, 10);
      assert.equal(report.runState, 'not-run');
      assert.equal(report.summary.fail, 0);
      assert.equal(report.summary.pass, 0);
      assert.equal(report.summary.worst, 'warn');
      // 只有 5 项依赖产线产物(offsets/plan);环境/片尾项缺失另按 warn 如实说明
      assert.equal(report.unrunCount, 5);
      for (const item of report.items) {
        assert.notEqual(item.status, 'fail', `${item.id} 不该是 ${item.status}`);
        assert.equal(typeof item.detail, 'string');
        assert.ok(item.detail.length > 0);
      }
    }
  });

  it('artifacts.ok=false(尚未运行产线)同全空处理', () => {
    const report = computePreflight({ artifacts: { ok: false, error: '尚未运行产线' } });
    assert.equal(report.items.length, 10);
    assert.equal(report.runState, 'not-run');
    assert.equal(report.summary.pass, 0);
    assert.equal(report.summary.fail, 0);
    assert.ok(itemOf(report, 'res-mix').detail.includes('数据缺失'));
  });

  it('单项内部异常折成 fail(检测项内部异常),总检不抛', () => {
    // 在 builder 才会读到的位置埋「带毒 getter」:endq / coverage.files / endingProbes / envBits
    const evil = {
      ...goodInput(),
      get endingProbes() {
        throw new Error('boom');
      },
      get envBits() {
        throw new Error('boom');
      },
    };
    evil.coverage = {
      get files() {
        throw new Error('boom');
      },
      all_bgm: false,
    };
    evil.artifacts.plan = {
      ok: true,
      skipped: 0,
      rows: [
        {
          no: 1,
          start: 0,
          end: 60,
          tail: 't1',
          title: 'x',
          open: 'x',
          get endq() {
            throw new Error('boom');
          },
        },
      ],
    };
    let report;
    assert.doesNotThrow(() => {
      report = computePreflight(evil);
    });
    assert.equal(report.items.length, 10);
    const boomItems = report.items.filter((item) => item.detail.includes('boom'));
    assert.ok(boomItems.length >= 6); // ending-size/portrait、bgm、draft/disk、dup-endings
    for (const item of boomItems) {
      assert.equal(item.status, 'fail');
      assert.ok(item.detail.includes('内部异常'));
    }
  });
});

// ---------------------------------------------------------------------------
// E-1510 保护:修「数据缺失误判为失败」时,真实业务红线必须仍然阻断
// ---------------------------------------------------------------------------

describe('E-1510 保护:真实失败仍阻断', () => {
  it('草稿目录不可写 → fail', () => {
    const input = goodInput();
    input.envBits = envBitsOf({ draftWritable: { ok: false, error: '只读' } });
    assert.equal(statusOf(computePreflight(input), 'draft-writable'), 'fail');
  });

  it('磁盘不足 → fail', () => {
    const input = goodInput();
    input.envBits = envBitsOf({ disk: { freeGb: 0.5 } });
    assert.equal(statusOf(computePreflight(input), 'disk'), 'fail');
  });

  it('结尾句真重复 → fail', () => {
    const input = goodInput();
    input.artifacts.plan.rows = [
      row(1, 0, 60, 't1', '同一句'),
      row(2, 60, 120, 't2', '同一句'),
    ];
    assert.equal(statusOf(computePreflight(input), 'dup-endings'), 'fail');
  });

  it('相邻重叠 80% → fail', () => {
    const input = goodInput();
    input.artifacts.plan.rows = [
      row(1, 0, 100, 't1', '结尾一'),
      row(2, 20, 120, 't2', '结尾二'),
    ];
    assert.equal(statusOf(computePreflight(input), 'overlap'), 'fail');
  });

  it('片尾复用 >8 → fail', () => {
    const input = goodInput();
    input.artifacts.plan.rows = Array.from({ length: 10 }, (_, i) =>
      row(i + 1, i * 60, (i + 1) * 60, 't1', `结尾句${i}`),
    );
    assert.equal(statusOf(computePreflight(input), 'tail-reuse'), 'fail');
  });

  it('整集全是 BGM → fail', () => {
    const input = goodInput();
    input.coverage.all_bgm = true;
    assert.equal(statusOf(computePreflight(input), 'bgm-sets'), 'fail');
  });

  it('真实失败时 runState 为 ready 且 summary.fail>0', () => {
    const input = goodInput();
    input.envBits = envBitsOf({ disk: { freeGb: 0.5 } });
    const report = computePreflight(input);
    assert.equal(report.runState, 'ready');
    assert.ok(report.summary.fail > 0);
    assert.equal(report.summary.worst, 'fail');
  });
});
