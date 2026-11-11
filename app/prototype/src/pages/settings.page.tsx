import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AppTopbar } from '@components/app-topbar';
import { usePrefersReducedMotion } from '@components/motion';
import {
  desktop,
  type DesktopEnvCheckReport,
  type DesktopDraftInspectReport,
  type DesktopDraftInfo,
  type ProjectParamSchemaItem,
  type ProjectConfigResponse,
  type ComboEstimate,
} from '../desktop/bridge';
import { navigateTo } from '../core/navigation';
import { PathText } from '../components/ui/path-text';
import { StatusDot } from '../components/ui/status-dot';
import { EmptyState } from '../components/ui/empty-state';
import { Toggle } from '../components/ui/toggle';
import {
  useSettingsStore,
  type AiProtocol,
  type ModelPurpose,
  type TestOutcome,
} from '../stores/settings.store';
import {
  Wrench,
  Cpu,
  Sliders,
  Settings2,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Search,
  X,
  ChevronDown,
  ChevronRight,
  Download,
  Upload,
  RotateCcw,
  KeyRound,
  Save,
  Loader2,
} from 'lucide-react';

/* 协议 / 状态 / 用途的中文映射（界面文案统一中文） */
const PROTOCOL_LABEL: Record<string, string> = {
  openai: 'OpenAI 兼容',
  anthropic: 'Anthropic',
  gemini: 'Gemini',
  azure: 'Azure OpenAI',
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  custom: '自定义',
};

const STATUS_LABEL: Record<'connected' | 'untested' | 'failed', string> = {
  connected: '已连通',
  untested: '未测试',
  failed: '连接失败',
};

const STATUS_DOT: Record<'connected' | 'untested' | 'failed', string> = {
  connected: 'bg-status-success',
  untested: 'bg-border-strong',
  failed: 'bg-status-error',
};

const PURPOSE_LABEL: Record<ModelPurpose, string> = {
  schedule: '排片规划',
  text: '文本处理',
  highlight: '高光打分',
  plot: '剧情分析',
  none: '未绑定',
};

/** 切协议时，接口地址占位文案交叉淡入（120ms） */
const BASE_URL_PLACEHOLDER: Record<AiProtocol, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  azure: 'https://{resource}.openai.azure.com',
  ollama: 'http://127.0.0.1:11434',
  lmstudio: 'http://127.0.0.1:1234/v1',
  custom: 'https://your-endpoint.example.com/v1',
};

const ROLES: { key: Exclude<ModelPurpose, 'none'>; label: string; desc: string }[] = [
  { key: 'schedule', label: '排片规划', desc: '集区间排片、片尾分配与顺序校验' },
  { key: 'text', label: '文本处理', desc: '标题、推荐理由与文案提炼' },
  { key: 'highlight', label: '高光打分', desc: 'AI 高光候选打分' },
  { key: 'plot', label: '剧情分析', desc: 'ASR 摘要与分集剧情' },
];

const TEST_OUTCOME_TITLE: Record<
  Exclude<TestOutcome, 'idle' | 'testing'>,
  string
> = {
  success: '连接正常',
  fail: '连接失败',
};

const INPUT_CLASS = 'ui-field';
const LABEL_CLASS = 'text-caption text-text-secondary';
const SECONDARY_BTN = 'ui-btn ui-btn--secondary';

/** 工程规则页签：预设按钮标签，按 getProjectConfig 返回的 presets 键渲染 */
const PRESET_LABELS: Record<string, string> = {
  default: '默认',
  count: '数量优先',
  rich: '丰富度优先',
};
const KEY_SAFETY_HINT = 'Key 只存本机主进程，不写入工程配置与快照';
const errMsg = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/* 环境检测项中文标签:后端给的 label 基本是英文 id,显示时映射;映射不到回退后端 label / 原始 id */
const ENV_CHECK_LABEL: Record<string, string> = {
  jianying: '剪映安装',
  'jianying-draft-root': '剪映草稿目录',
  ffmpeg: 'ffmpeg',
  ffprobe: 'ffprobe',
  python: 'Python 解释器',
  'python-venv-packages': '产线依赖包',
  'dir-material': '素材目录',
  'dir-ending': '片尾目录',
  'dir-draft': '草稿输出目录',
  disk: '磁盘空间',
  'ocr-env': 'OCR 运行时参数',
};

/* 红黄绿三态:状态点走 StatusDot 组件,文字用语义 token 色 */
const ENV_STATUS_TEXT: Record<'pass' | 'warn' | 'fail', string> = {
  pass: 'text-status-success',
  warn: 'text-status-warning',
  fail: 'text-status-error',
};

/* 草稿检查:五态归一到 StatusDot 三态(明文绿 / 密文·多时间线黄 / 异常·空红) */
const DRAFT_STATUS_DOT: Record<DesktopDraftInfo['status'], 'pass' | 'warn' | 'fail'> = {
  plaintext: 'pass',
  encrypted: 'warn',
  multitimeline: 'warn',
  broken: 'fail',
  empty: 'fail',
};

const DRAFT_STATUS_LABEL: Record<DesktopDraftInfo['status'], string> = {
  plaintext: '明文',
  encrypted: '剪映已加密',
  multitimeline: '多时间线',
  broken: '异常',
  empty: '空文件',
};

/** 微秒口径的 durationMs → 展示秒(1 位小数) */
const formatDraftSeconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

export default function SettingsPage() {
  /* 单次订阅（useShallow）：避免每次渲染重建对象导致的多余订阅更新 */
  const {
    section,
    materialPath,
    jianyingVersion,
    logRetentionDays,
    endingAllocation,
    outputDir,
    draftNamePattern,
    models,
    editingModelId,
    testOutcome,
    testMessage,
    modelListOpen,
    endpointModels,
    notice,
    writeCheck,
    ffmpeg,
    ffmpegBusy,
    episodes,
    episodeProbe,
  } = useSettingsStore(
    useShallow((s) => ({
      section: s.section,
      materialPath: s.materialPath,
      jianyingVersion: s.jianyingVersion,
      logRetentionDays: s.logRetentionDays,
      endingAllocation: s.endingAllocation,
      outputDir: s.outputDir,
      draftNamePattern: s.draftNamePattern,
      models: s.models,
      editingModelId: s.editingModelId,
      testOutcome: s.testOutcome,
      testMessage: s.testMessage,
      modelListOpen: s.modelListOpen,
      endpointModels: s.endpointModels,
      notice: s.notice,
      writeCheck: s.writeCheck,
      ffmpeg: s.ffmpeg,
      ffmpegBusy: s.ffmpegBusy,
      episodes: s.episodes,
      episodeProbe: s.episodeProbe,
    })),
  );

  const {
    setSection,
    startEditModel,
    addModel,
    updateModel,
    removeModel,
    fetchModelList,
    testConnection,
    setEndingAllocation,
    setOutputDir,
    setDraftNamePattern,
    setJianyingVersion,
    setLogRetentionDays,
    browsePath,
    clearNotice,
    verifyOutputDir,
    refreshFfmpeg,
    chooseFfmpegPath,
    clearFfmpegPath,
    probeMaterial,
  } = useSettingsStore(
    useShallow((s) => ({
      setSection: s.setSection,
      startEditModel: s.startEditModel,
      addModel: s.addModel,
      updateModel: s.updateModel,
      removeModel: s.removeModel,
      fetchModelList: s.fetchModelList,
      testConnection: s.testConnection,
      setEndingAllocation: s.setEndingAllocation,
      setOutputDir: s.setOutputDir,
      setDraftNamePattern: s.setDraftNamePattern,
      setJianyingVersion: s.setJianyingVersion,
      setLogRetentionDays: s.setLogRetentionDays,
      browsePath: s.browsePath,
      clearNotice: s.clearNotice,
      verifyOutputDir: s.verifyOutputDir,
      refreshFfmpeg: s.refreshFfmpeg,
      chooseFfmpegPath: s.chooseFfmpegPath,
      clearFfmpegPath: s.clearFfmpegPath,
      probeMaterial: s.probeMaterial,
    })),
  );

  /* 仅本地瞬时态：密钥草稿 / 模型搜索词（不明文回写、不明文回显） */
  const [keyDraft, setKeyDraft] = useState('');
  const [modelQuery, setModelQuery] = useState('');
  const [keyFocused, setKeyFocused] = useState(false);
  /* 第四页签「工程规则」独立开关：原三页签仍由 store.section 驱动，行为不变 */
  const [rulesActive, setRulesActive] = useState(false);

  /* 环境检测(桌面壳 envCheck,同步 spawn 剪映/ffmpeg/python,约 1-2 秒;结果只留在本页) */
  const [envReport, setEnvReport] = useState<DesktopEnvCheckReport | null>(null);
  const [envBusy, setEnvBusy] = useState(false);
  const [envError, setEnvError] = useState('');

  const runEnvCheck = async () => {
    if (!desktop?.envCheck || envBusy) return;
    setEnvBusy(true);
    setEnvError('');
    try {
      const report = await desktop.envCheck({});
      setEnvReport(report);
    } catch (err) {
      setEnvError(err instanceof Error ? err.message : String(err));
    } finally {
      setEnvBusy(false);
    }
  };

  /* 草稿检查(桌面壳 draftInspect,只读扫描草稿根):不传 root = 主进程自动探测剪映默认草稿根;
     结果只留在本页,零假数据——列表为空就如实显示「未发现草稿」 */
  const [draftReport, setDraftReport] = useState<DesktopDraftInspectReport | null>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState('');
  /** 多时间线草稿的子时间线展开态(按草稿路径记,点行切换) */
  const [mtExpanded, setMtExpanded] = useState<Record<string, boolean>>({});

  const runDraftInspect = async () => {
    if (!desktop?.draftInspect || draftBusy) return;
    setDraftBusy(true);
    setDraftError('');
    try {
      const report = await desktop.draftInspect();
      setDraftReport(report);
      setMtExpanded({});
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : String(err));
    } finally {
      setDraftBusy(false);
    }
  };

  const toggleMtExpanded = (draftPath: string) => {
    setMtExpanded((prev) => ({ ...prev, [draftPath]: !prev[draftPath] }));
  };

  /* Python 解释器（T22）：展示 config.pipeline.pythonPath（手动指定）或 venv 默认。
     pickFile(exe) → desktop.setConfig({ pipeline: { pythonPath } }) 保存；
     主进程只在启动时解析一次解释器路径，改后需重启应用生效。 */
  const [pythonPath, setPythonPath] = useState<string>(
    desktop?.initialConfig?.pipeline?.pythonPath || '',
  );
  const [pythonBusy, setPythonBusy] = useState(false);

  const choosePythonInterpreter = async () => {
    if (!desktop?.pickFile || !desktop?.setConfig || pythonBusy) return;
    setPythonBusy(true);
    try {
      const picked = await desktop.pickFile({
        title: '选择 Python 解释器',
        filters:
          desktop.platform === 'win32'
            ? [{ name: 'python.exe', extensions: ['exe'] }]
            : [{ name: '可执行文件', extensions: ['*'] }],
      });
      if (picked.canceled || !picked.path) return;
      await desktop.setConfig({ pipeline: { pythonPath: picked.path } });
      setPythonPath(picked.path);
    } finally {
      setPythonBusy(false);
    }
  };

  const resetPythonInterpreter = async () => {
    if (!desktop?.setConfig || pythonBusy) return;
    setPythonBusy(true);
    try {
      await desktop.setConfig({ pipeline: { pythonPath: '' } });
      setPythonPath('');
    } finally {
      setPythonBusy(false);
    }
  };

  /* 减弱动效偏好（滑动指示条 / 动画类据此关闭） */
  const prefersReduced = usePrefersReducedMotion();

  /* 进入设置页时让主进程探测一次 ffmpeg（不写死路径，PATH + 手动指定） */
  useEffect(() => {
    void refreshFfmpeg();
  }, [refreshFfmpeg]);

  /* 页签滑动指示条：收集三个 tab 按钮，section 变化时读取其 offsetLeft/offsetWidth */
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [tabIndicator, setTabIndicator] = useState<{ x: number; w: number }>({
    x: 0,
    w: 0,
  });

  useEffect(() => {
    const index = rulesActive
      ? 3
      : section === 'base'
        ? 0
        : section === 'models'
          ? 1
          : 2;
    const el = tabRefs.current[index];
    if (el) {
      setTabIndicator({ x: el.offsetLeft, w: el.offsetWidth });
    }
  }, [section, rulesActive]);

  const editingModel = models.find((m) => m.id === editingModelId) ?? null;
  const boundModelId = (role: Exclude<ModelPurpose, 'none'>) =>
    models.find((m) => m.purpose === role)?.id ?? 'none';
  const filteredEndpointModels = endpointModels.filter((m) =>
    m.toLowerCase().includes(modelQuery.trim().toLowerCase()),
  );

  const backToStart = () => {
    navigateTo('start');
  };

  /* 一个模型只能绑一个用途：写入目标用途同时清掉占用同用途的旧模型 */
  const bindPurpose = (value: string, target: Exclude<ModelPurpose, 'none'>) => {
    models.forEach((m) => {
      if (value === 'none') {
        if (m.purpose === target) updateModel(m.id, { purpose: 'none' });
        return;
      }
      if (m.id === value) {
        updateModel(m.id, { purpose: target });
      } else if (m.purpose === target) {
        updateModel(m.id, { purpose: 'none' });
      }
    });
    const name = models.find((m) => m.id === value)?.name;
    useSettingsStore.setState({
      notice:
        value === 'none'
          ? `「${ROLES.find((r) => r.key === target)?.label}」已改为不启用（使用本地规则）`
          : `「${ROLES.find((r) => r.key === target)?.label}」已绑定到「${name}」，同用途旧模型已自动解绑`,
    });
  };

  type SectionTabKey = 'base' | 'models' | 'roles' | 'rules';
  const tabs: { key: SectionTabKey; label: string; icon: typeof Wrench }[] = [
    { key: 'base', label: '基础', icon: Wrench },
    { key: 'models', label: 'AI 模型', icon: Cpu },
    { key: 'roles', label: '角色绑定', icon: Sliders },
    { key: 'rules', label: '工程规则', icon: Settings2 },
  ];

  const noticeBar = notice ? (
    <div className="bg-status-success/10 text-status-success border border-status-success/20 px-snug py-tight rounded-md flex items-center gap-tight text-caption">
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
      <span className="font-mono leading-relaxed break-all flex-1">{notice}</span>
      <button
        type="button"
        onClick={clearNotice}
        className="w-4 h-4 rounded-sm flex items-center justify-center text-status-success/70 hover:text-status-success transition-colors shrink-0"
        title="关闭提示"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null;

  return (
    <div className="min-h-screen w-full bg-surface-base text-text-primary flex flex-col font-sans antialiased select-none ">
      <AppTopbar
        title="设置"
        subtitle="模型、输出与分配偏好"
        onBack={backToStart}
        right={<span className="text-caption text-text-muted font-mono">配置仅保存在本机</span>}
      />

      <main className="layout-safe flex-1 flex flex-col p-base gap-base">
        <div className="layout-content flex flex-col gap-base">
          {/* 分区切换 */}
          <div className="relative flex items-center gap-base bg-surface-raised border border-border-subtle rounded-md px-base py-micro shadow-sm">
            {tabs.map((tab, i) => {
              const Icon = tab.icon;
              const isActive =
                tab.key === 'rules'
                  ? rulesActive
                  : !rulesActive && section === tab.key;
              return (
                <button
                  key={tab.key}
                  ref={(el) => {
                    tabRefs.current[i] = el;
                  }}
                  type="button"
                  onClick={() => {
                    if (tab.key === 'rules') {
                      setRulesActive(true);
                    } else {
                      setRulesActive(false);
                      setSection(tab.key);
                    }
                  }}
                  className={`py-snug text-caption font-medium border-b-2 transition-colors flex items-center gap-micro focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${
                    isActive
                      ? 'border-transparent text-brand-primary font-semibold'
                      : 'border-transparent text-text-muted hover:text-text-secondary'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
            {/* 滑动下划线指示条：绝对定位，随 section 平滑滑动 */}
            <div
              aria-hidden
              className="absolute bottom-0 h-[2px] bg-brand-primary"
              style={{
                left: tabIndicator.x,
                width: tabIndicator.w,
                transition: prefersReduced
                  ? 'none'
                  : 'left 180ms var(--ease-standard), width 180ms var(--ease-standard)',
              }}
            />
          </div>

          {/* ───────────────── 基础(三块卡片:基础路径 / 运行环境 / 环境检测,统一 rounded-md + 面板色) ───────────────── */}
          {!rulesActive && section === 'base' && (
            <section className="u-page-in bg-surface-raised border border-border-subtle rounded-md p-comfortable flex flex-col gap-base shadow-sm">
              {/* 卡片一:基础路径 */}
              <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-snug">
                <span className="text-caption font-semibold text-text-primary">基础路径</span>
                <div className="flex flex-col gap-micro">
                  <label className={LABEL_CLASS}>素材根目录</label>
                <div className="flex gap-tight">
                  <input
                    type="text"
                    readOnly
                    value={materialPath}
                    className={`${INPUT_CLASS} font-mono flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() => browsePath('素材根目录', materialPath)}
                    className={SECONDARY_BTN}
                  >
                    浏览
                  </button>
                  <button
                    type="button"
                    onClick={() => void probeMaterial()}
                    disabled={episodeProbe.state === 'listing' || episodeProbe.state === 'probing'}
                    className={SECONDARY_BTN}
                  >
                    探测分集
                  </button>
                </div>
                <div className="flex items-center gap-tight text-caption">
                  {episodeProbe.state === 'listing' && (
                    <span className="text-text-muted flex items-center gap-micro">
                      <RefreshCw className="w-3 h-3 animate-spin [animation-iteration-count:1]" />
                      正在列出分集文件…
                    </span>
                  )}
                  {(episodeProbe.state === 'probing' || episodeProbe.state === 'done') && (
                    <span className="text-text-muted flex items-center gap-micro font-mono">
                      {episodeProbe.state === 'probing'
                        ? `${episodeProbe.message} · ${episodeProbe.percent}%`
                        : `已列出 ${episodes.length} 个分集${episodeProbe.total ? ` · ${episodeProbe.total} 个已探测` : ''}`}
                    </span>
                  )}
                  {episodeProbe.state === 'error' && (
                    <span className="text-status-error flex items-center gap-micro">
                      <AlertCircle className="w-3 h-3" />
                      {episodeProbe.message}
                    </span>
                  )}
                  {episodeProbe.state === 'idle' && (
                    <span className="text-text-muted">选择目录后点「探测分集」，由主进程读取本地文件</span>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-micro">
                <label className={LABEL_CLASS}>输出草稿目录</label>
                <div className="flex gap-tight">
                  <input
                    type="text"
                    value={outputDir}
                    onChange={(e) => setOutputDir(e.target.value)}
                    className={`${INPUT_CLASS} font-mono flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() => browsePath('输出草稿目录', outputDir)}
                    className={SECONDARY_BTN}
                  >
                    浏览
                  </button>
                  <button
                    type="button"
                    onClick={verifyOutputDir}
                    className={SECONDARY_BTN}
                  >
                    校验可写
                  </button>
                </div>
                <div className="flex items-center gap-tight text-caption">
                  {writeCheck === 'checking' && (
                    <span className="text-text-muted flex items-center gap-micro">
                      <RefreshCw className="w-3 h-3 animate-spin [animation-iteration-count:1]" />
                      正在校验目录…
                    </span>
                  )}
                  {writeCheck === 'ok' && (
                    <span className="text-status-success flex items-center gap-micro">
                      <CheckCircle2 className="w-3 h-3" />
                      目录可写
                    </span>
                  )}
                  {writeCheck === 'error' && (
                    <span className="text-status-error flex items-center gap-micro">
                      <AlertCircle className="w-3 h-3" />
                      该目录不可写（E-7001）。请选择本地磁盘上的已有文件夹，或检查写权限。
                    </span>
                  )}
                  {writeCheck === 'idle' && (
                    <span className="text-text-muted">保存前请校验目录是否存在且可写</span>
                  )}
                </div>
              </div>
              </div>

              {/* 卡片二:运行环境(ffmpeg / Python) */}
              <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-snug">
                <span className="text-caption font-semibold text-text-primary">运行环境</span>
                <div className="flex flex-col gap-micro">
                  <div className="flex items-center justify-between gap-base">
                    <label className={LABEL_CLASS}>ffmpeg / ffprobe</label>
                    <div className="flex items-center gap-tight">
                      <button
                        type="button"
                        onClick={() => void clearFfmpegPath()}
                        disabled={ffmpegBusy || !desktop?.setFfmpegPath || ffmpeg?.source !== 'manual'}
                        className={SECONDARY_BTN}
                      >
                        清除手动路径
                      </button>
                      <button
                        type="button"
                        onClick={() => void chooseFfmpegPath()}
                        disabled={ffmpegBusy}
                        className={SECONDARY_BTN}
                      >
                        手动指定 ffmpeg 路径
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col gap-micro text-caption">
                    {ffmpeg === null && (
                      <span className="text-text-muted">
                        未探测（浏览器预览不支持主进程探测，请用桌面版）
                      </span>
                    )}
                    {ffmpeg !== null && ffmpeg.ready && (
                      <>
                        <span className="text-status-success flex items-center gap-micro">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          已就绪 · {ffmpeg.source === 'manual' ? '手动指定路径' : 'PATH 自动探测'}
                          {ffmpeg.ffmpeg.version ? (
                            <span className="text-text-muted font-mono">· {ffmpeg.ffmpeg.version}</span>
                          ) : null}
                        </span>
                        <PathText path={ffmpeg.ffmpeg.path} maxChars={96} />
                        <PathText path={ffmpeg.ffprobe.path} maxChars={96} />
                      </>
                    )}
                    {ffmpeg !== null && !ffmpeg.ready && (
                      <>
                        <span className="text-status-error flex items-center gap-micro">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          缺少依赖：未在 PATH 上找到 {ffmpeg.ffmpeg.found ? 'ffprobe' : 'ffmpeg'}
                        </span>
                        <span className="text-text-muted leading-relaxed">
                          请先安装 ffmpeg 并把它加入 PATH，或用上面的「手动指定 ffmpeg 路径」选中 ffmpeg.exe（同目录下的 ffprobe.exe 会自动带上）。探测分集与媒体信息都依赖它。
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Python 解释器（T22）：手动指定产线解释器；未指定时用产线 venv 默认，
                    实际解析结果见「环境检测 → Python 解释器」项 */}
                <div className="border-t border-border-subtle pt-snug flex flex-col gap-micro">
                  <div className="flex items-center justify-between gap-base">
                    <label className={LABEL_CLASS}>Python 解释器</label>
                    <div className="flex items-center gap-tight">
                      <button
                        type="button"
                        onClick={() => void resetPythonInterpreter()}
                        disabled={pythonBusy || !desktop?.setConfig || !pythonPath}
                        className={SECONDARY_BTN}
                      >
                        恢复默认（venv）
                      </button>
                      <button
                        type="button"
                        onClick={() => void choosePythonInterpreter()}
                        disabled={pythonBusy || !desktop?.pickFile || !desktop?.setConfig}
                        className={SECONDARY_BTN}
                      >
                        选择…
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col gap-micro text-caption">
                    {!desktop?.setConfig && (
                      <span className="text-text-muted">
                        浏览器预览不提供文件选择与配置写入，请在桌面应用内操作
                      </span>
                    )}
                    {desktop?.setConfig && (
                      <>
                        {pythonPath ? (
                          <PathText path={pythonPath} maxChars={96} />
                        ) : (
                          <span className="text-text-muted">未手动指定 · 使用产线 venv 内置解释器</span>
                        )}
                        <span className="text-text-muted leading-relaxed">
                          当前来源：{pythonPath ? '手动指定' : 'venv 默认'}。修改后需重启应用生效（主进程启动时解析一次解释器路径）。
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* 卡片三:环境检测——一次性体检剪映 / ffmpeg / Python / 目录 / 磁盘,红黄绿汇总(桌面壳 envCheck) */}
              <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-snug">
                <div className="flex items-center justify-between gap-base">
                  <span className="text-caption font-semibold text-text-primary">环境检测</span>
                  <button
                    type="button"
                    onClick={() => void runEnvCheck()}
                    disabled={envBusy || !desktop?.envCheck}
                    className={SECONDARY_BTN}
                  >
                    运行检测
                  </button>
                </div>
                <div className="flex flex-col gap-micro text-caption">
                  {!desktop?.envCheck && (
                    <span className="text-text-muted">
                      环境检测需在桌面应用内运行
                    </span>
                  )}
                  {desktop?.envCheck && envBusy && (
                    <span className="text-text-muted flex items-center gap-micro">
                      <RefreshCw className="w-3 h-3 animate-spin" />
                      正在检测环境…（同步探测剪映 / ffmpeg / Python / 目录 / 磁盘，约 1-2 秒）
                    </span>
                  )}
                  {desktop?.envCheck && !envBusy && !envReport && !envError && (
                    <span className="text-text-muted">
                      点「运行检测」体检本机环境；结果只读，不会写配置
                    </span>
                  )}
                  {envError && (
                    <span className="text-status-error flex items-center gap-micro">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      检测失败：{envError}
                    </span>
                  )}
                  {envReport && !envBusy && (
                    <>
                      {/* 顶部汇总徽标：按 worst 给一句结论（pass=就绪 / warn=警告 / fail=失败），语义色对齐 */}
                      <span
                        className={`inline-flex w-fit items-center gap-micro rounded-sm border px-tight py-micro text-micro font-semibold ${
                          envReport.summary.worst === 'pass'
                            ? 'border-status-success/30 bg-status-success/10 text-status-success'
                            : envReport.summary.worst === 'warn'
                              ? 'border-status-warning/30 bg-status-warning/10 text-status-warning'
                              : 'border-status-error/30 bg-status-error/10 text-status-error'
                        }`}
                      >
                        {envReport.summary.worst === 'pass' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {envReport.summary.worst === 'pass'
                          ? '环境就绪'
                          : envReport.summary.worst === 'warn'
                            ? `有警告 ${envReport.summary.warn} 项`
                            : `有失败 ${envReport.summary.fail} 项`}
                      </span>
                      {/* 逐项红黄绿：StatusDot 状态点 + 中文标签 + detail 小字 */}
                      <div className="flex flex-col divide-y divide-border-subtle">
                        {envReport.checks.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-start gap-snug py-micro first:pt-0 last:pb-0"
                          >
                            <span className="mt-micro shrink-0">
                              <StatusDot status={item.status} />
                            </span>
                            <span
                              className={`w-[110px] shrink-0 font-medium ${ENV_STATUS_TEXT[item.status]}`}
                            >
                              {ENV_CHECK_LABEL[item.id] ?? item.label ?? item.id}
                            </span>
                            <span className="text-micro text-text-muted leading-relaxed break-all min-w-0 flex-1">
                              {item.detail}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* 卡片四:剪映草稿检查——只读巡检草稿根(明文/密文/结构),零假数据,不写任何文件 */}
              <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-snug">
                <div className="flex items-center justify-between gap-base">
                  <span className="text-caption font-semibold text-text-primary">剪映草稿检查</span>
                  <button
                    type="button"
                    onClick={() => void runDraftInspect()}
                    disabled={draftBusy || !desktop?.draftInspect}
                    className={SECONDARY_BTN}
                  >
                    检查草稿
                  </button>
                </div>
                <div className="flex flex-col gap-micro text-caption">
                  {!desktop?.draftInspect && (
                    <span className="text-text-muted">草稿检查需在桌面应用内运行</span>
                  )}
                  {desktop?.draftInspect && draftBusy && (
                    <span className="text-text-muted flex items-center gap-micro">
                      <RefreshCw className="w-3 h-3 animate-spin" />
                      正在检查草稿…(只读扫描草稿根,不写任何文件)
                    </span>
                  )}
                  {desktop?.draftInspect && !draftBusy && !draftReport && !draftError && (
                    <span className="text-text-muted">
                      点「检查草稿」自动探测剪映草稿根,逐个查看草稿的明文/密文/结构状态
                    </span>
                  )}
                  {draftError && (
                    <span className="text-status-error flex items-center gap-micro">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      检查失败:{draftError}
                    </span>
                  )}
                  {draftReport && !draftBusy && (
                    <>
                      {/* 草稿根:显示本次实际使用的 root(不传 root 时即主进程自动探测结果) */}
                      <div className="flex flex-col gap-micro">
                        <span className="text-text-muted">草稿根目录</span>
                        <PathText path={draftReport.root} maxChars={96} />
                      </div>
                      {!draftReport.ok && (
                        <span className="text-status-error flex items-center gap-micro">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          {draftReport.error || '草稿根不可用'}
                        </span>
                      )}
                      {draftReport.ok && (
                        <>
                          {/* 顶部汇总:empty 状态没有独立桶,与 broken 一并计入「异常」 */}
                          <span className="text-text-secondary">
                            {draftReport.summary.total} 个草稿:明文 {draftReport.summary.plaintext} / 密文{' '}
                            {draftReport.summary.encrypted} / 多时间线 {draftReport.summary.multitimeline} / 异常{' '}
                            {draftReport.summary.broken +
                              draftReport.drafts.filter((d) => d.status === 'empty').length}
                          </span>
                          {draftReport.drafts.length === 0 && (
                            <span className="text-text-muted">未发现草稿</span>
                          )}
                          {draftReport.warnings.length > 0 && (
                            <span className="text-status-warning leading-relaxed break-all">
                              {draftReport.warnings.join('; ')}
                            </span>
                          )}
                          {/* 逐草稿红黄绿:StatusDot + 状态词 + 草稿名 + 明细;多时间线可展开子时间线状态 */}
                          <div className="flex flex-col divide-y divide-border-subtle">
                            {draftReport.drafts.map((draft) => {
                              const summary = draft.summary;
                              const undecidableCount =
                                draft.status === 'multitimeline' && draft.timelines
                                  ? draft.timelines.count -
                                    draft.timelines.plaintext -
                                    draft.timelines.encrypted
                                  : 0;
                              return (
                                <div
                                  key={draft.path}
                                  className="flex items-start gap-snug py-micro first:pt-0 last:pb-0"
                                >
                                  <span className="mt-micro shrink-0">
                                    <StatusDot status={DRAFT_STATUS_DOT[draft.status]} />
                                  </span>
                                  <span
                                    className={`w-[82px] shrink-0 font-medium ${
                                      ENV_STATUS_TEXT[DRAFT_STATUS_DOT[draft.status]]
                                    }`}
                                  >
                                    {DRAFT_STATUS_LABEL[draft.status]}
                                  </span>
                                  <div className="flex-1 min-w-0 flex flex-col gap-micro">
                                    <span className="text-caption text-text-primary font-medium break-all">
                                      {draft.name}
                                    </span>
                                    {draft.status === 'encrypted' && (
                                      <span className="text-micro text-text-muted leading-relaxed break-all">
                                        剪映已加密,可由产线重建
                                      </span>
                                    )}
                                    {draft.status === 'broken' && (
                                      <span className="text-micro text-text-muted leading-relaxed break-all">
                                        缺 draft_content.json 或 JSON 解析失败
                                      </span>
                                    )}
                                    {draft.status === 'empty' && (
                                      <span className="text-micro text-text-muted leading-relaxed break-all">
                                        draft_content.json 为空文件
                                      </span>
                                    )}
                                    {summary && (
                                      <span className="text-micro text-text-muted leading-relaxed break-all flex flex-wrap items-center gap-x-tight gap-y-micro">
                                        {summary.durationMs !== null && (
                                          <span>时长 {formatDraftSeconds(summary.durationMs)}</span>
                                        )}
                                        <span>视频轨 {summary.videoTracks}</span>
                                        {summary.overlayTracks > 0 && (
                                          <span>画中画轨 {summary.overlayTracks}</span>
                                        )}
                                        <span>音频轨 {summary.audioTracks}</span>
                                        <span>文本轨 {summary.textTracks}</span>
                                        <span>片段 {summary.segments}</span>
                                        {summary.canvas && (
                                          <span className="font-mono">
                                            画布 {summary.canvas.width}×{summary.canvas.height}
                                          </span>
                                        )}
                                        <span
                                          className={
                                            summary.scaleViolations > 0 ? 'text-status-warning' : undefined
                                          }
                                        >
                                          scale 违规 {summary.scaleViolations}
                                        </span>
                                        {draft.status === 'multitimeline' && draft.timelines && (
                                          <button
                                            type="button"
                                            onClick={() => toggleMtExpanded(draft.path)}
                                            className="inline-flex items-center gap-micro text-text-secondary hover:text-brand-primary transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                                            title="展开子时间线状态"
                                          >
                                            {mtExpanded[draft.path] ? (
                                              <ChevronDown className="w-3 h-3" />
                                            ) : (
                                              <ChevronRight className="w-3 h-3" />
                                            )}
                                            子时间线 {draft.timelines.count} 条
                                          </button>
                                        )}
                                      </span>
                                    )}
                                    {draft.status === 'multitimeline' &&
                                      draft.timelines &&
                                      mtExpanded[draft.path] && (
                                        <span className="text-micro text-text-muted leading-relaxed break-all">
                                          子时间线状态:明文 {draft.timelines.plaintext} / 密文{' '}
                                          {draft.timelines.encrypted}
                                          {undecidableCount > 0 ? ` / 不可判 ${undecidableCount}` : ''}
                                        </span>
                                      )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-base">
                <div className="flex flex-col gap-micro">
                  <label className={LABEL_CLASS}>剪映版本</label>
                  <select
                    value={jianyingVersion}
                    onChange={(e) => setJianyingVersion(e.target.value as 'pro' | 'capcut')}
                    className={INPUT_CLASS}
                  >
                    <option value="pro">专业版</option>
                    <option value="capcut">CapCut 国际版</option>
                  </select>
                </div>
                <div className="flex flex-col gap-micro">
                  <label className={LABEL_CLASS}>日志保留天数</label>
                  <input
                    type="number"
                    min={1}
                    value={logRetentionDays}
                    onChange={(e) => setLogRetentionDays(Number(e.target.value) || 0)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-micro">
                <label className={LABEL_CLASS}>草稿命名规则</label>
                <input
                  type="text"
                  value={draftNamePattern}
                  onChange={(e) => setDraftNamePattern(e.target.value)}
                  className={`${INPUT_CLASS} font-mono`}
                />
                <p className="text-caption text-text-muted">可用变量：{'{date}'} {'{drama}'} {'{n}'}</p>
              </div>

              <div className="flex flex-col gap-tight">
                <label className={LABEL_CLASS}>片尾默认分配方式</label>
                <div className="ui-segment">
                  <button
                    type="button"
                    onClick={() => setEndingAllocation('auto')}
                    aria-pressed={endingAllocation === 'auto'}
                  >
                    自动均分
                  </button>
                  <button
                    type="button"
                    onClick={() => setEndingAllocation('manual')}
                    aria-pressed={endingAllocation === 'manual'}
                  >
                    手动指定
                  </button>
                </div>
                <p className="text-caption text-text-muted leading-relaxed">
                  {endingAllocation === 'auto'
                    ? '按片尾段数自动均分，除不尽余数从第 1 条起依次多分一条，同片尾不相邻'
                    : '默认不自动分配，需在剪辑屏逐条指定'}
                </p>
              </div>

              {noticeBar}
            </section>
          )}

          {/* ───────────────── AI 模型 ───────────────── */}
          {!rulesActive && section === 'models' && (
            <section className="u-page-in bg-surface-raised border border-border-subtle rounded-md p-comfortable flex flex-col gap-snug shadow-sm">
              {models.length === 0 && (
                <EmptyState
                  icon={<Cpu className="w-5 h-5 text-status-warning" />}
                  title="暂无模型配置"
                  description="还没有模型配置。点下方「新增模型」填入接口地址、模型名与用途绑定，即可用于 AI 高光识别。"
                />
              )}

              {models.map((model) => (
                <div
                  key={model.id}
                  className={`p-snug bg-surface-base border rounded-md flex items-center justify-between gap-base transition-colors ${
                    editingModelId === model.id
                      ? 'border-brand-primary bg-surface-elevated'
                      : 'border-border-subtle'
                  }`}
                >
                  <div className="flex flex-col gap-micro min-w-0">
                    <div className="flex items-center gap-tight flex-wrap">
                      <span className="font-semibold text-caption text-text-primary">
                        {model.name}
                      </span>
                      <span className="text-caption px-micro py-micro bg-surface-elevated rounded-sm text-text-secondary font-mono border border-border-subtle">
                        {PROTOCOL_LABEL[model.protocol]}
                      </span>
                      {model.purpose !== 'none' && (
                        <span className="text-caption px-micro py-micro bg-surface-elevated text-text-secondary rounded-sm border border-border-subtle">
                          {PURPOSE_LABEL[model.purpose]}
                        </span>
                      )}
                    </div>
                    <div className="text-caption text-text-muted flex items-center gap-tight">
                      <span className={`w-2 h-2 rounded-full inline-block ${STATUS_DOT[model.status]}`} />
                      <span>{STATUS_LABEL[model.status]}</span>
                      <span className="text-border-strong">·</span>
                      <span className="font-mono truncate">{model.modelId || '未填写模型名'}</span>
                      <span className="text-border-strong">·</span>
                      {/* 只渲染掩码（前 4 后 4），DOM 中不存在完整 Key */}
                      <span className="font-mono truncate">Key {model.apiKeyMasked || '未填写'}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-tight shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        startEditModel(editingModelId === model.id ? null : model.id)
                      }
                      className="text-caption px-micro py-micro rounded-sm text-text-secondary hover:text-brand-primary hover:bg-surface-elevated transition-colors"
                    >
                      {editingModelId === model.id ? '收起' : '编辑'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeModel(model.id)}
                      className="text-caption px-micro py-micro rounded-sm text-status-error/80 hover:text-status-error hover:bg-status-error/10 transition-colors"
                    >
                      删除
                    </button>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={addModel}
                className="py-tight border border-dashed border-border-strong rounded-md text-caption text-text-secondary hover:text-brand-primary hover:border-brand-primary flex items-center justify-center gap-micro transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <Plus className="w-3.5 h-3.5" />
                新增模型
              </button>

              {/* 编辑面板 */}
              {editingModel && (
                <div className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-snug">
                  <div className="flex items-center justify-between">
                    <span className="text-caption font-semibold text-text-primary">
                      编辑模型 · {editingModel.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEditModel(null)}
                      className="w-5 h-5 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
                      title="关闭编辑面板"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-col gap-micro">
                    <label className={LABEL_CLASS}>协议</label>
                    <select
                      value={editingModel.protocol}
                      onChange={(e) =>
                        updateModel(editingModel.id, {
                          protocol: e.target.value as AiProtocol,
                        })
                      }
                      className={INPUT_CLASS}
                    >
                      <option value="openai">OpenAI 兼容</option>
                      <option value="anthropic">Anthropic</option>
                      <option value="gemini">Gemini</option>
                      <option value="azure">Azure OpenAI</option>
                      <option value="ollama">Ollama</option>
                      <option value="lmstudio">LM Studio</option>
                      <option value="custom">自定义</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-micro">
                    <label className={LABEL_CLASS}>接口地址</label>
                    <input
                      key={`url-${editingModel.protocol}`}
                      type="text"
                      value={editingModel.baseUrl}
                      onChange={(e) => updateModel(editingModel.id, { baseUrl: e.target.value })}
                      placeholder={BASE_URL_PLACEHOLDER[editingModel.protocol]}
                      className={`${INPUT_CLASS} u-fade-in font-mono`}
                    />
                  </div>

                  <div className="flex flex-col gap-micro">
                    <label className={LABEL_CLASS}>API Key</label>
                    <input
                      key={`key-${editingModel.protocol}`}
                      type="password"
                      autoComplete="off"
                      value={keyDraft}
                      onChange={(e) => setKeyDraft(e.target.value)}
                      onFocus={() => setKeyFocused(true)}
                      onBlur={() => setKeyFocused(false)}
                      placeholder="仅填入新 Key（留空则不修改）"
                      className={`${INPUT_CLASS} u-fade-in font-mono focus:border-brand-primary focus:ring-1 focus:ring-brand-primary transition-colors`}
                    />
                    <div className="flex items-center gap-tight text-caption text-text-muted font-mono">
                      <span>当前：{editingModel.apiKeyMasked || '未填写'}</span>
                      {keyDraft.length > 0 && (
                        <span className="text-text-secondary">
                          · 已输入 {keyDraft.length} 位（未保存，保存后仅显示掩码）
                        </span>
                      )}
                      {keyFocused && (
                        <span className="text-text-secondary">
                          · 已保存的 Key 不会明文显示
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-micro">
                    <label className={LABEL_CLASS}>模型名</label>
                    <input
                      type="text"
                      value={editingModel.modelId}
                      onChange={(e) => updateModel(editingModel.id, { modelId: e.target.value })}
                      placeholder="如 gpt-4o-2024-08-06"
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>

                  <div className="flex flex-col gap-micro">
                    <label className={LABEL_CLASS}>获取模型列表</label>
                    <div className="flex items-center gap-tight flex-wrap">
                      <button
                        type="button"
                        onClick={fetchModelList}
                        className={`${SECONDARY_BTN} flex items-center gap-micro`}
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            modelListOpen || testOutcome === 'testing'
                              ? 'animate-spin [animation-iteration-count:1]'
                              : ''
                          }`}
                        />
                        获取模型列表
                      </button>
                      <span className="text-caption text-text-muted">
                        失败可手填模型名继续
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-micro">
                    <label className={LABEL_CLASS}>测试连接</label>
                    <div className="flex items-center gap-tight flex-wrap">
                      <button
                        type="button"
                        onClick={() => testConnection()}
                        className="ui-btn ui-btn--primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base"
                      >
                        测试连接
                      </button>
                      <span className="text-caption text-text-muted">
                        {testMessage || '点击「测试连接」验证端点、Key 与模型名是否可用。'}
                      </span>
                    </div>
                  </div>

                  {modelListOpen && (
                    <div className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-tight">
                      <div className="flex items-center gap-micro bg-surface-elevated border border-border-subtle rounded-sm px-snug py-micro">
                        <Search className="w-3.5 h-3.5 text-text-muted shrink-0" />
                        <input
                          type="text"
                          value={modelQuery}
                          onChange={(e) => setModelQuery(e.target.value)}
                          placeholder="搜索可用模型"
                          className="flex-1 bg-transparent text-caption text-text-primary placeholder:text-text-muted focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-col">
                        {filteredEndpointModels.length === 0 && (
                          <span className="text-caption text-text-muted px-snug py-micro">
                            无匹配模型
                          </span>
                        )}
                        {filteredEndpointModels.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => updateModel(editingModel.id, { modelId: m })}
                            className="text-left text-caption font-mono text-text-secondary hover:text-brand-primary hover:bg-surface-elevated rounded-sm px-snug py-micro transition-colors"
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {testOutcome !== 'idle' && (
                    <div
                      className={`u-rise-in p-snug rounded-md border text-caption ${
                        testOutcome === 'testing'
                          ? 'bg-surface-elevated border-border-subtle text-text-secondary'
                          : 'u-slide-in-left bg-status-error/10 border-status-error/20 text-status-error'
                      }`}
                    >
                      <div className="flex items-center gap-micro font-medium">
                        {testOutcome === 'testing' && (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        )}
                        {testOutcome === 'fail' && <AlertCircle className="w-3.5 h-3.5" />}
                        <span>
                          {testOutcome === 'testing'
                            ? '正在握手…'
                            : TEST_OUTCOME_TITLE[testOutcome]}
                        </span>
                      </div>
                      {testMessage && (
                        <div className="mt-micro font-mono leading-relaxed break-all">
                          {testMessage}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {noticeBar}
            </section>
          )}

          {/* ───────────────── 角色绑定 ───────────────── */}
          {!rulesActive && section === 'roles' && (
            <section className="u-page-in bg-surface-raised border border-border-subtle rounded-md p-comfortable flex flex-col gap-comfortable shadow-sm">
              <div className="flex flex-col gap-snug">
                <div className="flex flex-col gap-micro">
                  <h3 className="text-body font-semibold text-text-primary">模型用途绑定</h3>
                  <p className="text-caption text-text-muted">
                    一个模型只承担一种用途，选了新的同用途自动解绑。
                  </p>
                </div>

                {ROLES.map((role) => (
                  <div
                    key={role.key}
                    className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-micro"
                  >
                    <label className={LABEL_CLASS}>{role.label}</label>
                    <select
                      value={boundModelId(role.key)}
                      onChange={(e) => bindPurpose(e.target.value, role.key)}
                      className={INPUT_CLASS}
                    >
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}（{PROTOCOL_LABEL[m.protocol]}）
                        </option>
                      ))}
                      <option value="none">不启用（使用本地规则）</option>
                    </select>
                    <p className="text-caption text-text-muted">{role.desc}</p>
                  </div>
                ))}
              </div>

              {noticeBar}
            </section>
          )}

          {/* ───────────────── 工程规则 ───────────────── */}
          {rulesActive && <ProjectRulesPanel noticeBar={noticeBar} />}
        </div>
      </main>
    </div>
  );
}

/* ───────────────────────── 工程规则页签 ───────────────────────── */

interface ProjectRulesPanelProps {
  /** 复用设置页现有的 notice 提示条（由父组件订阅 store.notice 生成） */
  noticeBar: ReactNode;
}

/**
 * 工程规则页签：按 getProjectConfig() 返回的 schema 自动渲染全部参数，
 * 改动即时 setProjectConfig 并联动 comboEstimate；含预设 / 导入导出 / 恢复默认 /
 * API Key（掩码回显、setLlmKey 保存）。浏览器无桌面桥时显示「浏览器预览：配置不可保存」。
 */
function ProjectRulesPanel({ noticeBar }: ProjectRulesPanelProps) {
  const [data, setData] = useState<ProjectConfigResponse | null>(null);
  const [estimate, setEstimate] = useState<ComboEstimate | null>(null);
  const [keyMasked, setKeyMasked] = useState('');
  const [keyDraft, setKeyDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [status, setStatus] = useState<{ kind: 'idle' | 'ok' | 'error'; text: string }>({
    kind: 'idle',
    text: '',
  });
  const [importInfo, setImportInfo] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const setNotice = (text: string) => useSettingsStore.setState({ notice: text });

  const refreshEstimate = async () => {
    if (!desktop?.comboEstimate) {
      setEstimate(null);
      return;
    }
    try {
      setEstimate(await desktop.comboEstimate());
    } catch (err) {
      setEstimate(null);
      setStatus({
        kind: 'error',
        text: `组合预估失败：${errMsg(err)}。请确认产线已运行，或稍后重试。`,
      });
    }
  };

  const load = async () => {
    if (!desktop?.getProjectConfig) {
      setData(null);
      setEstimate(null);
      setKeyMasked('');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const maskedPromise = desktop.getLlmKeyMasked
        ? desktop.getLlmKeyMasked()
        : Promise.resolve('');
      const [resp, masked] = await Promise.all([
        desktop.getProjectConfig(),
        maskedPromise,
      ]);
      setData(resp);
      setKeyMasked(masked || '');
    } catch (err) {
      setStatus({
        kind: 'error',
        text: `读取工程配置失败：${errMsg(err)}。请重试或重启桌面应用。`,
      });
    } finally {
      setLoading(false);
    }
    await refreshEstimate();
  };

  useEffect(() => {
    void load();
    // 仅首次挂载读取一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 单个/整组参数写入：setProjectConfig → 回填 config → 重新 comboEstimate */
  const commit = async (patch: Record<string, unknown>, label: string) => {
    if (!desktop?.setProjectConfig) {
      setStatus({ kind: 'error', text: '浏览器预览：配置不可保存，请在桌面应用内操作' });
      return;
    }
    if (busy) return;
    setBusy(true);
    setStatus({ kind: 'idle', text: `正在保存「${label}」…` });
    try {
      const resp = await desktop.setProjectConfig(patch);
      setData(resp);
      setStatus({ kind: 'ok', text: `「${label}」已保存` });
      setNotice(`工程规则已更新：${label}`);
      await refreshEstimate();
    } catch (err) {
      setStatus({
        kind: 'error',
        text: `保存「${label}」失败：${errMsg(err)}。请重试或检查桌面应用是否在运行。`,
      });
      setNotice(`保存失败：${label}，请重试`);
    } finally {
      setBusy(false);
    }
  };

  const usePreset = async (name: string, label: string) => {
    if (!desktop?.applyPreset) {
      setStatus({ kind: 'error', text: '浏览器预览：预设不可套用，请在桌面应用内操作' });
      return;
    }
    if (busy) return;
    setBusy(true);
    setStatus({ kind: 'idle', text: `正在套用「${label}」预设…` });
    try {
      setData(await desktop.applyPreset(name));
      setStatus({ kind: 'ok', text: `已套用「${label}」预设` });
      setNotice(`已套用「${label}」预设`);
      await refreshEstimate();
    } catch (err) {
      setStatus({ kind: 'error', text: `套用「${label}」预设失败：${errMsg(err)}。请重试。` });
    } finally {
      setBusy(false);
    }
  };

  /** 恢复默认：把每个 schema 项的 default 组成 patch 真实写回（不依赖 default 预设的空合并） */
  const resetDefaults = async () => {
    if (!data) return;
    const patch: Record<string, number | string | boolean> = {};
    data.schema.forEach((item) => {
      patch[item.key] = item.default;
    });
    await commit(patch, '恢复默认');
  };

  const exportConfig = () => {
    if (!data) return;
    try {
      const blob = new Blob([JSON.stringify(data.config, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'muxi-project-config.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatus({ kind: 'ok', text: '已导出工程配置为 JSON' });
      setNotice('已导出工程配置');
    } catch (err) {
      setStatus({ kind: 'error', text: `导出失败：${errMsg(err)}` });
    }
  };

  const importConfig = async (file: File) => {
    setImportInfo('');
    if (!data) {
      setImportInfo('浏览器预览：配置不可导入');
      return;
    }
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setImportInfo('导入失败：文件根必须是 JSON 对象');
        setStatus({ kind: 'error', text: '导入失败：文件根必须是 JSON 对象' });
        return;
      }
      const knownKeys = new Set(data.schema.map((item) => item.key));
      const clean: Record<string, unknown> = {};
      const unknownKeys: string[] = [];
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (!knownKeys.has(k)) {
          unknownKeys.push(k);
        } else if (
          typeof v === 'number' ||
          typeof v === 'string' ||
          typeof v === 'boolean'
        ) {
          clean[k] = v;
        }
      }
      if (Object.keys(clean).length === 0) {
        setImportInfo('导入失败：没有可识别的参数字段');
        setStatus({ kind: 'error', text: '导入失败：没有可识别的参数字段' });
        return;
      }
      const hint =
        unknownKeys.length > 0
          ? `已忽略未知字段：${unknownKeys.join('、')}`
          : '字段全部识别';
      setImportInfo(hint);
      setNotice(`导入配置：${hint}`);
      await commit(clean, '导入配置');
    } catch (err) {
      setImportInfo(`导入失败：${errMsg(err)}`);
      setStatus({
        kind: 'error',
        text: `导入失败：${errMsg(err)}。请确认文件是导出的 JSON 配置。`,
      });
    }
  };

  const saveKey = async () => {
    if (!desktop?.setLlmKey) {
      setStatus({ kind: 'error', text: '浏览器预览：API Key 不可保存，请在桌面应用内操作' });
      return;
    }
    if (keyBusy) return;
    setKeyBusy(true);
    try {
      const result = await desktop.setLlmKey(keyDraft.trim());
      if (result.ok) {
        setKeyMasked(result.masked || '');
        setKeyDraft('');
        setStatus({ kind: 'ok', text: 'API Key 已保存到本机主进程' });
        setNotice('API Key 已保存（仅存本机主进程）');
      } else {
        setStatus({
          kind: 'error',
          text: `保存 API Key 失败：${result.error || '未知错误'}。请重试或检查磁盘写权限。`,
        });
      }
    } catch (err) {
      setStatus({ kind: 'error', text: `保存 API Key 失败：${errMsg(err)}。请重试。` });
    } finally {
      setKeyBusy(false);
    }
  };

  const panelClass =
    'u-page-in bg-surface-raised border border-border-subtle rounded-md p-comfortable flex flex-col gap-base shadow-sm';

  if (loading) {
    return (
      <section className={panelClass}>
        <div className="flex items-center gap-tight text-caption text-text-muted">
          <Loader2 className="w-4 h-4 animate-spin" />
          正在读取工程参数…
        </div>
        {noticeBar}
      </section>
    );
  }

  if (!desktop?.getProjectConfig) {
    return (
      <section className={panelClass}>
        <EmptyState
          icon={<Settings2 className="w-5 h-5 text-status-warning" />}
          title="浏览器预览：配置不可保存"
          description="工程参数与 API Key 由桌面主进程读写。请在 Electron 桌面应用中打开本页，以查看、编辑并保存配置。"
        />
        {noticeBar}
      </section>
    );
  }

  if (!data) {
    return (
      <section className={panelClass}>
        <EmptyState
          icon={<AlertCircle className="w-5 h-5 text-status-error" />}
          title="读取工程配置失败"
          description="未能从桌面主进程读取参数 schema，请点击下方按钮重试。"
          action={
            <button type="button" className="ui-btn ui-btn--secondary" onClick={() => void load()}>
              <RefreshCw className="w-3.5 h-3.5" />
              重新读取
            </button>
          }
        />
        {noticeBar}
      </section>
    );
  }

  const normalItems = data.schema.filter((item) => !item.advanced);
  const advancedItems = data.schema.filter((item) => item.advanced);
  const presetEntries = Object.keys(data.presets || {});

  const renderParam = (item: ProjectParamSchemaItem) => (
    <ParamRow
      key={item.key}
      item={item}
      value={data.config[item.key]}
      disabled={busy}
      onCommit={(v) => void commit({ [item.key]: v }, item.label)}
    />
  );

  return (
    <section className={panelClass}>
      {/* 顶部：预设 / 恢复默认 / 导入导出 + 操作反馈 */}
      <div className="flex flex-col gap-snug">
        <div className="flex items-start justify-between gap-tight flex-wrap">
          <div className="flex flex-col gap-micro min-w-0">
            <h3 className="text-body font-semibold text-text-primary">工程参数</h3>
            <p className="text-caption text-text-muted leading-relaxed">
              参数按 schema 自动渲染，改动即时写入工程配置并联动组合预估。
            </p>
          </div>
          <div className="flex items-center gap-micro flex-wrap">
            {presetEntries.map((name) => (
              <button
                key={name}
                type="button"
                disabled={busy}
                onClick={() => void usePreset(name, PRESET_LABELS[name] ?? name)}
                className="ui-btn ui-btn--secondary u-press"
              >
                {PRESET_LABELS[name] ?? name}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={() => void resetDefaults()}
              className="ui-btn ui-btn--secondary u-press"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              恢复默认
            </button>
            <button
              type="button"
              onClick={exportConfig}
              className="ui-btn ui-btn--secondary u-press"
            >
              <Download className="w-3.5 h-3.5" />
              导出配置
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="ui-btn ui-btn--secondary u-press"
            >
              <Upload className="w-3.5 h-3.5" />
              导入配置
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importConfig(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>
        {importInfo && <span className="text-micro text-text-muted">{importInfo}</span>}
        {status.text && (
          <div
            className={`px-snug py-tight rounded-md border flex items-center gap-tight text-caption ${
              status.kind === 'error'
                ? 'bg-status-error/10 border-status-error/30 text-status-error'
                : status.kind === 'ok'
                  ? 'bg-status-success/10 border-status-success/20 text-status-success'
                  : 'bg-surface-base border-border-subtle text-text-muted'
            }`}
          >
            {status.kind === 'idle' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            <span className="leading-relaxed break-all">{status.text}</span>
          </div>
        )}
      </div>

      {/* API Key：只回显掩码，保存走 setLlmKey */}
      <div className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-tight">
        <div className="flex items-center gap-micro">
          <KeyRound className="w-4 h-4 text-brand-primary" />
          <span className="text-caption font-semibold text-text-primary">API Key</span>
        </div>
        <p className="text-micro text-text-muted leading-relaxed">{KEY_SAFETY_HINT}</p>
        <div className="flex items-center gap-tight flex-wrap">
          <span className="text-caption text-text-muted font-mono shrink-0">
            当前：{keyMasked || '未设置'}
          </span>
          <input
            type="password"
            className="ui-field flex-1 min-w-[160px] font-mono"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            placeholder="输入新的 Key（留空保存可清除）"
            autoComplete="off"
          />
          <button
            type="button"
            disabled={keyBusy}
            onClick={() => void saveKey()}
            className="ui-btn ui-btn--primary u-press"
          >
            {keyBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            保存 Key
          </button>
        </div>
      </div>

      {/* 按 group 分区渲染非高级参数 */}
      {data.groups.map((group) => {
        const items = normalItems.filter((item) => item.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group} className="flex flex-col gap-snug">
            <div className="flex items-center gap-tight">
              <span className="text-caption font-semibold text-text-primary shrink-0">{group}</span>
              <span className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
            </div>
            <div className="grid grid-cols-1 gap-snug">{items.map(renderParam)}</div>
          </div>
        );
      })}

      {/* advanced 项统一收进折叠区 */}
      {advancedItems.length > 0 && (
        <div className="flex flex-col gap-snug">
          <button
            type="button"
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className="flex items-center gap-micro text-caption font-semibold text-text-primary u-press self-start"
          >
            {advancedOpen ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
            高级参数
            <span className="text-micro text-text-muted font-normal">
              （{advancedItems.length} 项）
            </span>
          </button>
          {advancedOpen && (
            <div className="grid grid-cols-1 gap-snug">{advancedItems.map(renderParam)}</div>
          )}
        </div>
      )}

      {/* 页签底部：实时组合预估 + warnings */}
      <div className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-tight">
        <div className="flex items-center justify-between gap-tight">
          <span className="text-caption font-semibold text-text-primary">组合预估</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void refreshEstimate()}
            className="u-press flex items-center gap-micro text-micro text-text-muted hover:text-brand-primary transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            刷新
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-tight gap-y-micro text-caption text-text-secondary">
          <span>共 <b className="text-text-primary u-num">{estimate?.total ?? 0}</b> 条</span>
          <span className="text-border-strong">/</span>
          <span>前 N 集开头 <b className="text-text-primary u-num">{estimate?.headQuota ?? 0}</b> 条</span>
          <span className="text-border-strong">/</span>
          <span>其余 <b className="text-text-primary u-num">{estimate?.tailQuota ?? 0}</b> 条</span>
          <span className="text-border-strong">/</span>
          <span>可用组合 <b className="text-text-primary u-num">{estimate?.available ?? 0}</b></span>
        </div>
        {estimate && estimate.warnings.length > 0 && (
          <ul className="flex flex-col gap-micro text-micro text-status-warning">
            {estimate.warnings.map((w, i) => (
              <li key={i}>— {w}</li>
            ))}
          </ul>
        )}
        {!estimate && (
          <span className="text-micro text-text-muted">
            暂无组合预估：请先运行产线并完成 AI 高光识别。
          </span>
        )}
      </div>

      {noticeBar}
    </section>
  );
}

/** 单个 schema 参数的控件：type 决定形态，hint / risk 作说明与警示 */
function ParamRow({
  item,
  value,
  disabled,
  onCommit,
}: {
  item: ProjectParamSchemaItem;
  value: number | string | boolean | undefined;
  disabled: boolean;
  onCommit: (v: number | string | boolean) => void;
}) {
  // number / string 用 defaultValue + key；外部值变化（预设 / 导入 / 夹取回写）时重新挂载同步
  const valueKey = `${item.key}:${String(value)}`;

  return (
    <div className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-micro">
      <div className="flex items-center justify-between gap-tight">
        <label className={LABEL_CLASS}>{item.label}</label>
        {item.unit && <span className="text-micro text-text-muted font-mono">{item.unit}</span>}
      </div>

      {item.type === 'boolean' && (
        <div className="flex items-center gap-snug">
          <Toggle
            checked={Boolean(value)}
            onChange={(checked) => onCommit(checked)}
            label={item.label}
            disabled={disabled}
          />
          <span className="text-micro text-text-muted">{value ? '已开启' : '已关闭'}</span>
        </div>
      )}

      {item.type === 'enum' && (
        <div className="ui-segment flex-wrap">
          {(item.options ?? []).map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              aria-pressed={String(value) === opt.value}
              onClick={() => onCommit(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {item.type === 'number' && item.slider === true && (
        <SliderField item={item} value={value} disabled={disabled} onCommit={onCommit} />
      )}

      {item.type === 'number' && item.slider !== true && (
        <input
          key={valueKey}
          type="number"
          className="ui-field u-num"
          min={item.min}
          max={item.max}
          step={item.step}
          defaultValue={String(value ?? item.default)}
          disabled={disabled}
          onBlur={(e) => {
            const raw = e.target.value;
            const n = Number(raw);
            if (raw !== '' && Number.isFinite(n) && n !== Number(value ?? item.default)) {
              onCommit(n);
            } else if (raw === '' || !Number.isFinite(n)) {
              e.target.value = String(value ?? item.default);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
      )}

      {item.type === 'string' && (
        <input
          key={valueKey}
          type="text"
          className="ui-field"
          defaultValue={String(value ?? item.default)}
          disabled={disabled}
          placeholder={item.label}
          onBlur={(e) => {
            if (e.target.value !== String(value ?? item.default)) onCommit(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
      )}

      {item.hint && (
        <span className="text-micro text-text-muted leading-relaxed">{item.hint}</span>
      )}
      {item.risk && (
        <span className="flex items-start gap-micro text-micro text-status-warning leading-relaxed">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-micro" />
          {item.risk}
        </span>
      )}
    </div>
  );
}

/** 秒 → 中文分钟读数：整分只显「N 分钟」，否则「N 分 M 秒」 */
const secondsToMinutesText = (sec: number): string => {
  const total = Math.max(0, Math.round(sec));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${minutes} 分钟` : `${minutes} 分 ${rest} 秒`;
};

/** slider=true 的数字参数：拉拽条 + 分钟读数；拖动/键盘调整结束才写回，避免拖一步存一次 */
function SliderField({
  item,
  value,
  disabled,
  onCommit,
}: {
  item: ProjectParamSchemaItem;
  value: number | string | boolean | undefined;
  disabled: boolean;
  onCommit: (v: number | string | boolean) => void;
}) {
  const current = typeof value === 'number' && Number.isFinite(value) ? value : Number(item.default) || 0;
  const [display, setDisplay] = useState(current);
  // 外部值变化（预设 / 导入 / 恢复默认回写）时重新同步显示
  const valueKey = `${item.key}:${String(value)}`;
  useEffect(() => {
    setDisplay(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueKey]);

  const commitIfChanged = (n: number) => {
    if (Number.isFinite(n) && n !== current) onCommit(n);
  };

  return (
    <div className="flex flex-col gap-micro">
      <div className="flex items-center justify-between gap-tight">
        <span className="text-micro text-text-secondary font-mono u-num">
          当前 {display} 秒（≈ {secondsToMinutesText(display)}）
        </span>
        <span className="text-micro text-text-muted font-mono u-num">
          {item.min ?? 0}–{item.max ?? 600} 秒
        </span>
      </div>
      <input
        type="range"
        className="w-full accent-[color:var(--color-brand-primary)]"
        min={item.min}
        max={item.max}
        step={item.step}
        value={display}
        disabled={disabled}
        onChange={(e) => setDisplay(Number(e.target.value))}
        onBlur={(e) => commitIfChanged(Number(e.currentTarget.value))}
        onPointerUp={(e) => commitIfChanged(Number(e.currentTarget.value))}
        onKeyUp={(e) => commitIfChanged(Number(e.currentTarget.value))}
      />
      {item.hint && (
        <span className="text-micro text-text-muted leading-relaxed">{item.hint}</span>
      )}
    </div>
  );
}
