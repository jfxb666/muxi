import { useMemo } from 'react';
import { Film, Play } from 'lucide-react';
import { installBrowserMock } from '../../tools/install-browser-mock.mjs';
installBrowserMock();
import { navigateTo } from '../core/navigation';
import { useSelectionStore } from '../stores/selection.store';
import { summarizeAccepted } from '../utils/selection-state';
import { useAnalysis } from '../hooks/use-analysis';
import { AppShell, WorkbenchTabs } from '../components/lumen/app-shell';
import { CloudStrip } from '../components/lumen/cloud-strip';
import { OutputBar } from '../components/lumen/output-bar';
import { Button, EmptyState } from '../components/lumen/ui';
import { CandidatePool } from '../components/candidates/candidate-pool';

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
  const analysis = useAnalysis();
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
        <EmptyState icon={<Film size={32} strokeWidth={1.75} />} title="尚未选择工程" description="先到工程库打开或创建一部剧。" action={<Button onClick={() => navigateTo('start')}>返回工程库</Button>} />
      ) : tab === 'candidates' ? (
        <CandidatePool
          analysisStatus={analysis.status}
          analysisError={analysis.error}
          onRetry={() => void analysis.start()}
          onCancel={() => void analysis.cancel()}
        />
      ) : tab === 'compose' ? (
        <EmptyState icon={<Play size={32} strokeWidth={1.75} />} title="组合编排" description={summary.count ? `已采纳 ${summary.count} 个候选，组合结果尚未生成。` : '先在候选池采纳高光点，再生成组合。'} />
      ) : (
        <EmptyState title="交付" description={summary.count ? `当前已选 ${summary.count} 条，交付前将逐条检查真实预览。` : '尚无已达标产出，请返回候选池继续选择。'} />
      )}
    </AppShell>
  );
}
