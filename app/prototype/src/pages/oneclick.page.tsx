import { useMemo } from 'react';
import { Film, Play, ScanSearch } from 'lucide-react';
import { installBrowserMock } from '../../tools/install-browser-mock.mjs';
installBrowserMock();
import { navigateTo } from '../core/navigation';
import { useSelectionStore } from '../stores/selection.store';
import { summarizeAccepted } from '../utils/selection-state';
import { useAnalysis } from '../hooks/use-analysis';
import { AppShell, WorkbenchTabs } from '../components/lumen/app-shell';
import { CloudStrip } from '../components/lumen/cloud-strip';
import { OutputBar } from '../components/lumen/output-bar';
import { Badge, Button, Card, EmptyState } from '../components/lumen/ui';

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
        <div className="h-full overflow-y-auto p-4">
          {analysis.error ? (
            <div role="alert" className="mb-4 rounded-md border border-danger bg-danger-soft p-4 text-body text-danger">
              <strong>{points.length ? '部分扫描结果已保留' : '扫描失败'}</strong><p className="mt-1">{analysis.error}</p>
            </div>
          ) : null}
          {scanning && points.length === 0 ? (
            <EmptyState icon={<ScanSearch size={32} strokeWidth={1.75} />} title="正在扫描真实素材" description="已完成的候选会保留；你可以取消扫描。" />
          ) : points.length === 0 ? (
            <EmptyState icon={<ScanSearch size={32} strokeWidth={1.75} />} title="暂无候选" description="当前工程还没有高光点。开始扫描后，这里会显示真实分析结果。" action={<Button onClick={() => void analysis.start()}>开始扫描</Button>} />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4" aria-label="候选点列表">
              {points.map((point) => (
                <Card key={point.point_id} className="flex flex-col gap-3 p-4">
                  <div className="flex items-center justify-between gap-2"><Badge>第 {point.episode} 集</Badge><span className="lumen-numeric text-caption text-ink-muted">{((point.end_ms - point.start_ms) / 1000).toFixed(1)} 秒</span></div>
                  <h2 className="font-title text-title-sm text-ink">评分 <span className="lumen-numeric">{point.score.toFixed(1)}</span></h2>
                  <p className="line-clamp-3 text-body text-ink-secondary">{point.content || point.assigned_narration || point.description || '无台词，仅画面高光'}</p>
                  <span className="text-micro text-ink-faint">{point.point_id}</span>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'compose' ? (
        <EmptyState icon={<Play size={32} strokeWidth={1.75} />} title="组合编排" description={summary.count ? `已采纳 ${summary.count} 个候选，组合结果尚未生成。` : '先在候选池采纳高光点，再生成组合。'} />
      ) : (
        <EmptyState title="交付" description={summary.count ? `当前已选 ${summary.count} 条，交付前将逐条检查真实预览。` : '尚无已达标产出，请返回候选池继续选择。'} />
      )}
    </AppShell>
  );
}
