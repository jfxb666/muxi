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
  phase: 'start' | 'probing' | 'done' | 'error';
  percent: number;
  current?: number;
  total?: number;
  file?: string;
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
