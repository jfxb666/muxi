/**
 * oneclick 左栏素材区(Task 3):导入三通道(拖拽 / 选夹 / 粘贴路径)+ 演示集选剧
 * + 分集网格(material-tags 聚合;演示集走渲染态数据,真实路径指向示例项目素材)
 * + 增量分析按钮(三态提示,文案照 ui-upgrade-plan §5 原文)。
 */
import { FolderOpen, Loader2, Sparkles } from 'lucide-react';
import React from 'react';
import {
  analyzeHintText,
  demoMaterialDir,
  DEMO_DATASETS,
  gridRowsFromTags,
  type AiAnalyzeBatches,
  type DemoDataset,
} from '../../utils/oneclick-material';
import { desktop, type DesktopAppInfo } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { useTaskStore } from '../../stores/task.store';

const VIDEO_EXT = /\.(mp4|mov|m4v|mkv|avi|flv|webm)$/i;

/** v5 双编码:分集封面 8 色相轮(45° 步进,同集固定一色) */
const EPISODE_HUE_COUNT = 8;
const episodeHue = (episode: number): number => (((episode - 1) % EPISODE_HUE_COUNT) * 360) / EPISODE_HUE_COUNT;

/** 拖入路径 → 素材目录:优先取拖入的文件夹;否则取第一个视频文件所在目录(同 import 页约定) */
const resolveDroppedDirectory = async (
  paths: string[],
  isDirectory: (path: string) => Promise<boolean>,
): Promise<string | null> => {
  for (const dir of paths) {
    if (await isDirectory(dir)) return dir;
  }
  const video = paths.find((p) => VIDEO_EXT.test(p));
  if (!video) return null;
  const sep = Math.max(video.lastIndexOf('\\'), video.lastIndexOf('/'));
  return sep > 0 ? video.slice(0, sep) : null;
};

export function MaterialGrid() {
  const materialDir = useOneclickStore((s) => s.materialDir);
  const projectName = useOneclickStore((s) => s.projectName);
  const tags = useOneclickStore((s) => s.tags);
  const demoId = useOneclickStore((s) => s.demoId);
  const analyzing = useOneclickStore((s) => s.analyzing);
  const analyzeResult = useOneclickStore((s) => s.analyzeResult);
  const [appInfo, setAppInfo] = React.useState<DesktopAppInfo | null>(null);
  const [pathInput, setPathInput] = React.useState('');
  const [dragActive, setDragActive] = React.useState(false);
  const [toast, setToast] = React.useState('');

  React.useEffect(() => {
    let alive = true;
    desktop
      ?.appInfo()
      .then((info) => {
        if (alive) setAppInfo(info);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  React.useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 真实目录 → 拉取 material-tags 聚合(演示集跳过,网格用渲染态数据)
  React.useEffect(() => {
    if (!desktop?.materialTags || !materialDir || demoId) return undefined;
    let alive = true;
    void (async () => {
      const result = await desktop.materialTags();
      if (alive) useOneclickStore.getState().setTags(result);
    })();
    return () => {
      alive = false;
    };
  }, [materialDir, demoId]);

  const importDir = async (raw: string) => {
    const target = raw.trim();
    if (!target) return;
    if (!desktop?.checkDirectory) {
      setToast('桌面端不可用,请在应用内导入素材');
      return;
    }
    const check = await desktop.checkDirectory(target);
    if (!check.ok) {
      setToast('目录不可访问,请确认路径');
      return;
    }
    // 空态文案承诺:文件名自动填充为剧名
    let name = target.split(/[\\/]/).filter(Boolean).pop() || target;
    let dir = target;
    // 工程作用域:目录在主进程注册表落独立工作目录;同一目录重复导入复用同一工程
    if (desktop.projectCreate) {
      const created = await desktop.projectCreate({ sourceDir: target, title: name });
      if (!created.ok || !created.project) {
        setToast(created.error || '工程创建失败');
        return;
      }
      dir = created.project.sourceDir;
      name = created.project.title;
    }
    useOneclickStore.getState().loadProject(dir, name);
  };

  const chooseFolder = async () => {
    if (!desktop?.pickDirectory) {
      setToast('桌面端不可用,请在应用内选择文件夹');
      return;
    }
    const picked = await desktop.pickDirectory({
      title: '选择素材目录',
      defaultPath: materialDir || undefined,
    });
    if (picked.canceled || !picked.path) return;
    await importDir(picked.path);
  };

  /** getPathForFile 必须在 drop 事件处理器内同步调用:先取路径,再异步解析目录 */
  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragActive(false);
    const bridge = desktop;
    if (!bridge?.getPathForFile || !bridge?.checkDirectory) {
      setToast('桌面端不可用,请在应用内拖入素材');
      return;
    }
    const paths = Array.from(event.dataTransfer.files)
      .map((file) => bridge.getPathForFile(file))
      .filter(Boolean);
    if (paths.length === 0) return;
    void (async () => {
      const dir = await resolveDroppedDirectory(paths, (p) =>
        bridge.checkDirectory(p).then((r) => r.ok),
      );
      if (!dir) {
        setToast('未识别到素材文件夹或分集视频');
        return;
      }
      await importDir(dir);
    })();
  };

  const startDemo = (demo: DemoDataset) => {
    if (!appInfo?.sampleReady || !appInfo.sampleDir) {
      setToast('示例素材未随包安装');
      return;
    }
    const dir = demoMaterialDir(appInfo.sampleDir);
    if (!dir) {
      setToast('示例素材未随包安装');
      return;
    }
    useOneclickStore.getState().applyDemo(demo, dir);
  };

  const runAnalyze = async () => {
    const s = useOneclickStore.getState();
    if (!desktop?.aiAnalyze || s.analyzing || !s.materialDir || s.demoId) return;
    s.setAnalyzing(true);
    try {
      // 首启闭环:缺台词表时先跑素材分析(探测→OCR→合并 subs_abs.tsv),再跑 AI 高光识别
      if (desktop.analysisRun && needsSubtitles) {
        const taskId = useTaskStore.getState().start('analysis', '素材分析');
        const analysis = await desktop.analysisRun();
        if (!analysis.ok) {
          const cancelled = /取消|cancel/i.test(analysis.reason || '');
          useTaskStore.getState().finish('analysis', cancelled ? 'cancelled' : 'failed', analysis.reason);
          setToast(analysis.reason || '素材分析失败');
          return;
        }
        useTaskStore.getState().finish('analysis', 'done');
        void taskId;
      }
      const result = (await desktop.aiAnalyze()) as AiAnalyzeBatches;
      useOneclickStore.getState().setAnalyzeResult(result);
      // 分析完成后刷新网格,新增点数与「已分析」状态即时可见
      const refreshed = await desktop.materialTags();
      useOneclickStore.getState().setTags(refreshed);
    } catch (error) {
      setToast(`分析失败:${String((error as Error)?.message || error)}`);
    } finally {
      useOneclickStore.getState().setAnalyzing(false);
    }
  };

  // 右栏吸底主按钮通过全局事件触发同一套分析闭环，避免两处实现分叉
  React.useEffect(() => {
    const handler = () => {
      void runAnalyze();
    };
    window.addEventListener('muxi:analyze', handler);
    return () => window.removeEventListener('muxi:analyze', handler);
  });

  const toastNode = toast ? (
    <div className="fixed bottom-loose left-1/2 z-50 -translate-x-1/2 rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-caption text-text-primary shadow-lg">
      {toast}
    </div>
  ) : null;

  if (!materialDir) {
    return (
      <section
        className="flex flex-col gap-base rounded-md border border-border-subtle bg-surface-raised p-base"
        data-testid="material-empty"
      >
        <div className="flex items-center justify-between gap-snug">
          <h2 className="text-h3 font-semibold text-text-primary">第一步 · 导入素材</h2>
          <span className="inline-flex items-center gap-micro rounded-full border border-brand-primary/30 bg-brand-primary/10 px-snug py-micro text-micro font-medium text-brand-primary">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-brand-primary" />
            待导入
          </span>
        </div>
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={onDrop}
          className={`flex flex-col items-center gap-snug rounded-md border-2 border-dashed px-base py-loose text-center transition-colors ${
            dragActive ? 'border-brand-primary bg-brand-primary/5' : 'border-border-strong/60 bg-surface-base'
          }`}
        >
          <span
            aria-hidden="true"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-primary/10"
          >
            <FolderOpen className="h-7 w-7 text-brand-primary" />
          </span>
          <div className="flex flex-col gap-micro">
            <p className="text-body-lg font-semibold text-text-primary">把素材文件夹拖到这里</p>
            <p className="max-w-[56ch] text-caption leading-relaxed text-text-muted">
              多文件夹自动分组 · 文件名自动填充为剧名 · 需带集数序号(如 01.mp4)
            </p>
          </div>
          <button
            type="button"
            onClick={() => void chooseFolder()}
            className="inline-flex items-center justify-center gap-tight rounded-md bg-brand-primary px-base py-snug text-body-sm font-semibold text-text-inverse transition-opacity hover:opacity-90"
          >
            <FolderOpen aria-hidden="true" className="h-4 w-4" />
            选择文件夹
          </button>
          <p className="text-micro text-text-muted">素材不出本机;拖拽 / 选择 / 粘贴路径任选其一</p>
        </div>
        <div className="flex gap-snug">
          <input
            value={pathInput}
            onChange={(event) => setPathInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void importDir(pathInput);
            }}
            placeholder="或粘贴素材目录路径,如 D:\原素材\当你抬头时\"
            className="min-w-0 flex-1 rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-body-sm text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void importDir(pathInput)}
            className="rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary transition-colors hover:border-brand-primary hover:text-brand-primary"
          >
            导入
          </button>
        </div>
        <div className="flex flex-col gap-tight">
          <p className="text-caption font-medium text-text-muted">没有素材?体验演示工程</p>
          {DEMO_DATASETS.map((demo, index) => (
            <button
              key={demo.id}
              type="button"
              onClick={() => startDemo(demo)}
              className="group flex items-center justify-between gap-snug rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-left transition-colors hover:border-brand-primary/60 hover:bg-brand-primary/5"
            >
              <span className="flex items-center gap-snug">
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-surface-raised text-micro font-semibold text-text-muted transition-colors group-hover:bg-brand-primary group-hover:text-text-inverse"
                >
                  {index + 1}
                </span>
                <span className="text-body-sm font-medium text-text-primary">{demo.name}</span>
              </span>
              <span className="text-micro text-text-muted">
                {demo.totalEpisodes} 集 · 已分析 {demo.analyzedEpisodes}
              </span>
            </button>
          ))}
        </div>
        {toastNode}
      </section>
    );
  }

  const rows = gridRowsFromTags(tags ?? { ok: false, episodes: [], totalPoints: 0 });
  const analyzedCount = rows.filter((r) => r.pointCount > 0).length;
  const isDemo = demoId !== '';
  const hint = analyzeHintText(analyzeResult);
  // 台词表(subs_abs.tsv)是第 2 步理解阶段的产物;缺表时把提示变成可跳转的引导
  const reasonText = tags?.reason || analyzeResult?.reason || '';
  const needsSubtitles = reasonText.includes('台词表');
  const analyzeLabel = (() => {
    if (analyzing) return '分析中…';
    const cached = analyzeResult?.batchesCached ?? 0;
    const total = analyzeResult?.batchesTotal ?? 0;
    if (analyzeResult?.ok && cached > 0 && total - cached > 0) return `分析剩余 ${total - cached} 批`;
    return '开始 AI 分析';
  })();

  return (
    <section
      className="flex flex-col gap-base rounded-md border border-border-subtle bg-surface-raised p-base"
      data-testid="material-loaded"
    >
      <div className="flex items-center justify-between gap-snug">
        <h2 className="text-h3 font-semibold text-text-primary">第一步 · 导入素材</h2>
        <span className="text-micro text-text-muted">已导入</span>
      </div>
      <div className="flex flex-col gap-micro">
        <p className="text-body-lg font-semibold text-text-primary">{projectName || '未命名工程'}</p>
        <p className="truncate text-caption text-text-muted" title={materialDir}>
          {materialDir}
        </p>
      </div>
      {rows.length === 0 ? (
        <div className="flex flex-col gap-tight rounded-md bg-surface-base px-snug py-base">
          <p className="text-caption text-text-muted">{tags?.reason || '正在读取分集数据…'}</p>
          {needsSubtitles ? (
            <button
              type="button"
              onClick={() => useOneclickStore.getState().setStage(2)}
              className="inline-flex items-center gap-micro self-start rounded-md border border-brand-primary/40 bg-brand-primary/10 px-snug py-micro text-caption font-medium text-brand-primary transition-colors hover:bg-brand-primary/20"
            >
              去第 2 步「识别与打点」生成台词表 →
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <p className="text-caption text-text-secondary">
            已分析 {analyzedCount}/{rows.length} 集 · 剩余 {rows.length - analyzedCount} 集待分析(F2 增量)
          </p>
          <div className="grid grid-cols-2 gap-snug sm:grid-cols-3 lg:grid-cols-4">
            {rows.map((row) => {
              // v5:封面色相条(8 色轮)+ 徽章双编码(实心=高光 / 斜纹=钩子)+ 直书文字兜底
              const hue = episodeHue(row.episode);
              return (
                <div
                  key={row.episode}
                  role="button"
                  tabIndex={0}
                  aria-label={`进入第 ${row.episode} 集打点`}
                  onClick={() => {
                    const s = useOneclickStore.getState();
                    s.setActiveEpisode(row.episode);
                    s.setStage(2);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      const s = useOneclickStore.getState();
                      s.setActiveEpisode(row.episode);
                      s.setStage(2);
                    }
                  }}
                  className="flex cursor-pointer flex-col gap-micro rounded-md border border-border-subtle bg-surface-base p-snug transition-colors hover:border-brand-primary"
                >
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-full rounded-full"
                    style={{ backgroundColor: `hsl(${hue} 70% 55% / 0.45)` }}
                  />
                  <div className="flex items-baseline justify-between gap-micro">
                    <span className="text-body-sm font-semibold text-text-primary">第 {row.episode} 集</span>
                    <span className="text-micro text-text-muted">{row.durationText}</span>
                  </div>
                  {row.pointCount > 0 ? (
                    <div className="flex flex-wrap gap-micro">
                      <span className="rounded-sm bg-brand-primary/15 px-micro text-micro text-brand-primary">
                        高光 {row.highlightCount}
                      </span>
                      <span
                        className="rounded-sm px-micro text-micro text-violet-600"
                        style={{
                          backgroundImage:
                            'repeating-linear-gradient(45deg, rgba(139,92,246,0.30) 0 4px, transparent 4px 8px)',
                        }}
                      >
                        钩子 {row.hookCount}
                      </span>
                    </div>
                  ) : (
                    <span className="text-micro text-text-muted">待分析</span>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-micro text-text-muted">
            高光开头 · 结尾钩子 · 实心徽章=高光 / 斜纹徽章=钩子 · 点卡片进入该集打点
          </p>
        </>
      )}
      {isDemo ? (
        <p className="rounded-md bg-surface-base px-snug py-tight text-caption text-text-muted">
          演示数据,不参与预估与分析
        </p>
      ) : (
        <div className="flex flex-col gap-tight">
          <button
            type="button"
            onClick={() => void runAnalyze()}
            disabled={analyzing}
            className="inline-flex items-center justify-center gap-tight rounded-md bg-brand-primary px-snug py-tight text-body-sm font-semibold text-text-inverse transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {analyzing ? (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles aria-hidden="true" className="h-4 w-4" />
            )}
            {analyzeLabel}
          </button>
          {needsSubtitles ? (
            <p className="text-caption text-text-secondary">
              {hint || analyzeResult?.reason} 台词表由第 2 步 AI 理解自动生成——
              <button
                type="button"
                onClick={() => useOneclickStore.getState().setStage(2)}
                className="font-medium text-brand-primary underline-offset-2 transition-colors hover:underline"
              >
                去识别与打点 →
              </button>
            </p>
          ) : hint || analyzeResult?.reason ? (
            <p className="text-caption text-text-secondary">{hint || analyzeResult?.reason}</p>
          ) : null}
        </div>
      )}
      {toastNode}
    </section>
  );
}
