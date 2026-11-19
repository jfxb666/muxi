/**
 * 浏览器预览 / Playwright E2E 用桌面桥 mock：
 * - 5 个已注册工程 + analysisRun/pipelineRun 真实时序；
 * - 新建工程(pickDirectory/projectCreate 真建工程)、分集列表、打点工作集
 *   (getAiPoints/aiPointsUpsert/aiPointsDelete 内存态)全覆盖四条 E2E 关键路径;
 * - 打点种子可通过 sessionStorage 'mockSeedPoints'(JSON) 注入,便于 E2E 预置数据;
 * 仅注入 window.desktop;不改动任何业务代码。
 */
export function installBrowserMock() {
  if (typeof window === 'undefined') return;
  if (window.desktop) return; // 已有真实桥不覆盖
  const projects = [
    ['proj-1', '剧一', 'E:/materials/drama-1', 1],
    ['proj-2', '剧二', 'E:/materials/drama-2', 1],
    ['proj-3', '剧三', 'E:/materials/drama-3', 1],
    ['proj-4', '剧四', 'E:/materials/drama-4', 1],
    ['proj-5', '剧五', 'E:/materials/drama-5', 1],
  ].map(([id, title, sourceDir, stage]) => ({
    id, title, sourceDir, stage,
    canvas: { width: 1080, height: 1920 },
    rightsConfirmedAt: null,
    lastOpenedAt: '2026-11-16T10:00:00.000Z',
    updatedAt: '2026-11-16T10:00:00.000Z',
    workDir: `C:/work/${id}`,
  }));
  let currentId = null;
  let projectSeq = projects.length;
  /** AI 识别是否已跑过(分析后 materialTags 翻新;E2E 键盘走查依赖该闭环) */
  let aiAnalyzed = false;
  /** AI 识别取消标记(与真实 ai-analyze-cancel 语义一致) */
  let mockAiCancelled = false;
  /** 打点工作集(内存态):按集号保存完整 AiPoint;E2E 可经 sessionStorage 预置 */
  let aiPoints = [];
  try {
    const seeded = JSON.parse(window.sessionStorage.getItem('mockSeedPoints') || 'null');
    if (Array.isArray(seeded)) aiPoints = seeded;
  } catch { /* 忽略非法种子 */ }
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  /** 组合参数 schema fixture:字段形状与主进程 PARAM_SCHEMA 一致(仅测试/预览,产品运行读真实 schema) */
  const mockParamSchema = [
    { key: 'minTotal', group: '组合策略', label: '单条最短时长(秒)', type: 'number', default: 120, min: 30, max: 600, step: 10, unit: '秒' },
    { key: 'maxTotal', group: '组合策略', label: '单条最长时长(秒)', type: 'number', default: 300, min: 30, max: 600, step: 10, unit: '秒' },
    { key: 'quantityMode', group: '组合策略', label: '生成数量策略', type: 'enum', default: 'auto', options: [{ value: 'auto', label: '自动(按可用组合)' }, { value: 'custom', label: '指定条数' }] },
    { key: 'customQuantity', group: '组合策略', label: '指定条数', type: 'number', default: 5, min: 1, max: 50, step: 1 },
    { key: 'headRangeEpisodes', group: '组合策略', label: '开头取前几集', type: 'number', default: 5, min: 1, max: 50, step: 1, unit: '集', hint: '开场画面只从这些集里取' },
    { key: 'openPerHead', group: '组合策略', label: '每个开头产出条数', type: 'number', default: 2, min: 1, max: 5, step: 1 },
    { key: 'avoidSimilar', group: '组合策略', label: '规避相似组合', type: 'boolean', default: true },
    { key: 'goldenCut', group: '成片', label: '黄金3秒重剪', type: 'boolean', default: true, hint: '开头3秒叠剧名与悬念问句' },
    { key: 'renderMp4', group: '成片', label: '渲染 MP4', type: 'boolean', default: false },
    { key: 'customHighlightAspects', group: 'AI 分析', label: '高光偏好', type: 'string', default: '' },
    { key: 'customHookAspects', group: 'AI 分析', label: '钩子偏好', type: 'string', default: '' },
  ];
  /** 组合预估调用记录:E2E 断言 pointIds/overrides 真实透传 */
  const estimateCalls = [];
  /** 工程参数内存态:setProjectConfig 真写回,供保存→重读闭环断言 */
  const mockProjectConfig = {
    renderMp4: false,
    goldenCut: true,
    quantityMode: 'auto',
    customQuantity: 5,
    timelineCount: 5,
    minTotal: 120,
    maxTotal: 300,
    headRangeEpisodes: 5,
    openPerHead: 2,
    avoidSimilar: true,
    customHighlightAspects: '',
    customHookAspects: '',
  };

  /** 多供应商 mock 态：一条示例供应商，供预览走查增删改/激活 */
  let mockProviders = [
    // keyMasked 只暴露前 4 位 + ****，与主进程一致：Key 本体不出桥
    { id: 'prov-demo', name: '示例中转', baseUrl: 'https://api.example.com/v1', model: 'demo-model', createdAt: '2026-11-16T10:00:00.000Z', keyMasked: 'sk-mock****' },
  ];
  let mockActiveId = 'prov-demo';
  /** W6.5 更新 tab 走查态(mock 桥固定「发现新版 v0.0.28 + 公告」) */
  const mockUpdateState = (state) => ({
    state,
    message: state === 'available' ? '发现新版本 v0.0.28（当前 v0.0.27）' : `状态:${state}`,
    currentVersion: '0.0.27',
    latestVersion: '0.0.28',
    releaseUrl: 'https://github.com/jfxb666/muxi/releases/latest',
    downloadedFile: null,
    releaseNotes: {
      title: 'MUXI v0.0.28',
      bullets: [
        '### Features',
        '- 键盘走查:纯键盘完成 新建→打点→导出',
        '- 双主题对比度全 token ≥4.5:1',
        '- 自动更新提示 + 版本公告',
      ],
      hasMore: false,
      totalLines: 4,
    },
  });
  const sendProgress = (task, percent, current, total) => {
    window.dispatchEvent(new CustomEvent('desktop:progress', {
      detail: { task, phase: 'run', percent, current: current ?? 0, total: total ?? 0 },
    }));
  };
  /** 点级 upsert:有 point_id 原位覆盖,否则分配新 id 追加 */
  const upsertPoint = (point) => {
    const body = { ...point };
    if (!body.point_id) body.point_id = `mock-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const idx = aiPoints.findIndex((p) => p.point_id === body.point_id);
    if (idx >= 0) aiPoints[idx] = { ...aiPoints[idx], ...body };
    else aiPoints.push(body);
    return body.point_id;
  };
  /** E2E 诊断只读钩子:产品代码不引用 */
  window.__muxiMock = {
    estimateCalls: () => estimateCalls.map((call) => ({ ...call, pointIds: call.pointIds ? [...call.pointIds] : null })),
    projectConfig: () => ({ ...mockProjectConfig }),
  };

  window.desktop = {
    __isBrowserMock: true,
    // 走查钩子:__muxiProjectListFail 让工程库读取失败,验证失败态照实报原因
    projectList: async () => {
      const forced = (() => {
        try { return String(window.__muxiProjectListFail || ''); } catch { return ''; }
      })();
      if (forced) return { ok: false, error: forced, reason: forced, currentId, projects: [] };
      return { ok: true, currentId, projects };
    },
    projectCurrent: async () => projects.find((p) => p.id === currentId) ?? null,
    projectOpen: async ({ projectId }) => {
      const project = projects.find((p) => p.id === projectId);
      if (!project) return { ok: false, project: null, error: '工程不存在' };
      currentId = projectId;
      return { ok: true, project };
    },
    projectCreate: async ({ sourceDir, title }) => {
      if (!sourceDir) return { ok: false, project: null, error: '缺少素材目录' };
      aiAnalyzed = false; // 新工程重新走「待分析 → 已分析」闭环
      const id = `proj-${++projectSeq}`;
      const name = title || String(sourceDir).split(/[\\/]/).filter(Boolean).pop() || '未命名工程';
      const project = {
        id, title: name, sourceDir: String(sourceDir), stage: 1,
        canvas: { width: 1080, height: 1920 },
        rightsConfirmedAt: null,
        lastOpenedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        workDir: `C:/work/${id}`,
      };
      projects.push(project);
      currentId = id;
      return { ok: true, project };
    },
    showConfirm: async () => true,
    showAlert: async () => {},
    projectUpdate: async ({ projectId, patch }) => {
      const project = projects.find((p) => p.id === (projectId ?? currentId));
      if (!project) return { ok: false, project: null, error: '工程不存在' };
      Object.assign(project, patch ?? {});
      return { ok: true, project };
    },
    /** 选目录:固定返回 mock 素材目录(标题透传给确认框,不阻断) */
    pickDirectory: async (options) => ({ canceled: false, path: 'E:/materials/新剧素材', paths: ['E:/materials/新剧素材'], options }),
    checkDirectory: async (path) => ({ ok: true, exists: true, readable: true, writable: true, error: '', path }),
    listEpisodes: async (dir) => ({
      ok: true,
      dir,
      episodes: [
        { index: 1, name: '第01集.mp4', path: `${dir}/第01集.mp4`, ext: '.mp4', size: 182_000_000, sizeText: '173.6 MB', mtimeMs: 1_733_683_200_000 },
        { index: 2, name: '第02集.mp4', path: `${dir}/第02集.mp4`, ext: '.mp4', size: 176_000_000, sizeText: '167.8 MB', mtimeMs: 1_733_683_200_000 },
      ],
    }),
    mediaUrl: async (absPath) => ({ ok: true, url: `data:,mock-${encodeURIComponent(String(absPath).slice(-24))}` }),
    /** 草稿库扫描:浏览器 mock 无真实草稿目录,返回空清单(导出面板据此认为无已用草稿名) */
    draftInspect: async () => ({
      ok: true,
      root: '',
      drafts: [],
      summary: { total: 0, plaintext: 0, encrypted: 0, broken: 0, multitimeline: 0 },
      warnings: [],
    }),
    /** 组合 → 素材片段解析:字段与真实桥 PreviewSegment 对齐(atSec/durationSec,毫秒→秒) */
    previewResolve: async (payload) => {
      // 失败走查:window.__muxiPreviewFail 给出真实原因(模拟缺 offsets.json)
      let forcedFail = '';
      try { forcedFail = String(window.__muxiPreviewFail || ''); } catch { forcedFail = ''; }
      if (forcedFail) return { ok: false, reason: forcedFail, segments: [] };
      const startMs = payload?.startMs ?? 0;
      const endMs = payload?.endMs ?? 0;
      const episode = payload?.episode ?? 1;
      // 跨集走查:offsets.json 的 files[].start 是各集在拼接轴上的起点。
      // mock 约定 60 秒一集(与种子组合 96s→180s 跨 1→2 集一致),按真实 buildPreviewSegments 的切法拆段。
      const EP_SEC = 60;
      const comboSec = startMs / 1000;
      const comboEndSec = endMs / 1000;
      const segments = [];
      const groupStart = Math.floor(comboSec / EP_SEC);
      for (let n = groupStart; ; n += 1) {
        const fileStart = n * EP_SEC;
        const overlapStart = Math.max(comboSec, fileStart);
        const overlapEnd = Math.min(comboEndSec, fileStart + EP_SEC);
        if (overlapEnd <= fileStart + 0.05 || overlapEnd - overlapStart <= 0) break;
        segments.push({
          episode: n + 1,
          path: `E:/materials/drama-1/第0${n + 1}集.mp4`,
          atSec: overlapStart - fileStart,
          durationSec: overlapEnd - overlapStart,
        });
      }
      if (segments.length === 0) return { ok: false, reason: '组合区间没有可播放的原片', segments: [] };
      const first = segments[0];
      return {
        ok: true,
        path: first.path,
        atSec: first.atSec,
        durationSec: first.durationSec,
        tailSec: segments.slice(1).reduce((sum, item) => sum + item.durationSec, 0),
        segments,
      };
    },
    materialTags: async () => ({
      ok: true,
      episodes: [
        { episode: 1, durationSec: 182, highlightCount: 2, hookCount: 1, pointCount: 3, points: [] },
        { episode: 2, durationSec: 171, highlightCount: 0, hookCount: 0, pointCount: aiAnalyzed ? 1 : 0, points: [] },
      ],
      totalPoints: aiAnalyzed ? 4 : 3,
    }),
    /** 打点工作集:真实工程全量读取;种子缺省给剧一第 1 集 3 个点(2 高光 + 1 钩子) */
    getAiPoints: async () => {
      // 走查钩子:window.__muxiMockPoints 让复盘/候选页注入自己的点集;只用一份真实形状
      const injected = window.__muxiMockPoints;
      if (Array.isArray(injected)) aiPoints = injected.map((point) => ({ ...point }));
      if (aiPoints.length === 0) {
        aiPoints = [
          { point_id: 'seed-hl-1', episode: 1, sub_index: 0, start_ms: 12_000, end_ms: 18_000, type: 'highlight', score: 88, description: '', tag: '开场冲突', source: 'ai' },
          { point_id: 'seed-hl-2', episode: 1, sub_index: 1, start_ms: 64_000, end_ms: 70_000, type: 'highlight', score: 76, description: '', tag: '反转', source: 'ai' },
          { point_id: 'seed-hk-1', episode: 1, sub_index: 2, start_ms: 96_000, end_ms: 101_000, type: 'hook', score: 81, description: '', tag: '悬念收尾', source: 'ai' },
        ];
      }
      return aiPoints.map((p) => ({ ...p }));
    },
    setAiPoints: async (points) => { aiPoints = Array.isArray(points) ? points.map((p) => ({ ...p })) : []; return true; },
    aiPointsUpsert: async (point) => {
      const pointId = upsertPoint(point);
      return { ok: true, pointId, points: aiPoints.map((p) => ({ ...p })) };
    },
    aiPointsDelete: async (pointId) => {
      // removed 与真实桥一致用布尔:编号不存在时 ok=false
      const removed = aiPoints.some((p) => p.point_id === pointId);
      aiPoints = aiPoints.filter((p) => p.point_id !== pointId);
      if (!removed) return { ok: false, removed: false, points: aiPoints.map((p) => ({ ...p })), error: '打点不存在' };
      return { ok: true, removed: true, points: aiPoints.map((p) => ({ ...p })) };
    },
    analysisRun: async () => {
      for (let percent = 0; percent <= 100; percent += 20) {
        sendProgress('analysis', percent);
        await delay(120);
      }
      return { ok: true, reason: '', points: [] };
    },
    analysisCancel: async () => true,
    aiAnalyze: async () => {
      // 分析闭环完成:第 2 集视为已分析(materialTags 翻新,网格「全部集已分析」可达)。
      // 真实产线里 ai-analyze 落库后 materialTags 重算;mock 用同一语义支撑键盘走查 E2E。
      // 进度语义与真实 llm_hooks 一致:逐批推 desktop:progress(task='ai-analyze')。
      mockAiCancelled = false;
      for (let batch = 0; batch <= 3; batch++) {
        if (mockAiCancelled) {
          return { ok: false, used: false, canceled: true, reason: 'AI 分析已取消。', points: [], cacheHit: false, warnings: [], batchesTotal: 3, batchesCached: 0, batchesCalled: batch };
        }
        sendProgress('ai-analyze', Math.round((batch / 3) * 100), batch, 3);
        await delay(200);
      }
      aiAnalyzed = true;
      return { ok: true, used: true, reason: '', points: [], cacheHit: false, warnings: [], batchesTotal: 3, batchesCached: 0, batchesCalled: 3 };
    },
    aiAnalyzeCancel: async () => { mockAiCancelled = true; return true; },
    pipelineRun: async (spec) => {
      for (const stage of ['probe', 'ocr', 'ai', 'plan', 'draft']) {
        sendProgress('pipeline', 0);
        await delay(150);
      }
      // 走查钩子:__muxiPipelineFail 返回真实失败形状;__muxiPipelinePartial 只出草稿不出 MP4
      let forced = '';
      try {
        forced = String(window.__muxiPipelineFail || '');
      } catch {
        forced = '';
      }
      if (forced) return { ok: false, error: forced, stage: 'prepare' };
      const draftPath = `${spec.materialDir}/draft/${spec.draftName}`;
      let partial = false;
      try {
        partial = Boolean(window.__muxiPipelinePartial);
      } catch {
        partial = false;
      }
      const mp4Files = spec.renderMp4 && !partial
        ? [1, 2].map((index) => `${spec.materialDir}/mp4/${spec.draftName}-${index}.mp4`)
        : [];
      return {
        ok: true,
        timelines: Array.isArray(spec.combos) ? spec.combos.length : 0,
        draftPath,
        mp4Files,
        warnings: partial ? ['MP4 直出已开启但未配置 ffmpeg,已跳过渲染(草稿不受影响)'] : [],
      };
    },
    // 真实主进程体检实算路径/磁盘/编排(见 lib/preflight.cjs);mock 给真实形状,
    // 走查钩子 __muxiPreflightFail / __muxiPreflightNotRun 复现失败与未运行两种真态
    pipelinePreflight: async () => {
      let failId = '';
      let notRun = false;
      try {
        failId = String(window.__muxiPreflightFail || '');
        notRun = Boolean(window.__muxiPreflightNotRun);
      } catch {
        failId = '';
      }
      if (notRun) return { items: [], summary: { pass: 0, warn: 0, fail: 0, worst: 'pass' }, runState: 'not-run', unrunCount: 0 };
      const specs = [
        ['res-mix', '素材混排'],
        ['ending-size', '片尾尺寸'],
        ['bgm-sets', 'BGM 成套'],
        ['fps-mix', '帧率混排'],
        ['ending-portrait', '片尾竖屏'],
        ['draft-writable', '草稿目录可写'],
        ['disk', '磁盘余量'],
        ['dup-endings', '结尾重复'],
        ['overlap', '相邻重叠'],
        ['tail-reuse', '片尾复用'],
      ];
      const items = specs.map(([id, label]) => ({
        id,
        label,
        status: id === failId ? 'fail' : 'pass',
        detail: id === failId ? '该目录不可写(E-7001)' : '实算通过',
      }));
      const fail = failId ? 1 : 0;
      return {
        items,
        summary: { pass: items.length - fail, warn: 0, fail, worst: fail ? 'fail' : 'pass' },
        runState: 'ready',
        unrunCount: 0,
      };
    },
    openPath: async (target) => {
      try {
        const opened = JSON.parse(window.sessionStorage.getItem('abOpenedPaths') || '[]');
        opened.push(target);
        window.sessionStorage.setItem('abOpenedPaths', JSON.stringify(opened));
      } catch {
        // 走查记录失败不影响页面
      }
      return { ok: true };
    },
    pipelineCancel: async () => true,
    perfList: async () => {
      // 走查钩子:sessionStorage.abMockRows 可注入投放回流行(reload 后仍生效)
      let rows = [];
      try {
        rows = JSON.parse(window.sessionStorage.getItem('abMockRows') || '[]');
      } catch {
        rows = [];
      }
      // 走查钩子:window.__muxiPerfFail 让读数失败,验证失败态照实报原因
      if (window.__muxiPerfFail) return { ok: false, reason: '报表文件损坏', rows: [] };
      return { ok: true, platform: 'browser-mock', importedAt: '', rows: Array.isArray(rows) ? rows : [] };
    },
    perfImport: async () => ({ ok: false, reason: '预览模式不支持导入', rows: [] }),
    llmUsageSummary: async () => {
      // 走查钩子:window.__muxiUsage 注入成本数据;缺省照实报"没有记录"
      const injected = window.__muxiUsage;
      if (injected) return { ok: true, hasData: true, project: injected.project ?? injected, total: injected.total ?? injected };
      return { ok: true, hasData: false, project: { projectTitle: '', promptTokens: 0, completionTokens: 0, cost: null, costPerKToken: 0, calls: 0, batches: 0, durationMs: 0 }, total: { projectTitle: '', promptTokens: 0, completionTokens: 0, cost: null, costPerKToken: 0, calls: 0, batches: 0, durationMs: 0 } };
    },
    // 真实主进程把 state 落盘(config-routes desktop:state-save → store.setState);
    // mock 同样持久化到 localStorage,否则整页跳转后读不回最近工程/候选判断
    loadState: async (key) => {
      if (key === 'onboarding') return { done: true, at: '2026-11-16T10:00:00.000Z' };
      // 交付记录按 projectId 归档;少于一条记录的"存档"不算交付记录,避免读成"有交付"
      try {
        const raw = window.localStorage.getItem(`mockState:${key}`);
        return raw === null ? null : JSON.parse(raw);
      } catch {
        return null;
      }
    },
    saveState: async (key, value) => {
      if (typeof key !== 'string' || !key) return false;
      try {
        window.localStorage.setItem(`mockState:${key}`, JSON.stringify(value ?? null));
        return true;
      } catch {
        return false;
      }
    },
    appInfo: async () => ({ sampleDir: '', sampleReady: false, version: 'browser-mock' }),
    getConfig: async () => ({
      schemaVersion: 1,
      ffmpeg: { ffmpegPath: '', ffprobePath: '' },
      paths: { materialRoot: 'E:/materials', endingRoot: 'E:/endings', draftOutput: 'C:/drafts' },
      settings: {},
      state: {},
    }),
    setConfig: async (patch) => ({
      schemaVersion: 1,
      ffmpeg: { ffmpegPath: '', ffprobePath: '' },
      paths: { materialRoot: 'E:/materials', endingRoot: 'E:/endings', draftOutput: 'C:/drafts' },
      settings: {},
      state: {},
      ...(patch ?? {}),
    }),
    getProjectConfig: async () => ({
      ok: true,
      // 关键键给真实缺省值:导出方式/黄金3秒等开关按「读 config 字段」判定,空对象会误判
      config: { ...mockProjectConfig },
      schema: mockParamSchema,
      groups: [],
      presets: {},
    }),
    setProjectConfig: async (patch) => {
      Object.assign(mockProjectConfig, patch ?? {});
      return { ok: true, config: { ...mockProjectConfig }, schema: mockParamSchema, groups: [], presets: {} };
    },
    applyPreset: async () => ({ ok: true, config: { ...mockProjectConfig }, schema: mockParamSchema, groups: [], presets: {} }),
    /** 组合预估:有勾选/参数即可给出组合清单;E2E 可经 sessionStorage 'mockSeedCombos'
     *  或 window.__muxiSeedCombos 注入大批量组合(性能走查;后者不受页面内导航清库影响)。
     *  mock 不再实现组合数上限钳制(maxTotal 语义由真实产线负责),种子多少条就返回多少条。
     *  overrides 参与条数裁剪:customQuantity/timelineCount 生效(与真实白名单语义一致)。 */
    comboEstimate: async (overrides, pointIds) => {
      estimateCalls.push({ overrides: overrides ?? {}, pointIds: Array.isArray(pointIds) ? [...pointIds] : null });
      let combos = null;
      try {
        const global = window.__muxiSeedCombos;
        if (Array.isArray(global) && global.length > 0) combos = global;
      } catch { /* 忽略非法种子 */ }
      if (!combos) {
        try {
          const seeded = JSON.parse(window.sessionStorage.getItem('mockSeedCombos') || 'null');
          if (Array.isArray(seeded) && seeded.length > 0) combos = seeded;
        } catch { /* 忽略非法种子 */ }
      }
      if (!combos) {
        combos = [
          { no: 1, startMs: 12_000, endMs: 96_000, startEpisode: 1, endEpisode: 1, openType: 'conflict', endType: 'hook', endHookScore: 88, endingHook: 'hook', goldenOpen: true },
          { no: 2, startMs: 64_000, endMs: 150_000, startEpisode: 1, endEpisode: 1, openType: 'suspense', endType: 'highlight', endHookScore: 72, endingHook: 'highlight_fallback', goldenOpen: false },
          { no: 3, startMs: 96_000, endMs: 180_000, startEpisode: 1, endEpisode: 2, openType: 'conflict', endType: 'hook', endHookScore: 64, endingHook: 'hook', goldenOpen: false },
        ];
      }
      // customQuantity/timelineCount override = 只保留前 N 条(真实产线的数量模式语义)
      const cap = Number(overrides?.customQuantity ?? overrides?.timelineCount ?? 0);
      if (Number.isFinite(cap) && cap > 0 && cap < combos.length) combos = combos.slice(0, cap);
      return {
        ok: true,
        total: combos.length,
        available: combos.length,
        headQuota: Math.min(combos.length, 3),
        tailQuota: Math.min(combos.length, 3),
        warnings: [],
        combos,
      };
    },
    getLlmKeyMasked: async () => (mockProviders.find((p) => p.id === mockActiveId)?.keyMasked || ''),
    setLlmKey: async (key) => {
      const target = mockProviders.find((p) => p.id === mockActiveId);
      if (target && typeof key === 'string' && key) target.keyMasked = `${key.slice(0, 4)}****`;
      return { ok: true, masked: target?.keyMasked || '' };
    },
    llmTest: async () => ({ ok: false, reason: '预览模式' }),
    /** 多供应商接入：mock 一个空清单 + 一条示例，支持预览态增删改（仅内存态） */
    llmProvidersGet: async () => ({
      providers: mockProviders.map((p) => ({ ...p })),
      activeProviderId: mockActiveId,
    }),
    llmProvidersSet: async (payload) => {
      const list = Array.isArray(payload?.providers) ? payload.providers : [];
      mockProviders = list.map((p) => ({
        id: String(p?.id || ''), name: String(p?.name || ''), baseUrl: String(p?.baseUrl || ''),
        model: String(p?.model || ''), createdAt: String(p?.createdAt || ''),
        keyMasked: p?._key ? `${String(p._key).slice(0, 4)}****` : (mockProviders.find((x) => x.id === p?.id)?.keyMasked || ''),
      })).filter((p) => p.id && p.name);
      mockActiveId = mockProviders.some((p) => p.id === payload?.activeProviderId)
        ? payload.activeProviderId
        : (mockProviders[0]?.id || '');
      return { ok: true, providers: mockProviders.map((p) => ({ ...p })), activeProviderId: mockActiveId };
    },
    llmProviderTest: async () => ({ ok: false, message: '预览模式：连接测试需在桌面端（Electron）里使用。', models: [] }),
    /** W6.5 自动更新:mock 一个「有新版 + 公告」态,供设置弹窗更新 tab 走查 */
    updateCheck: async () => ({ ok: true, state: mockUpdateState('available') }),
    updateDownload: async () => ({ ok: true, state: mockUpdateState('downloaded'), file: 'C:/mock/updates/muxi-Setup-0.0.28.exe' }),
    updateInstall: async () => ({ ok: true }),
    updateState: async () => mockUpdateState('available'),
    updateConfigGet: async () => ({ autoCheck: true }),
    updateConfigSet: async (patch) => ({ ok: true, autoCheck: Boolean(patch?.autoCheck) }),
    getGithubTokenMasked: async () => ({ masked: '' }),
    setGithubToken: async () => ({ ok: true }),
    onUpdateStatus: () => () => {},
    setPage: () => {},
    onProgress: (callback) => {
      const handler = (event) => callback(event.detail);
      window.addEventListener('desktop:progress', handler);
      return () => window.removeEventListener('desktop:progress', handler);
    },
    // PRD v4.3 §7.3:浏览器预览没有主进程 Job 落盘,给空表(界面显示"还没有任务"),不伪造进度
    jobList: async () => ({ ok: true, jobs: [], enabled: false }),
    jobGet: async (id) => ({ ok: false, error: `浏览器预览没有任务:${id}` }),
    jobCancel: async (id) => ({ ok: true, id, fired: false }),
    // PRD P0:浏览器预览没有 Job 日志,如实说不存在,不伪造内容
    jobLogTail: async (id) => ({ ok: false, id, error: '浏览器预览没有任务日志' }),
    jobLogOpen: async () => ({ ok: false, error: '浏览器预览没有任务日志' }),

    diagnosticsExport: async () => ({ ok: true, path: 'C:/mock/diagnostics/diagnostics-mock.json' }),
  };

  /**
   * 真实 bridge 是 Electron 渲染进程的模块级常量;浏览器预览下每次整页跳转都是新文档。
   * 把 mock 装到固定 key 上,让 bridge.ts 优先复用它,E2E 才能跨页面拿到同一份 mock。
   */
  window.__MUXI_BROWSER_BRIDGE__ = window.desktop;
}
if (typeof window !== 'undefined') installBrowserMock();

// W6.3 E2E 走查钩子:muxi:test:render-error 事件 → 立即抛错,验证 ErrorBoundary 恢复页。
// 只在 mock 桥(浏览器预览/E2E)下注入,真实桌面桥不受影响。
if (typeof window !== 'undefined') {
  window.addEventListener('muxi:test:render-error', () => {
    queueMicrotask(() => {
      throw new Error('E2E 注入的渲染层崩溃(mock)');
    });
  });
}
