/**
 * oneclick 左栏素材区(Task 3):导入三通道(拖拽 / 选夹 / 粘贴路径)+ 演示集选剧
 * + 分集网格(material-tags 聚合;演示集走渲染态数据,真实路径指向示例项目素材)
 * + 增量分析按钮(三态提示,文案照 ui-upgrade-plan §5 原文)。
 */
import { FolderOpen } from 'lucide-react';
import React, { useCallback } from 'react';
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
import { pushToast } from '../ui/toast';
import { PipelineProgress } from '../ui/pipeline-progress';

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
  const setAnalyzeProgress = useOneclickStore((s) => s.setAnalyzeProgress);
  const [appInfo, setAppInfo] = React.useState<DesktopAppInfo | null>(null);
  const [pathInput, setPathInput] = React.useState('');
  const [dragActive, setDragActive] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    desktop
      ?.appInfo?.()
      .then((info) => {
        if (alive) setAppInfo(info);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // AI 分析批次进度:主进程 desktop:progress(task='ai-analyze') 逐批推 0→100
  React.useEffect(() => {
    if (!desktop?.onProgress) return undefined;
    return desktop.onProgress((event) => {
      if (event.task !== 'ai-analyze') return;
      setAnalyzeProgress({
        current: event.current ?? 0,
        total: event.total ?? 0,
        percent: event.percent ?? 0,
      });
    });
  }, [setAnalyzeProgress]);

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
      pushToast('桌面端不可用,请在应用内导入素材', 'error');
      return;
    }
    const check = await desktop.checkDirectory(target);
    if (!check.ok) {
      pushToast('目录不可访问,请确认路径', 'error');
      return;
    }
    // 空态文案承诺:文件名自动填充为剧名
    let name = target.split(/[\\/]/).filter(Boolean).pop() || target;
    let dir = target;
    // 工程作用域:目录在主进程注册表落独立工作目录;同一目录重复导入复用同一工程
    if (desktop.projectCreate) {
      const created = await desktop.projectCreate({ sourceDir: target, title: name });
      if (!created.ok || !created.project) {
        pushToast(created.error || '工程创建失败', 'error');
        return;
      }
      dir = created.project.sourceDir;
      name = created.project.title;
    }
    useOneclickStore.getState().loadProject(dir, name);
  };

  const chooseFolder = async () => {
    if (!desktop?.pickDirectory) {
      pushToast('桌面端不可用,请在应用内选择文件夹', 'error');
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
      pushToast('桌面端不可用,请在应用内拖入素材', 'error');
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
        pushToast('未识别到素材文件夹或分集视频', 'error');
        return;
      }
      await importDir(dir);
    })();
  };

  const startDemo = (demo: DemoDataset) => {
    if (!appInfo?.sampleReady || !appInfo.sampleDir) {
      pushToast('示例素材未随包安装', 'error');
      return;
    }
    const dir = demoMaterialDir(appInfo.sampleDir);
    if (!dir) {
      pushToast('示例素材未随包安装', 'error');
      return;
    }
    useOneclickStore.getState().applyDemo(demo, dir);
  };

  const runAnalyze = async () => {
    const s = useOneclickStore.getState();
    if (!desktop?.aiAnalyze || s.analyzing || !s.materialDir || s.demoId) return;
    s.setAnalyzing(true);
    s.setAnalyzeProgress({ current: 0, total: 0, percent: 0 });
    try {
      // 首启闭环:缺台词表时先跑素材分析(探测→OCR→合并 subs_abs.tsv),再跑 AI 高光识别
      if (desktop.analysisRun && needsSubtitles) {
        // 任务标签记剧名：项目库行按 label===工程标题 判定「分析中/查看队列」(W1.3)
        const taskId = useTaskStore.getState().start('analysis', s.projectName || '素材分析');
        const analysis = await desktop.analysisRun();
        if (!analysis.ok) {
          const cancelled = /取消|cancel/i.test(analysis.reason || '');
          useTaskStore.getState().finish('analysis', cancelled ? 'cancelled' : 'failed', analysis.reason);
          if (!cancelled) pushToast(analysis.reason || '素材分析失败', 'error');
          return;
        }
        useTaskStore.getState().finish('analysis', 'done');
        void taskId;
      }
      const result = (await desktop.aiAnalyze()) as AiAnalyzeBatches;
      useOneclickStore.getState().setAnalyzeResult(result);
      if (!result.ok) return;
      // 分析完成后刷新网格,新增点数与「已分析」状态即时可见
      const refreshed = await desktop.materialTags();
      useOneclickStore.getState().setTags(refreshed);
    } catch (error) {
      pushToast(`分析失败:${String((error as Error)?.message || error)}`, 'error');
    } finally {
      useOneclickStore.getState().setAnalyzing(false);
      useOneclickStore.getState().setAnalyzeProgress(null);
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

  // W6.2:打开分集卡回调稳定化(行组件 memo 后滚动/分析态刷新只重渲染受影响卡片)
  const openEpisode = useCallback((episode: number) => {
    const s = useOneclickStore.getState();
    s.setActiveEpisode(episode);
    s.setStage(2);
  }, []);

  // W6.2:行数据 useMemo( tags 引用不变时跳过重算)
  const rows = React.useMemo(
    () => gridRowsFromTags(tags ?? { ok: false, episodes: [], totalPoints: 0 }),
    [tags],
  );
  const analyzedCount = rows.filter((r) => r.pointCount > 0).length;
  const isDemo = demoId !== '';
  const hint = analyzeHintText(analyzeResult);
  // 台词表(subs_abs.tsv)是第 2 步理解阶段的产物;缺表时把提示变成可跳转的引导
  const reasonText = tags?.reason || analyzeResult?.reason || '';
  const needsSubtitles = reasonText.includes('台词表');
  const analyzeProgress = useOneclickStore((s) => s.analyzeProgress);
  const analyzeLabel = (() => {
    if (analyzing) {
      const total = analyzeProgress?.total ?? 0;
      const current = analyzeProgress?.current ?? 0;
      // 总批数已知时带「第 N/M 批」；未知(起跑第一秒)只说分析中
      return total > 0 ? `分析中 · 第 ${Math.max(current, 1)}/${total} 批` : '分析中…';
    }
    const cached = analyzeResult?.batchesCached ?? 0;
    const total = analyzeResult?.batchesTotal ?? 0;
    if (analyzeResult?.ok && cached > 0 && total - cached > 0) return `分析剩余 ${total - cached} 批`;
    return '开始 AI 分析';
  })();

  if (!materialDir) {
    return (
      <section
        className="flex flex-col gap-base u-glass rounded-xl p-base"
        data-testid="material-empty"
      >
        <div className="flex items-center justify-between gap-snug">
          <h2 className="text-h3 font-semibold text-text-primary">第一步 · 导入素材</h2>
          <span className="inline-flex items-center gap-micro rounded-full border border-border-subtle bg-surface-base px-snug py-micro text-micro font-medium text-text-secondary">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-text-muted" />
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
          className={`flex flex-col items-center gap-snug rounded-md border-2 border-dashed px-base py-loose text-center u-t-hover ${
            dragActive
              ? 'border-brand-primary bg-brand-primary/5 shadow-[0_0_0_4px_hsl(var(--color-brand-primary)/0.08)]'
              : 'border-border-strong/60 bg-surface-base'
          }`}
        >
          <span
            aria-hidden="true"
            className="flex h-14 w-14 items-center justify-center rounded-full border border-border-subtle bg-surface-elevated shadow-[inset_0_1px_0_hsl(0_0%_100%/0.05)]"
          >
            <FolderOpen className="h-7 w-7 text-text-secondary" />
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
            className="ui-btn ui-btn--primary ui-btn--lg u-press u-focus"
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
            className="min-w-0 flex-1 rounded-md border border-border-control bg-surface-base px-snug py-tight text-body-sm text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:shadow-[0_0_0_3px_hsl(var(--color-brand-primary)/0.14)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void importDir(pathInput)}
            className="rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-body-sm font-medium text-text-primary u-t-hover hover:border-border-strong hover:text-text-primary"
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
              className="group flex items-center justify-between gap-snug rounded-md border border-border-subtle bg-surface-base px-snug py-tight text-left u-t-hover hover:border-border-strong hover:bg-surface-elevated"
            >
              <span className="flex items-center gap-snug">
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-surface-raised text-micro font-semibold text-text-muted u-t-hover group-hover:bg-surface-elevated group-hover:text-text-primary"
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
      </section>
    );
  }

  return (
    <section
      className="flex flex-col gap-base u-glass rounded-xl p-base"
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
              className="inline-flex items-center gap-micro self-start rounded-md border border-brand-primary/40 bg-brand-primary/10 px-snug py-micro text-caption font-medium text-brand-primary u-t-hover hover:bg-brand-primary/20"
            >
              去第 2 步「识别与打点」生成台词表 →
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-snug">
            <p className="text-caption text-text-secondary">
              已分析 <b className="u-num text-text-primary">{analyzedCount}</b>/{rows.length} 集
            </p>
            {analyzedCount < rows.length ? (
              <span className="text-micro text-text-muted">剩余 {rows.length - analyzedCount} 集待分析(F2 增量)</span>
            ) : (
              <span className="text-micro font-medium text-status-success">全部集已分析</span>
            )}
          </div>
          {/* W7.1「去剪辑」网格横幅:分析闭环完成后,下一步动作直接给入口,不再只靠卡片暗示 */}
          {analyzedCount === rows.length && !analyzing ? (
            <div
              data-testid="goto-mark-banner"
              className="flex items-center justify-between gap-snug rounded-md border border-brand-primary/40 bg-brand-primary/10 px-snug py-tight"
            >
              <p className="text-caption text-text-secondary">
                分析完成,共识别 <b className="u-num text-text-primary">{rows.reduce((sum, r) => sum + r.pointCount, 0)}</b> 个打点
              </p>
              <button
                type="button"
                data-testid="goto-mark-banner-btn"
                onClick={() => useOneclickStore.getState().setStage(2)}
                className="ui-btn ui-btn--primary shrink-0"
              >
                去打点 · 进入剪辑 →
              </button>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-snug sm:grid-cols-3 lg:grid-cols-4">
            {rows.map((row) => (
              <EpisodeCard key={row.episode} row={row} onOpen={openEpisode} />
            ))}
          </div>
          <p className="text-micro text-text-muted">点卡片进入该集打点；徽章计数 = 已识别的高光 / 钩子数量</p>
        </>
      )}
      {isDemo ? (
        <p className="rounded-md bg-surface-base px-snug py-tight text-caption text-text-muted">
          演示数据,不参与预估与分析
        </p>
      ) : (
        <div className="flex flex-col gap-tight">
          {analyzing ? (
            <PipelineProgress
              task={analyzeLabel}
              percent={analyzeProgress?.total ? analyzeProgress.percent : 0}
              current={analyzeProgress?.total ? analyzeProgress.current : undefined}
              total={analyzeProgress?.total || undefined}
              phase="running"
            />
          ) : null}
          {needsSubtitles ? (
            <p className="text-caption text-text-secondary">
              {hint || analyzeResult?.reason} 台词表由第 2 步 AI 理解自动生成——
              <button
                type="button"
                onClick={() => useOneclickStore.getState().setStage(2)}
                className="font-medium text-brand-primary underline-offset-2 u-t-hover hover:underline"
              >
                去识别与打点 →
              </button>
            </p>
          ) : hint || analyzeResult?.reason ? (
            <p className="text-caption text-text-secondary">{hint || analyzeResult?.reason}</p>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** W6.2 memo 化分集卡:色相条(8 色轮)+ 徽章计数 + 直书文字兜底;onOpen 稳定后滚动/分析刷新不重渲染 */
const EpisodeCard = React.memo(function EpisodeCard({
  row,
  onOpen,
}: {
  row: ReturnType<typeof gridRowsFromTags>[number];
  onOpen: (episode: number) => void;
}) {
  const hue = episodeHue(row.episode);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`进入第 ${row.episode} 集打点`}
      onClick={() => onOpen(row.episode)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(row.episode);
        }
      }}
      className="u-card-hover flex cursor-pointer flex-col gap-micro rounded-md border border-border-subtle bg-surface-base p-snug"
    >
      <span
        aria-hidden="true"
        className="-mx-snug -mt-snug mb-micro h-1.5 w-[calc(100%+16px)] rounded-t-md"
        style={{ backgroundColor: `hsl(${hue} 70% 55% / 0.45)` }}
      />
      <div className="flex items-baseline justify-between gap-micro">
        <span className="text-body-sm font-semibold text-text-primary">第 {row.episode} 集</span>
        <span className="text-micro text-text-muted">{row.durationText}</span>
      </div>
      {row.pointCount > 0 ? (
        <div className="flex flex-wrap gap-micro">
          <span className="rounded-sm bg-brand-primary/10 px-micro text-micro text-brand-primary">
            高光 {row.highlightCount}
          </span>
          <span className="rounded-sm bg-type-hook/10 px-micro text-micro text-type-hook">
            钩子 {row.hookCount}
          </span>
        </div>
      ) : (
        <span className="text-micro text-text-muted">待分析</span>
      )}
    </div>
  );
});
