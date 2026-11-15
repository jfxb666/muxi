/**
 * 浏览器预览用桌面桥 mock：模拟 5 个已注册工程 + analysisRun/pipelineRun 走真实时序。
 * 仅注入 window.desktop；不改动任何业务代码。playwright/browser 联调后可删除。
 * 用法：在页面加载前 <script src="/install-browser-mock.js"> 或在控制台手动执行 installBrowserMock()。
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
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const sendProgress = (task, percent) => {
    window.dispatchEvent(new CustomEvent('desktop:progress', { detail: { task, percent } }));
  };
  window.desktop = {
    __isBrowserMock: true,
    projectList: async () => ({ currentId, projects }),
    projectCurrent: async () => projects.find((p) => p.id === currentId) ?? null,
    projectOpen: async ({ projectId }) => {
      const project = projects.find((p) => p.id === projectId);
      if (!project) return { ok: false, project: null, error: '工程不存在' };
      currentId = projectId;
      return { ok: true, project };
    },
    projectCreate: async () => ({ ok: false, project: null, error: '预览模式不支持新建' }),
    showConfirm: async () => true,
    showAlert: async () => {},
    projectUpdate: async () => ({ ok: false, project: null, error: '预览模式不支持更新' }),
    analysisRun: async () => {
      for (let percent = 0; percent <= 100; percent += 20) {
        sendProgress('analysis', percent);
        await delay(120);
      }
      return { ok: true, reason: '', points: [] };
    },
    analysisCancel: async () => true,
    aiAnalyze: async () => ({ ok: true, used: true, reason: '', points: [], cacheHit: false, warnings: [] }),
    pipelineRun: async (spec) => {
      for (const stage of ['probe', 'ocr', 'ai', 'plan', 'draft']) {
        sendProgress('pipeline', 0);
        await delay(150);
      }
      return { ok: true, timelines: 5, draftPath: `${spec.materialDir}/draft`, mp4Files: [], warnings: [] };
    },
    pipelineCancel: async () => true,
    materialTags: async () => ({ ok: true, episodes: [], totalPoints: 0 }),
    getAiPoints: async () => [],
    setAiPoints: async () => true,
    perfList: async () => {
      // 走查钩子:sessionStorage.abMockRows 可注入实验回流行(reload 后仍生效)
      let rows = [];
      try {
        rows = JSON.parse(window.sessionStorage.getItem('abMockRows') || '[]');
      } catch {
        rows = [];
      }
      return { ok: true, platform: 'browser-mock', importedAt: '', rows: Array.isArray(rows) ? rows : [] };
    },
    perfImport: async () => ({ ok: false, reason: '预览模式不支持导入', rows: [] }),
    llmUsageSummary: async () => ({ ok: true, hasData: false, project: { projectTitle: '', promptTokens: 0, completionTokens: 0, cost: null, costPerKToken: 0, calls: 0, batches: 0, durationMs: 0 }, total: { projectTitle: '', promptTokens: 0, completionTokens: 0, cost: null, costPerKToken: 0, calls: 0, batches: 0, durationMs: 0 } }),
    loadState: async () => null,
    saveState: async () => true,
    appInfo: async () => ({ sampleDir: '', sampleReady: false, version: 'browser-mock' }),
    getProjectConfig: async () => ({ ok: true, config: {}, schema: [] }),
    setProjectConfig: async (patch) => ({ ok: true, config: patch, schema: [] }),
    applyPreset: async () => ({ ok: true, config: {}, schema: [] }),
    comboEstimate: async () => ({ ok: true, total: 0, available: 0, headQuota: 0, tailQuota: 0, warnings: [], combos: [] }),
    getLlmKeyMasked: async () => '',
    setLlmKey: async () => ({ ok: true, masked: '' }),
    llmTest: async () => ({ ok: false, reason: '预览模式' }),
    setPage: () => {},
    onProgress: (callback) => {
      const handler = (event) => callback(event.detail);
      window.addEventListener('desktop:progress', handler);
      return () => window.removeEventListener('desktop:progress', handler);
    },
  };
}
if (typeof window !== 'undefined') installBrowserMock();
