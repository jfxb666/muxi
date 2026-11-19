/**
 * 桌面壳桥接类型：preload（electron/preload.cjs）通过 contextBridge 暴露 window.desktop。
 * 浏览器里直接打开六个 HTML 时 window.desktop 不存在，所有调用点都要保留降级路径。
 */

export interface DesktopFfmpegBinary {
  found: boolean;
  path: string;
  version: string;
}

export interface DesktopFfmpegStatus {
  ffmpeg: DesktopFfmpegBinary;
  ffprobe: DesktopFfmpegBinary;
  ready: boolean;
  source: 'manual' | 'path' | 'missing';
}

export interface DesktopConfig {
  schemaVersion: number;
  ffmpeg: { ffmpegPath: string; ffprobePath: string };
  paths: { materialRoot: string; endingRoot: string; draftOutput: string };
  /** 产线配置(主进程启动时读一次选 Python 解释器);run 结算后回填 lastWorkDir 等 */
  pipeline?: {
    pythonPath?: string;
    lastWorkDir?: string;
    lastResult?: DesktopPipelineResult;
    finishedAt?: string;
  };
  /** 模板视频(导入弹层选择,video 为空串 = 未设置);产线侧读同一字段做抠图与 Overlay 注入 */
  template?: { video?: string };
  /** 多模板池(U5d):head/tail 模板路径数组,顺序即配比,产线按出片序轮换;单值字段读 pool[0] */
  headTemplates?: string[];
  tailTemplates?: string[];
  /** 批量并发配置(P8):auto=按本机规格算最优,manual=用手动并发数 */
  queue?: { concurrencyMode?: 'auto' | 'manual'; manualConcurrency?: number };
  settings: Record<string, unknown>;
  state: Record<string, unknown>;
}

export interface EpisodeEntry {
  index: number;
  name: string;
  path: string;
  ext: string;
  size: number;
  sizeText: string;
  mtimeMs: number;
}

export interface EpisodeListResult {
  ok: boolean;
  dir: string;
  episodes: EpisodeEntry[];
  error: string;
}

export interface MediaProbeResult {
  ok: boolean;
  path: string;
  name?: string;
  duration?: number;
  durationText?: string;
  width?: number;
  height?: number;
  /** ffprobe 实测比值描述(如 ≈1.74:1);不是 16:9/9:16 二元画幅标签 */
  aspect?: string;
  widthHeightText?: string;
  fps?: number;
  fpsText?: string;
  codec?: string;
  bitrate?: number;
  sizeBytes?: number;
  sizeText?: string;
  frameCount?: number;
  error?: string;
}

export interface DirectoryCheckResult {
  ok: boolean;
  exists: boolean;
  readable: boolean;
  writable: boolean;
  error: string;
}

export interface PickResult {
  canceled: boolean;
  path: string;
  /** multiSelections 时主进程返回的全部选中目录；单选场景与 [path] 等价 */
  paths?: string[];
}

export interface TaskProgressEvent {
  task: string;
  /**
   * PRD v4.3 §9.1:phase 只表状态(start/running/done/error;旧脚本仍可能发
   * probing/run,消费方一律按 stage 判阶段、按 phase 判状态)。
   */
  phase: 'start' | 'probing' | 'run' | 'running' | 'done' | 'error';
  percent: number;
  current?: number;
  total?: number;
  file?: string;
  /** 产线事件里被 task=pipeline 覆盖前的原始阶段名(ocr/plan/draft…) */
  pipelineTask?: string;
  /** §9.1 新增:事件所属 Job id;缺省时前端按 kind 回落 */
  taskId?: string;
  /** §9.1 新增:阶段名 probe|ocr|merge|plan|validate|draft|verify|template|snapshot|render|llm-batch */
  stage?: string;
  /** §9.1 新增:计数的单位 episode|clip|batch */
  unit?: 'episode' | 'clip' | 'batch';
  /** §9.1 新增:事件所属工程;界面按它把进度只挂到当前工程 */
  projectId?: string;
}

/** desktop:job-list / desktop:job-get 返回的 Job 投影(主进程 job.cjs projectJob) */
export interface JobViewPayload {
  id: string;
  kind: string;
  projectId?: string;
  label: string;
  status: string;
  stage?: string;
  stages?: string[];
  stagePercents?: Record<string, number>;
  percent: number;
  current?: number;
  total?: number;
  unit?: string;
  file?: string;
  message?: string;
  error?: string;
  logs?: Array<{ text: string; at: number; stage?: string }>;
  startedAt?: number;
  finishedAt?: number;
  updatedAt: number;
}

/** 产线切片 spec:必填三项由导入页组装;其余缺省由主进程/契约补齐 */
export interface DesktopPipelineSpec {
  jobId: string;
  draftName: string;
  materialDir: string;
  endingDir?: string;
  draftOutputDir?: string;
  workDir?: string;
  timelineCount?: number;
  minTotal?: number;
  maxTotal?: number;
  maxOverlapPct?: number;
  endPad?: number;
  startLead?: number;
  endingSegmentCount?: number;
  ffmpegPath?: string;
  pythonPath?: string;
  /** 多模板池(U5d):顺序即配比,产线按 plan.tsv 行号轮换回写单值字段 */
  head_templates?: string[];
  tail_templates?: string[];
  /**
   * 勾选组合(阶段 3 用户实际勾选的条目):随 spec 下发产线,
   * run_pipeline 直接以其 start/end 生成修正,不再二次重排组合。
   */
  combos?: Array<{
    no: number;
    startMs: number;
    endMs: number;
    startEpisode?: number;
    endEpisode?: number;
  }>;
  [key: string]: unknown;
}

/**
 * 产线运行结果(Python result.json 原样字段 + 主进程回填)。
 * 失败形态:{ok:false, error, stage?, stderrTail?, canceled?};索引签名兜住 Python 侧扩展字段。
 */
export interface DesktopPipelineResult {
  ok: boolean;
  error?: string;
  /** contract=spec 校验未过 / busy=已有任务在跑 / prepare=建目录写文件失败 */
  stage?: string;
  canceled?: boolean;
  workDir?: string;
  specPath?: string;
  draftPath?: string;
  planTsv?: string;
  snapshotPath?: string;
  timelines?: number;
  minSeconds?: number;
  maxSeconds?: number;
  maxOverlapPct?: number;
  /** MP4 直出产物(本轮新功能):成功时为每条成片一个 MP4 绝对路径;未开启/跳过为空数组 */
  mp4Files?: string[];
  failedStep?: string;
  warnings?: string[];
  stderrTail?: string;
  [key: string]: unknown;
}

/** plan.tsv 一行切点:no 序号 / start·end 绝对秒 / tail 片尾段号 / title 标题 / open·endq 开头结尾句 */
export interface PlanRow {
  no: number;
  start: number;
  end: number;
  tail: string;
  title: string;
  open: string;
  endq: string;
}

/** offsets.json 里的单个素材文件;n 序号 / dur 时长 / start 累计起点秒 / w·h·fps 探测不到为 null */
export interface OffsetsFile {
  n: number | null;
  dur: number | null;
  start: number | null;
  name: string | null;
  w: number | null;
  h: number | null;
  fps: number | null;
}

export interface OffsetsInfo {
  ok: boolean;
  files: OffsetsFile[];
  total: number | null;
}

/** subs_abs.tsv 一行台词:文件内 a–b / 绝对 aAbs–bAbs,均秒 */
export interface SubsRow {
  n: number;
  a: number;
  b: number;
  aAbs: number;
  bAbs: number;
  text: string;
}

/** spec_draft.json 一行草稿切点:file 是集号,at_s 是文件内秒;ending 是片尾段号(int,与 plan.tsv tail 列 "tN" 对应) */
export interface SpecDraftRow {
  idx: number;
  start: { file: number; at_s: number };
  end: { file: number; at_s: number };
  ending: number;
  expected_s: number;
}

/** spec_draft.json:multitimeline_builder 的草稿 spec(重点字段,其余走索引签名) */
export interface SpecDraft {
  draft_name?: string;
  canvas?: { width: number; height: number };
  fps?: number;
  rows?: SpecDraftRow[];
  [key: string]: unknown;
}

/**
 * desktop:pipeline-artifacts 结果:上次产线 workDir 的产物汇总。
 * 文件缺哪个对应字段就是 null 并记入 missing;没跑过产线 → {ok:false, error}。
 */
export interface PipelineArtifacts {
  ok: boolean;
  workDir: string;
  plan: { ok: boolean; rows: PlanRow[]; skipped: number } | null;
  offsets: OffsetsInfo | null;
  subs: { ok: boolean; rows: SubsRow[]; skipped: number } | null;
  specDraft: SpecDraft | null;
  result: DesktopPipelineResult | null;
  /** 缺失/解析失败的产物(文件名,或「xx 解析失败」类文案) */
  missing: string[];
  error?: string;
}

/** 快照目录里的一个真实文件(顶层普通文件) */
export interface SnapshotFile {
  name: string;
  size: number;
  path: string;
}

/**
 * workDir/snapshot/<draftName> 的一份真实明文快照。
 * createdAt/sizeBytes 取自文件系统,不是渲染层造的展示值。
 */
export interface PipelineSnapshot {
  id: string;
  label: string;
  createdAt: string;
  mtimeMs: number;
  sizeBytes: number;
  /** 同批产线的 snapshot/plan.tsv 是否存在 */
  hasPlan: boolean;
  dirPath: string;
  files: SnapshotFile[];
}

/**
 * desktop:pipeline-snapshots 结果:上次产线 workDir 下真实落盘的快照。
 * 没跑过产线/没产出快照 → {ok:false, items:[], reason}。
 */
export interface PipelineSnapshotsResult {
  ok: boolean;
  workDir: string;
  items: PipelineSnapshot[];
  missing: string[];
  plan: SnapshotFile | null;
  reason?: string;
}

/** 单项修复入口:auto=应用自己能修(建目录/改回自带路径);guide=只能给步骤 */
export interface DesktopEnvFixInfo {
  kind: 'auto' | 'guide';
  label: string;
  action?: string;
  steps?: string[];
  url?: string;
}

export interface DesktopEnvCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  /** 非 pass 项才有:一键修复或分步指引 */
  fix?: DesktopEnvFixInfo;
}

/** 预检三态:pass 通过 / warn 警告(附兜底) / fail 阻断(02-PRD.md §17.1) */
export type PreflightStatus = 'pass' | 'warn' | 'fail';

/**
 * desktop:pipeline-preflight 单项:lib/preflight.cjs computePreflight 产出。
 * 素材 7 项(res-mix / ending-size / bgm-sets / fps-mix / ending-portrait / draft-writable / disk)
 * + 编排 3 项(dup-endings / overlap / tail-reuse)。
 */
export interface PreflightItem {
  id: string;
  label: string;
  status: PreflightStatus;
  detail: string;
  /** 依赖产线产物但产物缺失 = 未判定(warn),不是失败 */
  unrun?: boolean;
}

/** desktop:pipeline-preflight 结果:10 项实算 + 聚合;缺数据折 warn+unrun,绝不造 pass */
export interface PreflightReport {
  items: PreflightItem[];
  summary: { pass: number; warn: number; fail: number; worst: PreflightStatus };
  /** not-run:产线未跑 / 产物整体缺失;ready:已可判定 */
  runState: 'not-run' | 'ready';
  /** 未判定项数(不参与 worst,也不阻断) */
  unrunCount: number;
}

export interface DesktopEnvCheckOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  pythonPath?: string;
  draftDir?: string;
  materialDir?: string;
  endingDir?: string;
  /** 仅用户主动点「重新检测」时传 true；默认读主进程共享缓存，不重复跑体检 */
  force?: boolean;
}

export interface DesktopEnvCheckReport {
  checks: DesktopEnvCheckItem[];
  summary: { pass: number; warn: number; fail: number; worst: 'pass' | 'warn' | 'fail' };
  /** 真正会拦住生成的检查项 id；其余 fail 只是提醒 */
  blocking?: string[];
  generatedAt: string;
}

/** desktop:env-fix 结果:message 说明做了什么,envReport 是修完后的最新体检 */
export interface DesktopEnvFixResult {
  ok: boolean;
  message: string;
  kind?: 'auto' | 'guide';
  checkId: string;
  envReport?: DesktopEnvCheckReport;
}

/**
 * desktop:draft-inspect 单个草稿摘要:lib/draft-inspect.cjs summarizeDraft 产出。
 * durationMs 由顶层 duration(微秒)折算;canvas 是 canvas_config(缺省回退顶层 canvas 字段);
 * Overlay = name=="Overlay" 的 video 轨,单独计 overlayTracks 不重复计 videoTracks。
 */
export interface DesktopDraftSummary {
  durationMs: number | null;
  videoTracks: number;
  audioTracks: number;
  textTracks: number;
  overlayTracks: number;
  segments: number;
  canvas: { width: number; height: number } | null;
  fps: number | null;
  scaleViolations: number;
  timelines: number | null;
}

/** 多时间线子时间线盘点(11.x 草稿 Timelines/<uuid>/draft_content.json 逐个 classify) */
export interface DesktopDraftTimelinesInfo {
  count: number;
  plaintext: number;
  encrypted: number;
}

/** desktop:draft-inspect 单个草稿:status 决定 UI 红黄绿(plaintext 绿 / encrypted·multitimeline 黄 / broken·empty 红) */
export interface DesktopDraftInfo {
  name: string;
  path: string;
  status: 'plaintext' | 'encrypted' | 'empty' | 'broken' | 'multitimeline';
  summary: DesktopDraftSummary | null;
  timelines: DesktopDraftTimelinesInfo | null;
  metaStatus: 'plaintext' | 'encrypted' | 'missing' | null;
  mtimeMs: number;
}

/** desktop:draft-inspect 结果:ok=false 时 error 有值;empty 只进 total 不进其余桶 */
export interface DesktopDraftInspectReport {
  ok: boolean;
  root: string;
  drafts: DesktopDraftInfo[];
  summary: { total: number; plaintext: number; encrypted: number; broken: number; multitimeline: number };
  warnings: string[];
  error?: string;
}

/** 模板库文件项(文件名即展示名;thumbPath=导入时抽帧的缩略图,可能没有) */
export interface DesktopTemplateFile { name: string; path: string; thumbPath?: string }
/** 模板库清单:head/tail 两桶 */
export interface DesktopTemplateList { ok: boolean; head: DesktopTemplateFile[]; tail: DesktopTemplateFile[]; error?: string }
/** 模板导入结果 */
export interface DesktopTemplateImport { ok: boolean; canceled?: boolean; name?: string; path?: string; converted?: boolean; error?: string }

export interface DesktopAppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  userData: string;
  configFile: string;
  dev: boolean;
  /** 内置示例项目目录(首启向导「先跑一遍」用);打包/开发都在 <root>/tools/sample-project */
  sampleDir?: string;
  /** 示例目录是否真的存在(打包漏带时为 false,UI 不要给入口) */
  sampleReady?: boolean;
}

/**
 * desktop:media-url 结果:ok 时 url 供 <video src> 使用(media:/// 协议);
 * 拒绝时 reason 是主进程白名单码(empty-roots/empty-path/traversal/drive-mismatch/outside-roots)。
 */
export interface DesktopMediaUrlResult {
  ok: boolean;
  url?: string;
  reason?: string;
}

/** 参数中心 schema 项，设置面板按此自动渲染控件 */
export interface ProjectParamSchemaItem {
  key: string;
  group: string;
  label: string;
  type: 'number' | 'boolean' | 'string' | 'enum';
  default: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** true 时设置面板渲染拉拽条(input type=range),否则用数字输入框 */
  slider?: boolean;
  options?: { value: string; label: string }[];
  advanced?: boolean;
  target?: string | null;
  hint?: string;
  risk?: string;
}

export interface ProjectConfigResponse {
  config: Record<string, number | string | boolean | string[]>;
  schema: ProjectParamSchemaItem[];
  groups: string[];
  presets: Record<string, Record<string, number | string | boolean>>;
}

/**
 * v2.0 钩子类型枚举(W2.1 数据模型)。主进程/产线侧 hook_type 保留任意字符串以兼容
 * 旧自由文本数据(如「悬念断点」);前端按本枚举消费,未知值原样展示不报错。
 */
export type HookType = 'conflict' | 'reversal' | 'suspense' | 'emotion' | 'spectacle';

/** AI 标记点：时间码一律来自 subs_abs.tsv 实测，LLM 不产时间码 */
export interface AiPoint {
  point_id: string;
  episode: number;
  sub_index: number;
  start_ms: number;
  end_ms: number;
  type: 'highlight' | 'hook';
  score: number;
  /** 模型自评置信度 0~1（非统计校准概率）；本地规则、旧数据或模型未提供时缺省 */
  confidence?: number;
  description: string;
  tag: string;
  content?: string;
  narration_candidates?: string[];
  assigned_narration?: string;
  end_point_reason?: string;
  /** 钩子类型:推荐取 HookType 枚举;历史数据可能是自由文本,展示侧需容忍 */
  hook_type?: HookType | string;
  /** 钩子强度 0~100(与 0~1 的 score 区分);缺省表示未评定 */
  hook_score?: number;
  /** W2.2:为什么选它的一句话理由(落盘于 ai_highlight.json,LLM 或规则兜底产出) */
  reason?: string;
  /** W2.3:点在成片里的担当(用户快捷标记);空 = 未指定 */
  role_use?: 'opening' | 'ending' | '';
  source?: 'ai' | 'manual';
  /** W5.2 评分模型数据化:题材×钩子类型权重(0.1~1.6);未选题材/旧产物无此键 */
  hook_weight?: number;
  /** W5.2 加权分 = 规则分 × hook_weight,钳位 0-100;llm_hooks 分析收尾烘焙落盘 */
  hook_score_weighted?: number;
}

export interface AiAnalyzeResult {
  ok: boolean;
  used: boolean;
  reason: string;
  points: AiPoint[];
  cacheHit: boolean;
  warnings: string[];
}

export interface ComboItem {
  no: number;
  startMs: number;
  endMs: number;
  startEpisode: number;
  endEpisode: number;
  openType: string;
  endType: string;
  narration?: string;
  /** W2.4 三梯队:结尾/开头钩子强度分 0-100(组合器透传,缺省未评定) */
  endHookScore?: number;
  startHookScore?: number;
  /** W5.2 评分模型数据化:结尾钩子加权分(规则分×题材钩子权重,0-100);
   *  旧产物/未选题材时组合器回退为规则分,消费端无需判空分支 */
  endHookScoreWeighted?: number;
  /** W2.5 悬念卡点结尾:结尾卡点类型(hook=悬念点收尾;highlight_fallback=原片收尾) */
  endingHook?: string;
  /** W2.6 黄金 3 秒重剪:开头已前置到钩子点起剪(前 3 秒冲突画面+标题) */
  goldenOpen?: boolean;
  /** W3.2 变体工厂:来源基底组合的 no;有此字段即为变体 */
  variantOf?: number;
  /** W3.2 变体工厂:展示标签 -V1..-V12(单剧情点批量防查重) */
  variantLabel?: string;
}

export interface ComboEstimate {
  total: number;
  available: number;
  headQuota: number;
  tailQuota: number;
  warnings: string[];
  combos: ComboItem[];
  /** W5.1 爆款结构库:显式给题材时组合器回传的结构建议摘要;无题材/旧产物无此键 */
  structure?: StructureSummary;
}

/** W5.1 结构库摘要(combo_planner structure_lib.structure_summary 落盘形态,snake_case 直传) */
export interface StructureSummary {
  genre: string;
  openingAdvice: string;
  hook_flow: string[];
  beat_lines: string[];
}

/** comboEstimate 返回类型的规格同名别名(§4 F4);形状与 ComboEstimate 一致,旧类型不动 */
export type ComboEstimateResult = ComboEstimate;

/** 聚合卡里的精简点:只带网格展示要用的字段(spec §4 F3) */
export interface MaterialTagPoint {
  point_id: string;
  type: 'highlight' | 'hook';
  start_ms: number;
  end_ms: number;
  score: number;
}

/** 一集一张打标卡;durationSec 只取 probe 实测,无数据给 null 不估算 */
export interface MaterialTagEpisode {
  episode: number;
  durationSec: number | null;
  highlightCount: number;
  hookCount: number;
  pointCount: number;
  points: MaterialTagPoint[];
}

export interface MaterialTagsResult {
  ok: boolean;
  /** ok=false 时的如实原因(缺 subs_abs.tsv 台词表等) */
  reason?: string;
  episodes: MaterialTagEpisode[];
  totalPoints: number;
  generatedAt?: string;
}

/** 点级 upsert 结果:成功带新 point_id 与最新点列表,失败 error 如实 */
export interface AiPointsUpsertResult {
  ok: boolean;
  pointId?: string;
  points: AiPoint[];
  error?: string;
}

/** 点级删除结果:removed=false 表示编号不存在 */
export interface AiPointsDeleteResult {
  ok: boolean;
  removed: boolean;
  points: AiPoint[];
  error?: string;
}

export interface LlmTestResult {
  ok: boolean;
  message: string;
  models: string[];
}

/** 多供应商接入：清单条目（非敏感字段；Key 只回掩码） */
export interface LlmProvider {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  createdAt?: string;
  keyMasked?: string;
}

/** 保存清单时的条目：_key 为本次要写入的明文 Key（主进程写完即剥除，绝不落 config） */
export interface LlmProviderInput {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  createdAt?: string;
  _key?: string;
}

export interface LlmProvidersResult {
  providers: LlmProvider[];
  activeProviderId: string;
}

export interface SampleFrame {
  no: number;
  ok: boolean;
  at?: number;
  episode?: number;
  url?: string;
  reason?: string;
}

export interface SampleFramesResult {
  ok: boolean;
  reason: string;
  frames: SampleFrame[];
}

/** 工程库条目（PRD F1） */
export interface ProjectSummary {
  id: string;
  title: string;
  sourceDir: string;
  stage: number;
  canvas: { width: number; height: number } | null;
  rightsConfirmedAt: string | null;
  lastOpenedAt?: string;
  updatedAt?: string;
  workDir: string;
}

export interface ProjectListResult {
  currentId: string | null;
  projects: ProjectSummary[];
  /** 读取失败时的真实原因;主进程正常返回时缺省 */
  ok?: boolean;
  error?: string;
}

export interface ProjectCommandResult {
  ok: boolean;
  project: ProjectSummary | null;
  error?: string;
}

/** 分析流水线（probe→ocr→merge）结果；aiAnalyze 在其之后跑高光识别 */
export interface AnalysisRunResult {
  ok: boolean;
  canceled?: boolean;
  reason: string;
  points: AiPoint[];
  workDir?: string;
}

/** 预览片段：跨集组合时按集拆分，渲染层顺序播放 */
export interface PreviewSegment {
  episode: number;
  path: string;
  atSec: number;
  durationSec: number;
}

/** 真实预览解析结果：起止点换回「第几集 + 集内秒」 */
export interface PreviewResolveResult {
  ok: boolean;
  reason?: string;
  path?: string;
  atSec?: number;
  durationSec?: number;
  /** 组合跨集时，第一集之外还剩多少秒（UI 如实提示） */
  tailSec?: number;
  /** 按集拆分的连续播放片段 */
  segments?: PreviewSegment[];
}

/** W4.1 平台适配出包：出包请求（勾选组合 + 平台 + 剧名） */
export interface PlatformPackRequest {
  platform: 'douyin' | 'kuaishou' | 'channels' | string;
  projectName: string;
  /** 勾选的组合（estimate.combos 子集；hookType = 结尾点 hook_type 映射） */
  combos: Array<{
    no: number;
    startMs: number;
    endMs: number;
    startEpisode: number;
    endEpisode: number;
    narration?: string;
    hookType?: string;
    /** W4.2 封面：该组合选中的抽帧（sampleFrames 帧，data URL）与模板 id */
    coverFrame?: { ok: boolean; url?: string; episode?: number };
    coverTemplate?: string;
  }>;
}

/** W4.1 平台适配出包：单条出包结果 */
export interface PlatformPackItem {
  comboNo: number;
  dir: string;
  title: string;
  topics: string[];
  valid: boolean;
  suggestions: string[];
  written: boolean;
  /** W4.2 封面落盘路径（随包 covers/） */
  cover?: string;
  error?: string;
}

/** W4.1 平台适配出包：整体结果 */
export interface PlatformPackResult {
  ok: boolean;
  reason?: string;
  platform?: string;
  platformLabel?: string;
  packRoot?: string;
  resolution?: { width: number; height: number } | null;
  invalidCount?: number;
  items: PlatformPackItem[];
  /** W4.2 封面：落盘张数与各条封面计划 */
  coverCount?: number;
  coverPlans?: Array<{ comboNo: number; fileName: string; templateId: string; titleText: string; topicText: string }>;
}

/** W4.3 投放回流：一行素材投放效果（平台报表解析产物） */
export interface PerfRow {
  name: string;
  /** 消耗（元） */
  spend: number;
  /** 点击率（%） */
  ctr: number;
  /** 转化数 */
  conversions: number;
}

/** W4.3 投放回流：汇总（素材数/总消耗/加权平均CTR/总转化） */
export interface PerfSummary {
  count: number;
  spend: number;
  ctr: number;
  conversions: number;
}

/** W4.3 投放回流：报表读取结果 */
export interface PerfListResult {
  ok: boolean;
  reason?: string;
  rows: PerfRow[];
  summary?: PerfSummary | null;
  platform?: string;
  importedAt?: string;
}

/** W4.3 投放回流：报表导入结果 */
export interface PerfImportResult extends PerfListResult {
  file?: string;
}

/** W4.5 LLM 成本：一次/一剧的账目行 */
export interface LlmUsageBucket {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  /** 累计费用(元);未知模型单价 → null(前端如实显示「—」) */
  cost: number | null;
  durationMs: number;
  batches: number;
  /** 每千 token 均价(元);无费用数据 → 0 */
  costPerKToken: number;
  projectId?: string;
  projectTitle?: string;
  lastAt?: string;
}

/** W4.5 LLM 成本仪表盘:汇总结果 */
export interface LlmUsageSummaryResult {
  ok: boolean;
  hasData: boolean;
  project: LlmUsageBucket;
  total: LlmUsageBucket;
}

/** W6.5 版本公告:release notes 摘要(update-release-notes.cjs summarizeNotes 的镜像) */
export interface ReleaseNotesSummary {
  /** 首个 # 标题(无则为空串) */
  title: string;
  /** 摘要行(含 ##/### 分节头与 - 列表,最多 8 行) */
  bullets: string[];
  /** 是否还有更多内容未展示(完整版看 releaseUrl) */
  hasMore: boolean;
  /** 原始非空内容行总数 */
  totalLines: number;
}

/** 自动更新状态（update-service.cjs publicState 的镜像） */
export interface UpdateState {
  state: 'idle' | 'checking' | 'available' | 'latest' | 'downloading' | 'downloaded' | 'error';
  message: string;
  percent?: number;
  busy?: string;
  at?: number;
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  downloadedFile: string | null;
  /** W6.5 版本公告:release notes 摘要;未检查过/无 release 时为 null */
  releaseNotes?: ReleaseNotesSummary | null;
}

export interface DesktopBridge {
  platform: string;
  initialConfig: DesktopConfig | null;
  getConfig(): Promise<DesktopConfig>;
  setConfig(patch: Record<string, unknown>): Promise<DesktopConfig>;
  loadState(key: string): Promise<unknown>;
  saveState(key: string, value: unknown): Promise<boolean>;
  pickDirectory(options?: { title?: string; defaultPath?: string; multiSelections?: boolean }): Promise<PickResult>;
  pickFile(options?: {
    title?: string;
    defaultPath?: string;
    filters?: { name: string; extensions: string[] }[];
  }): Promise<PickResult>;
  /** 拖拽 File → 真实磁盘路径(Electron webUtils;必须在 drop 事件处理器内同步调用) */
  getPathForFile(file: File): string;
  /** options.adopt=false = 只列文件,不把该目录采纳为片尾库目录(片尾库预览导入用) */
  listEpisodes(dir: string, options?: { adopt?: boolean }): Promise<EpisodeListResult>;
  checkDirectory(
    dir: string,
    options?: { writable?: boolean },
  ): Promise<DirectoryCheckResult>;
  ffmpegStatus(): Promise<DesktopFfmpegStatus>;
  setFfmpegPath(exePath: string): Promise<{ ok: boolean; error?: string; status: DesktopFfmpegStatus }>;
  probeMedia(filePath: string): Promise<MediaProbeResult>;
  /** options.adopt=false = 只探测,不把该目录采纳为片尾库目录(片尾库预览导入用) */
  probeDirectory(
    dir: string,
    options?: { adopt?: boolean },
  ): Promise<EpisodeListResult & { probes: MediaProbeResult[] }>;
  pipelineRun(spec: DesktopPipelineSpec): Promise<DesktopPipelineResult>;
  pipelineCancel(): Promise<boolean>;
  pipelineArtifacts(): Promise<PipelineArtifacts>;
  pipelineSnapshots(): Promise<PipelineSnapshotsResult>;
  pipelinePreflight(): Promise<PreflightReport>;
  envCheck(opts?: DesktopEnvCheckOptions): Promise<DesktopEnvCheckReport>;
  /** 一键修复一个检测项;成功时 envReport 已是修复后重测的结果 */
  envFix(payload: { checkId: string; opts?: DesktopEnvCheckOptions }): Promise<DesktopEnvFixResult>;
  /** 启动后台体检推送:窗口加载完成后主进程主动给一次 */
  onEnvStatus(callback: (report: DesktopEnvCheckReport) => void): () => void;
  /** 草稿检查(只读):root 缺省时主进程自动探测剪映默认草稿根;inspectDraftsRoot 结果原样返回 */
  draftInspect(root?: string): Promise<DesktopDraftInspectReport>;
  mediaUrl(absPath: string): Promise<DesktopMediaUrlResult>;
  openPath(target: string): Promise<boolean | { ok: boolean; error?: string }>;
  /** 系统浏览器打开 http(s) 链接(只放行 http/https) */
  openUrl(url: string): Promise<{ ok: boolean; error?: string }>;
  /** 模板库:片头/片尾模板清单 */
  templateList(): Promise<DesktopTemplateList>;
  /** 导入模板视频/图片(kind=head|tail),图片自动转 5s 模板视频 */
  templateImport(kind: 'head' | 'tail'): Promise<DesktopTemplateImport>;
  /** 删除模板库内文件 */
  templateDelete(target: string): Promise<{ ok: boolean; error?: string }>;
  /** 原生确认框:确定/取消(替代 window.confirm,Electron 渲染进程不可用后者) */
  showConfirm(options: { message: string; title?: string }): Promise<boolean>;
  /** 原生提示框:单"确定"按钮(替代 window.alert) */
  showAlert(options: { message: string; title?: string; detail?: string }): Promise<boolean>;

  /** 自动更新（PRD 12.3）：检查/下载/安装与状态订阅 */
  updateCheck(): Promise<{ ok: boolean; state: UpdateState }>;
  updateDownload(): Promise<{ ok: boolean; reason?: string; file?: string; state?: UpdateState }>;
  updateInstall(): Promise<{ ok: boolean; reason?: string }>;
  updateState(): Promise<UpdateState>;
  updateConfigGet(): Promise<{ autoCheck: boolean }>;
  updateConfigSet(patch: { autoCheck: boolean }): Promise<{ ok: boolean; autoCheck: boolean }>;
  getGithubTokenMasked(): Promise<{ masked: string }>;
  setGithubToken(token: string): Promise<{ ok: boolean; error?: string }>;
  onUpdateStatus(callback: (state: UpdateState) => void): () => void;

  setPage(pageId: string): void;
  appInfo(): Promise<DesktopAppInfo>;
  onProgress(callback: (event: TaskProgressEvent) => void): () => void;
  /** PRD v4.3 §7.3:落盘 Job 列表(关机重启后仍能看到上次断在哪) */
  jobList(): Promise<{ ok: boolean; jobs: JobViewPayload[]; enabled?: boolean; error?: string }>;
  jobGet(id: string): Promise<{ ok: boolean; job?: JobViewPayload; error?: string }>;
  /** 取消某一条 Job(按 kind 派发到对应链路);fired=false 表示该链路没有进行中的任务 */
  jobCancel(id: string): Promise<{ ok: boolean; id?: string; fired?: boolean; error?: string }>;
  /** 参数中心：读配置+schema、按 patch 更新、套用预设 */
  getProjectConfig(): Promise<ProjectConfigResponse>;
  setProjectConfig(patch: Record<string, unknown>): Promise<ProjectConfigResponse>;
  applyPreset(name: string): Promise<ProjectConfigResponse>;
  /** AI 分析：跑本地 LLM 链，失败降级并返回如实状态 */
  aiAnalyze(): Promise<AiAnalyzeResult>;
  /** 取消进行中的 AI 分析(杀 llm_hooks 进程树);没有进行中任务返回 false */
  aiAnalyzeCancel?(): Promise<boolean>;
  /** 工作台读写标记点（人工增删改、换一句旁白） */
  getAiPoints(): Promise<AiPoint[]>;
  setAiPoints(points: AiPoint[]): Promise<boolean>;
  /** 点级标记:单点增改,point_id 缺省时主进程自动分配;返回最新点列表 */
  aiPointsUpsert(point: Partial<AiPoint>): Promise<AiPointsUpsertResult>;
  /** 点级删除:按 point_id 删一个点,编号不存在时 removed=false */
  aiPointsDelete(pointId: string): Promise<AiPointsDeleteResult>;
  /** 素材打标聚合:分集网格的集号/时长/高光数/钩子数;缺台词表 {ok:false, reason} */
  materialTags(): Promise<MaterialTagsResult>;
  /** 组合器实时预估：数量/时长/前 N 集权重联动;overrides 临时覆盖白名单参数不落盘。
   *  pointIds(v3.1 候选三态):只组合这些点,[] =显式空集,未传=全部点 */
  comboEstimate(overrides?: Record<string, unknown>, pointIds?: string[]): Promise<ComboEstimateResult>;
  /** API Key 只存主进程独立文件，不进 config/spec/日志/快照；读回只有掩码 */
  getLlmKeyMasked(): Promise<string>;
  setLlmKey(key: string): Promise<{ ok: boolean; masked: string; error?: string }>;
  /** 真实连接测试：拉取端点 /models 列表并核对模型名 */
  llmTest(payload?: { baseUrl?: string; modelId?: string }): Promise<LlmTestResult>;
  /** 多供应商接入：清单 + 激活项 + 各供应商 Key 掩码（Key 本体不出主进程） */
  llmProvidersGet(): Promise<LlmProvidersResult>;
  /** 保存清单与激活项；条目可带临时 _key 字段，主进程写完即剥除；激活项同步 llmBaseUrl/llmModel */
  llmProvidersSet(payload: { providers: LlmProviderInput[]; activeProviderId: string }): Promise<LlmProvidersResult & { ok: boolean; error?: string }>;
  /** 单供应商连通性测试：baseUrl 只认清单内该条目的登记值（或编辑中的草稿地址），Key 只发给同一供应商的地址 */
  llmProviderTest(payload: { providerId: string; draft?: { baseUrl?: string; model?: string } }): Promise<LlmTestResult>;
  /** 工程库：列出全部工程与当前选中 */
  projectList(): Promise<ProjectListResult>;
  /** 当前打开工程；未打开返回 null */
  projectCurrent(): Promise<ProjectSummary | null>;
  /** 新建工程（按素材目录哈希落独立工作目录） */
  projectCreate(payload: { sourceDir: string; title?: string }): Promise<ProjectCommandResult>;
  /** 打开已有工程，后续点级/产物读写作用于该工程 */
  projectOpen(payload: { projectId: string }): Promise<ProjectCommandResult>;
  /** 更新工程元数据（标题/阶段/画布/版权确认时间） */
  projectUpdate(payload: { projectId: string; patch: Pick<ProjectSummary, 'title' | 'stage' | 'canvas' | 'rightsConfirmedAt'> }): Promise<ProjectCommandResult>;
  /** 跑素材分析：探测 → OCR → 合并台词表（subs_abs.tsv） */
  analysisRun(): Promise<AnalysisRunResult>;
  /** 取消当前分析任务 */
  analysisCancel(): Promise<boolean>;
  /** 真实预览：组合 → 素材文件 + 集内起点 + 时长 */
  previewResolve(payload: { episode: number; startMs: number; endMs: number }): Promise<PreviewResolveResult>;
  /** W4.1 平台适配出包：规格校验 + 标题/话题模板 + 出包目录落盘 */
  platformPack?(payload: PlatformPackRequest): Promise<PlatformPackResult>;
  /** W4.3 投放回流：导入平台 CSV 报表（csv 文本或 file 路径二选一；解析 + 落盘 + 汇总） */
  perfImport?(payload: { csv?: string; file?: string; platform?: string }): Promise<PerfImportResult>;
  /** W4.3 投放回流：读取已落盘报表（驾驶舱回流面板数据源） */
  perfList?(): Promise<PerfListResult>;
  /** W4.5 LLM 成本仪表盘：本剧/累计 token/费用/耗时汇总 */
  llmUsageSummary?(): Promise<LlmUsageSummaryResult>;
  /** 导出诊断包（日志 + 脱敏配置 + 工程索引） */
  diagnosticsExport(): Promise<{ ok: boolean; path?: string; error?: string }>;
  /** 建稿前合成预览：按切点表用本地 ffmpeg 抽真实帧 */
  sampleFrames(opts?: { count?: number }): Promise<SampleFramesResult>;
  /** 本机硬件规格（批量并发自动建议用）；浏览器预览返回 null */
  systemSpecs?(): Promise<SystemSpecs | null>;
}

/** desktop:system-specs 返回：自动建议 = clamp(min(核数÷2, 内存GB÷6), 1, 4) */
export interface SystemSpecs {
  cpuCores: number;
  totalMemGB: number;
  freeMemGB: number;
  suggested: number;
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
    /** 浏览器预览 mock 桥的固定入口(整页跳转后页面模块重新求值,仍需复用同一份 mock) */
    __MUXI_BROWSER_BRIDGE__?: DesktopBridge;
    /** 桌面壳路由标记：navigateTo 据此改为窗口内切换 */
    __SLICE_DESKTOP__?: boolean;
  }
}

export const getDesktop = (): DesktopBridge | undefined => {
  if (typeof window === 'undefined') return undefined;
  const mock = (window as Window & { __MUXI_BROWSER_BRIDGE__?: DesktopBridge }).__MUXI_BROWSER_BRIDGE__;
  // 浏览器预览的 mock 与页面模块同时求值;装在固定 key 上,整页跳转后仍是同一份 mock
  return mock ?? window.desktop;
};

/**
 * 桌面桥访问入口。必须用 getter 而不是模块级快照：
 * 浏览器预览的 mock 桥在页面模块求值期才装入 window.desktop，
 * 快照会让所有消费侧永远拿到 undefined。桌面端 preload 早于页面脚本，getter 行为不变。
 */
export const desktop: DesktopBridge | undefined = new Proxy(
  {},
  {
    get(_target, prop, receiver) {
      const bridge = getDesktop();
      if (bridge === undefined || bridge === null) return undefined;
      const value = Reflect.get(bridge as object, prop, receiver);
      return typeof value === 'function' ? value.bind(bridge) : value;
    },
    has(_target, prop) {
      const bridge = getDesktop();
      return bridge !== undefined && bridge !== null && prop in (bridge as object);
    },
  },
) as DesktopBridge | undefined;

/** 是否存在可用桌面桥(现取 window,不用快照) */
export const isDesktop = getDesktop() !== undefined;
