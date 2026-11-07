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
  /** 产线配置(主进程启动时读一次选 Python 解释器) */
  pipeline?: { pythonPath?: string };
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
}

export interface TaskProgressEvent {
  task: string;
  /** run_pipeline.py 产线阶段用 start/run/done/error,探测类用 probing */
  phase: 'start' | 'probing' | 'run' | 'done' | 'error';
  percent: number;
  current?: number;
  total?: number;
  file?: string;
  /** 产线事件里被 task=pipeline 覆盖前的原始阶段名(ocr/plan/draft…) */
  pipelineTask?: string;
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
  failedStep?: string;
  warnings?: string[];
  stderrTail?: string;
  [key: string]: unknown;
}

export interface DesktopEnvCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface DesktopEnvCheckOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  pythonPath?: string;
  draftDir?: string;
  materialDir?: string;
  endingDir?: string;
}

export interface DesktopEnvCheckReport {
  checks: DesktopEnvCheckItem[];
  summary: { pass: number; warn: number; fail: number; worst: 'pass' | 'warn' | 'fail' };
  generatedAt: string;
}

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

export interface DesktopBridge {
  platform: string;
  initialConfig: DesktopConfig | null;
  getConfig(): Promise<DesktopConfig>;
  setConfig(patch: Record<string, unknown>): Promise<DesktopConfig>;
  loadState(key: string): Promise<unknown>;
  saveState(key: string, value: unknown): Promise<boolean>;
  pickDirectory(options?: { title?: string; defaultPath?: string }): Promise<PickResult>;
  pickFile(options?: {
    title?: string;
    defaultPath?: string;
    filters?: { name: string; extensions: string[] }[];
  }): Promise<PickResult>;
  listEpisodes(dir: string): Promise<EpisodeListResult>;
  checkDirectory(
    dir: string,
    options?: { writable?: boolean },
  ): Promise<DirectoryCheckResult>;
  ffmpegStatus(): Promise<DesktopFfmpegStatus>;
  setFfmpegPath(exePath: string): Promise<{ ok: boolean; error?: string; status: DesktopFfmpegStatus }>;
  probeMedia(filePath: string): Promise<MediaProbeResult>;
  probeDirectory(dir: string): Promise<EpisodeListResult & { probes: MediaProbeResult[] }>;
  pipelineRun(spec: DesktopPipelineSpec): Promise<DesktopPipelineResult>;
  pipelineCancel(): Promise<boolean>;
  envCheck(opts?: DesktopEnvCheckOptions): Promise<DesktopEnvCheckReport>;
  mediaUrl(absPath: string): Promise<DesktopMediaUrlResult>;
  openPath(target: string): Promise<boolean | { ok: boolean; error?: string }>;
  setPage(pageId: string): void;
  appInfo(): Promise<DesktopAppInfo>;
  onProgress(callback: (event: TaskProgressEvent) => void): () => void;
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
    /** 桌面壳路由标记：navigateTo 据此改为窗口内切换 */
    __SLICE_DESKTOP__?: boolean;
  }
}

export const desktop: DesktopBridge | undefined =
  typeof window === 'undefined' ? undefined : window.desktop;

export const isDesktop = Boolean(desktop);
