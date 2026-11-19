'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

/**
 * 渲染进程唯一的主进程入口：window.desktop。
 * 用 sendSync 只取一次初始配置（小 JSON、启动期同步换取首帧可用的本地路径）。
 */
let initialConfig = null;
try {
  initialConfig = ipcRenderer.sendSync('desktop:config-sync');
} catch {
  initialConfig = null;
}

/**
 * 主题恢复必须先于首帧（评审 P2）：React 挂载后再设 data-theme 会先画一帧默认主题。
 * 这里有同步的 initialConfig，立刻写入 documentElement；极端情况下 DOM 未就绪则挂 DOMContentLoaded。
 */
const applyInitialTheme = () => {
  const theme = initialConfig?.state?.settings?.theme;
  if (typeof theme !== 'string' || theme.length === 0) return;
  const root = document.documentElement;
  if (root) {
    root.setAttribute('data-theme', theme);
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.setAttribute('data-theme', theme);
    }, { once: true });
  }
};
try {
  applyInitialTheme();
} catch {
  // 主题恢复失败不阻塞启动，保持默认主题
}

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  initialConfig,

  getConfig: () => ipcRenderer.invoke('desktop:config-get'),
  setConfig: (patch) => ipcRenderer.invoke('desktop:config-set', patch),

  loadState: (key) => ipcRenderer.invoke('desktop:state-load', key),
  saveState: (key, value) => ipcRenderer.invoke('desktop:state-save', key, value),

  pickDirectory: (options) => ipcRenderer.invoke('desktop:pick-directory', options),
  pickFile: (options) => ipcRenderer.invoke('desktop:pick-file', options),

  /** 拖拽 File → 真实磁盘路径(webUtils;必须在 drop 事件处理器内同步调用) */
  getPathForFile: (file) => webUtils.getPathForFile(file),

  listEpisodes: (dir, options) => ipcRenderer.invoke('desktop:list-episodes', dir, options),
  checkDirectory: (dir, options) => ipcRenderer.invoke('desktop:check-directory', dir, options),

  ffmpegStatus: () => ipcRenderer.invoke('desktop:ffmpeg-status'),
  setFfmpegPath: (exePath) => ipcRenderer.invoke('desktop:ffmpeg-set-path', exePath),
  probeMedia: (filePath) => ipcRenderer.invoke('desktop:probe-media', filePath),
  probeDirectory: (dir, options) => ipcRenderer.invoke('desktop:probe-directory', dir, options),

  pipelineRun: (spec) => ipcRenderer.invoke('desktop:pipeline-run', spec),
  pipelineCancel: () => ipcRenderer.invoke('desktop:pipeline-cancel'),
  /** 上次产线 workDir 的产物汇总(plan/offsets/subs/spec_draft/result);没跑过 → {ok:false} */
  pipelineArtifacts: () => ipcRenderer.invoke('desktop:pipeline-artifacts'),
  /** 明文快照列表(S2):扫 workDir/snapshot/ 真实产物;没产出过 → {ok:false, reason} */
  pipelineSnapshots: () => ipcRenderer.invoke('desktop:pipeline-snapshots'),
  /** 预检真算(T15):素材 7 项 + 编排 3 项,从产线产物实算,返回 {items, summary} */
  pipelinePreflight: () => ipcRenderer.invoke('desktop:pipeline-preflight'),
  envCheck: (opts) => ipcRenderer.invoke('desktop:env-check', opts),
  /** 一键修复一个检测项:返回 {ok, message, envReport}(envReport 是修完后的最新体检) */
  envFix: (payload) => ipcRenderer.invoke('desktop:env-fix', payload),
  /** 草稿检查(只读):不传 root 时主进程自动探测剪映默认草稿根;返回 {ok, root, drafts, summary, warnings} */
  draftInspect: (root) => ipcRenderer.invoke('desktop:draft-inspect', root),

  /** 绝对路径 → media:/// 播放 URL(主进程过白名单;拒绝时 {ok:false, reason}) */
  mediaUrl: (filePath) => ipcRenderer.invoke('desktop:media-url', filePath),

  openPath: (target) => ipcRenderer.invoke('desktop:open-path', target),
  /** 用系统浏览器打开 http(s) 链接(只放行 http/https) */
  openUrl: (url) => ipcRenderer.invoke('desktop:open-url', url),
  templateList: () => ipcRenderer.invoke('desktop:template-list'),
  templateImport: (kind) => ipcRenderer.invoke('desktop:template-import', kind),
  templateDelete: (target) => ipcRenderer.invoke('desktop:template-delete', target),

  /** 原生确认框:确定/取消,返回 boolean(渲染进程 window.confirm 不可用,统一走主进程模态框) */
  showConfirm: (options) => ipcRenderer.invoke('desktop:dialog-confirm', options),
  /** 原生提示框:单"确定"按钮(替代 window.alert) */
  showAlert: (options) => ipcRenderer.invoke('desktop:dialog-alert', options),

  /** 自动更新(PRD 12.3):检查/下载/安装与状态订阅,设置页「软件更新」面板消费 */
  updateCheck: () => ipcRenderer.invoke('desktop:update-check'),
  updateDownload: () => ipcRenderer.invoke('desktop:update-download'),
  updateInstall: () => ipcRenderer.invoke('desktop:update-install'),
  updateState: () => ipcRenderer.invoke('desktop:update-state'),
  updateConfigGet: () => ipcRenderer.invoke('desktop:update-config-get'),
  updateConfigSet: (patch) => ipcRenderer.invoke('desktop:update-config-set', patch),
  getGithubTokenMasked: () => ipcRenderer.invoke('desktop:github-token-masked'),
  setGithubToken: (token) => ipcRenderer.invoke('desktop:github-token-set', token),
  onUpdateStatus: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('desktop:update-status', handler);
    return () => ipcRenderer.removeListener('desktop:update-status', handler);
  },

  setPage: (pageId) => ipcRenderer.send('desktop:set-page', pageId),

  appInfo: () => ipcRenderer.invoke('desktop:app-info'),

  getProjectConfig: () => ipcRenderer.invoke('desktop:project-config-get'),
  setProjectConfig: (patch) => ipcRenderer.invoke('desktop:project-config-set', patch),
  applyPreset: (name) => ipcRenderer.invoke('desktop:project-preset', name),
  aiAnalyze: () => ipcRenderer.invoke('desktop:ai-analyze'),
  /** 取消进行中的 AI 分析(llm_hooks 进程树) */
  aiAnalyzeCancel: () => ipcRenderer.invoke('desktop:ai-analyze-cancel'),
  getAiPoints: () => ipcRenderer.invoke('desktop:ai-points-get'),
  setAiPoints: (points) => ipcRenderer.invoke('desktop:ai-points-set', points),
  /** 点级标记:单点增改,不整份覆盖;point_id 缺省时主进程自动分配 */
  aiPointsUpsert: (point) => ipcRenderer.invoke('desktop:ai-points-upsert', point),
  /** 点级删除:按 point_id 删一个点;返回最新点列表供直接回填 */
  aiPointsDelete: (pointId) => ipcRenderer.invoke('desktop:ai-points-delete', pointId),
  /** 素材打标聚合:分集网格一次拿全(集号/时长/高光N/钩子M);缺台词表 → {ok:false, reason} */
  materialTags: () => ipcRenderer.invoke('desktop:material-tags'),
  /** 组合器实时预估:overrides 临时覆盖白名单参数,不落盘;无参调用保持原样。
   *  pointIds(v3.1 候选三态):只组合这些点,[] =显式空集,未传=全部点 */
  comboEstimate: (overrides, pointIds) => ipcRenderer.invoke(
    'desktop:combo-estimate',
    overrides === undefined && pointIds === undefined ? undefined : { overrides, pointIds },
  ),
  llmTest: (payload) => ipcRenderer.invoke('desktop:llm-test', payload),
  /** 工程库（PRD F1） */
  projectList: () => ipcRenderer.invoke('desktop:project-list'),
  projectCurrent: () => ipcRenderer.invoke('desktop:project-current'),
  projectCreate: (payload) => ipcRenderer.invoke('desktop:project-create', payload),
  projectOpen: (payload) => ipcRenderer.invoke('desktop:project-open', payload),
  projectUpdate: (payload) => ipcRenderer.invoke('desktop:project-update', payload),
  /** 素材分析流水线：探测 → OCR → 合并台词表 */
  analysisRun: () => ipcRenderer.invoke('desktop:analysis-run'),
  analysisCancel: () => ipcRenderer.invoke('desktop:analysis-cancel'),
  previewResolve: (payload) => ipcRenderer.invoke('desktop:preview-resolve', payload),
  /** W4.1 平台适配出包:规格校验+标题话题模板+出包目录落盘 */
  platformPack: (payload) => ipcRenderer.invoke('desktop:platform-pack', payload),
  /** W4.3 投放回流:平台 CSV 报表导入/读取 */
  perfImport: (payload) => ipcRenderer.invoke('desktop:perf-import', payload),
  perfList: () => ipcRenderer.invoke('desktop:perf-list'),
  /** W4.5 LLM 成本仪表盘:本剧/累计 token/费用/耗时汇总 */
  llmUsageSummary: () => ipcRenderer.invoke('desktop:llm-usage-summary'),
  diagnosticsExport: () => ipcRenderer.invoke('desktop:diagnostics-export'),
  sampleFrames: (opts) => ipcRenderer.invoke('desktop:sample-frames', opts),
  /** 本机硬件规格(批量并发自动建议):{cpuCores,totalMemGB,freeMemGB,suggested} */
  systemSpecs: () => ipcRenderer.invoke('desktop:system-specs'),
  getLlmKeyMasked: () => ipcRenderer.invoke('desktop:llm-key-masked'),
  setLlmKey: (key) => ipcRenderer.invoke('desktop:llm-key-set', key),
  /** 多供应商接入（自定义供应商）：清单读写 + 单供应商连通性测试 */
  llmProvidersGet: () => ipcRenderer.invoke('desktop:llm-providers-get'),
  llmProvidersSet: (payload) => ipcRenderer.invoke('desktop:llm-providers-set', payload),
  llmProviderTest: (payload) => ipcRenderer.invoke('desktop:llm-provider-test', payload),

  onProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:progress', handler);
    return () => ipcRenderer.removeListener('desktop:progress', handler);
  },

  /** PRD v4.3 §7.3:落盘 Job 列表/详情/取消(任务面板与常驻条的数据源) */
  jobList: () => ipcRenderer.invoke('desktop:job-list'),
  jobGet: (id) => ipcRenderer.invoke('desktop:job-get', id),
  jobCancel: (id) => ipcRenderer.invoke('desktop:job-cancel', id),
  // PRD P0:log_path 可打开(读尾部 / 系统程序打开)
  jobLogTail: (id, lines) => ipcRenderer.invoke('desktop:job-log-tail', { id, lines }),
  jobLogOpen: (id) => ipcRenderer.invoke('desktop:job-log-open', id),

  /** 启动后台体检结果(窗口加载完成后主进程主动推一次) */
  onEnvStatus: (callback) => {
    const handler = (_event, report) => callback(report);
    ipcRenderer.on('desktop:env-status', handler);
    return () => ipcRenderer.removeListener('desktop:env-status', handler);
  },
});
