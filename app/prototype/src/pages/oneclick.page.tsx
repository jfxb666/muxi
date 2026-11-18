import { useCallback, useEffect, useMemo, useState } from 'react';
import { Film } from 'lucide-react';
import { installBrowserMock } from '../../tools/install-browser-mock.mjs';
installBrowserMock();
import { navigateTo } from '../core/navigation';
import { desktop } from '../desktop/bridge';
import { useSelectionStore } from '../stores/selection.store';
import { openCurrentProject, summarizeAccepted } from '../utils/selection-state';
import { useAnalysis } from '../hooks/use-analysis';
import { useComposeEstimate, useProjectConfig } from '../hooks/use-compose';
import { AppShell, WorkbenchTabs } from '../components/lumen/app-shell';
import { CloudStrip } from '../components/lumen/cloud-strip';
import { OutputBar } from '../components/lumen/output-bar';
import { Button, EmptyState } from '../components/lumen/ui';
import { CandidatePool } from '../components/candidates/candidate-pool';
import { ComposePanel } from '../components/compose/compose-panel';
import { DeliveryPanel } from '../components/delivery/delivery-panel';
import { useDeliveryExport, useDeliveryPreflight, usePreviousDelivery } from '../hooks/use-delivery';

const openGlobalPanel = (name: 'tasks' | 'materials' | 'settings') => {
  window.dispatchEvent(new Event(`muxi:open-${name}`));
};

export default function OneclickPage() {
  const projectId = useSelectionStore((state) => state.projectId);
  const projectName = useSelectionStore((state) => state.title);
  const points = useSelectionStore((state) => state.points);
  const decisions = useSelectionStore((state) => state.decisions);
  const tab = useSelectionStore((state) => state.tab);
  const analysisMode = useSelectionStore((state) => state.analysisMode);
  const setTab = useSelectionStore((state) => state.setTab);
  const loadProject = useSelectionStore((state) => state.loadProject);
  const [hydrating, setHydrating] = useState(true);
  useEffect(() => {
    // 仅在没有工程时回填;已有工程(桌面壳内导航)不覆盖新建/刚打开的工程
    if (projectId) {
      setHydrating(false);
      return;
    }
    let alive = true;
    // 先认地址里的工程:桌面壳是一串 react 路由,整页载入后内存态会丢
    const wanted = new URLSearchParams(window.location.search).get('project')?.trim() ?? '';
    void (async () => {
      // 桌面壳内 projectCurrent 就是真实当前工程;拿不到再退回最近工程记录重新打开
      const project = wanted
        ? ((await desktop?.projectOpen({ projectId: wanted }).catch(() => null))?.project ?? null)
        : await openCurrentProject(desktop);
      if (alive && project) {
        // 工程身份不能等配置:桥的配置读取失败时仍要进选片台,只是没有扫描模式结论
        loadProject({
          projectId: project.id,
          title: project.title,
          materialDir: project.sourceDir,
          workDir: project.workDir,
        });
        const config = await desktop?.getProjectConfig().catch(() => null);
        if (alive && config?.config) {
          loadProject({
            projectId: project.id,
            title: project.title,
            materialDir: project.sourceDir,
            workDir: project.workDir,
            analysisMode: Boolean(config.config.llmEnabled) ? 'deep' : 'quick',
          });
        }
      }
      // 回填结束(含失败):之后才是明确的"尚未选择工程",读盘期间不闪这句
      if (alive) setHydrating(false);
    })();
    return () => { alive = false; };
  }, [projectId, loadProject]);

  const analysis = useAnalysis();
  const compose = useComposeEstimate();
  const projectConfig = useProjectConfig();
  const selection = useSelectionStore((state) => state.selection);
  const order = useSelectionStore((state) => state.order);
  const estimate = useSelectionStore((state) => state.estimate);
  const preflight = useDeliveryPreflight();
  const [manifestReload, setManifestReload] = useState(0);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const previousDraftName = usePreviousDelivery(projectId, manifestReload);
  const delivery = useDeliveryExport(useCallback(() => setManifestReload((value) => value + 1), []));
  // 体检不自动跑:这是真实实算,用户点「体检」才执行;失败项定位回组合编排
  const locateCheck = useCallback(() => setTab('compose'), [setTab]);
  const openPath = useCallback((path: string) => {
    void desktop?.openPath?.(path).catch(() => undefined);
  }, []);
  const copyPath = useCallback((path: string) => {
    void navigator.clipboard
      ?.writeText(path)
      .then(() => setCopyNote(`已复制:${path}`))
      .catch(() => setCopyNote('复制失败,请手动选择路径'));
  }, []);
  const summary = useMemo(() => summarizeAccepted(points, decisions), [points, decisions]);
  const activeProvider = analysis.providers?.providers.find((item) => item.id === analysis.providers?.activeProviderId);
  const scanning = analysis.status === 'running';
  const cloudLabel = scanning
    ? `${analysisMode === 'quick' ? '本地规则' : '云端 AI'} 扫描中`
    : analysis.status === 'error'
      ? '扫描未完成'
      : analysisMode === 'quick'
        ? '本地规则扫描'
        : activeProvider?.keyMasked
          ? '云端 AI 就绪'
          : '云端 AI 未配置';
  const cost = analysis.usage?.project.cost;
  const cloudDetail = [
    analysisMode === 'deep' && activeProvider ? `${activeProvider.name} · ${activeProvider.model}` : '',
    `API 成本 ${cost === null || cost === undefined ? '—' : `¥${cost.toFixed(4)}`}`,
    analysisMode === 'deep' ? '未提供额度查询' : '本地规则不产生云端费用',
  ].filter(Boolean).join(' · ');

  return (
    <AppShell
      activeSection="selection"
      projectName={projectName}
      onNavigate={(section) => navigateTo(section === 'library' ? 'start' : section === 'selection' ? 'oneclick' : 'dashboard')}
      onOpenTasks={() => openGlobalPanel('tasks')}
      onOpenMaterials={() => openGlobalPanel('materials')}
      onOpenSettings={() => openGlobalPanel('settings')}
      cloudStrip={<CloudStrip status={scanning ? 'connecting' : analysis.status === 'error' || (analysisMode === 'deep' && activeProvider && !activeProvider.keyMasked) ? 'error' : 'ready'} label={cloudLabel} detail={cloudDetail} progress={scanning ? analysis.progress : null} action={scanning ? <Button variant="ghost" className="min-h-8" onClick={() => void analysis.cancel()}>取消扫描</Button> : analysis.status === 'error' ? <Button variant="ghost" className="min-h-8" onClick={() => void analysis.start()}>重试扫描</Button> : undefined} />}
      workbenchTabs={<WorkbenchTabs activeTab={tab} onChange={setTab} />}
      outputBar={<OutputBar summary={summary} onDeliver={() => setTab('delivery')} />}
    >
      {!projectId ? (
        hydrating ? (
          <div className="flex items-center justify-center py-16 text-body text-ink-muted" aria-label="正在打开工程">
            正在打开工程…
          </div>
        ) : (
          <EmptyState icon={<Film size={32} strokeWidth={1.75} />} title="尚未选择工程" description="先到工程库打开或创建一部剧。" action={<Button onClick={() => navigateTo('start')}>返回工程库</Button>} />
        )
      ) : tab === 'candidates' ? (
        <CandidatePool
          analysisStatus={analysis.status}
          analysisError={analysis.error}
          onRetry={() => void analysis.start()}
          onCancel={() => void analysis.cancel()}
        />
      ) : tab === 'compose' ? (
        <ComposePanel
          config={projectConfig.config}
          configError={projectConfig.configError}
          onRetryConfig={() => void projectConfig.reload()}
          onSaveConfig={projectConfig.save}
          estimating={compose.estimating}
          onReestimate={() => void compose.reestimate()}
        />
      ) : (
        <DeliveryPanel
          points={points}
          estimate={estimate}
          selection={selection}
          order={order}
          report={preflight.report}
          reportLoading={preflight.loading}
          reportError={preflight.error}
          onRunPreflight={() => void preflight.run()}
          onLocateCheck={locateCheck}
          projectName={projectName}
          exporting={delivery.exporting}
          onExport={(mode) => void delivery.run(mode, preflight.report)}
          outcome={delivery.outcome}
          previousDraftName={previousDraftName}
          onOpenPath={openPath}
          onCopyPath={copyPath}
          copyNote={copyNote}
        />
      )}
    </AppShell>
  );
}
