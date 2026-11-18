/**
 * 复盘(v3.1 Task 10):每一个数字都能指回真实来源,没有数据就写 — 与原因。
 *
 * - KPI 只来自 perfList(平台投放报表)+ llmUsageSummary(本机 AI 记账);
 * - 只有与"本次交付草稿名"逐字相等的投放行才计入,不做名称包含/相似猜测;
 * - 没有交付记录、报表对不上、接口失败 → 如实说明,不画替代图形;
 * - 交付组合的评分是模型自评,不是投放表现,列在排行里但单独标注口径。
 */
import { useEffect, useState, type JSX } from 'react';
import { BarChart3, ClipboardCheck, RefreshCw } from 'lucide-react';
import { navigateTo } from '../core/navigation';
// 浏览器预览专用桌面桥 mock:必须在任何页面模块求值前装好(bridge.ts 的 desktop 是模块级快照)
import { installBrowserMock } from '../../tools/install-browser-mock.mjs';
installBrowserMock();
import { AppShell, type AppSection } from '../components/lumen/app-shell';
import { Badge, Button, Card, EmptyState, cx } from '../components/lumen/ui';
import { useSelectionStore } from '../stores/selection.store';
import { useReview } from '../hooks/use-review';
import { formatKpi, type ReviewResult } from '../utils/selection-review';
import { openCurrentProject } from '../utils/selection-state';
import { desktop } from '../desktop/bridge';

const SECTION_PATH: Record<AppSection, string> = {
  library: 'start',
  selection: 'oneclick',
  review: 'dashboard',
};

function formatExportedAt(value: string | null): string {
  if (!value) return '—';
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleString('zh-CN', { hour12: false });
}

function KpiTile({ label, value, unit, hint }: { label: string; value: string; unit?: string; hint?: string }): JSX.Element {
  return (
    <div className="flex min-h-11 flex-col gap-1" data-kpi={label}>
      <span className="text-micro text-ink-muted">{label}</span>
      <span className="lumen-numeric text-title-sm font-semibold text-ink" data-metric-value>
        {value}
        {unit ? <span className="ml-1 text-micro font-normal text-ink-muted">{unit}</span> : null}
      </span>
      {hint ? <span className="text-micro text-ink-muted">{hint}</span> : null}
    </div>
  );
}

function StateNotice({ review }: { review: ReviewResult }): JSX.Element | null {
  const notices: Array<{ tone: 'danger' | 'warning' | 'info'; title: string; body: string }> = [];
  if (review.perfFailed) {
    notices.push({
      tone: 'danger',
      title: '投放数据读取失败',
      body: `投放报表没能读到(${review.perfReason ?? '原因未知'}),投放指标一律显示 —,不是 0。`,
    });
  }
  if (review.usageFailed) {
    notices.push({
      tone: 'danger',
      title: 'AI 成本读取失败',
      body: '本机 LLM 记账接口没有返回可用的汇总,AI 成本显示 —。',
    });
  }
  if (review.unlinkedReason) {
    notices.push({ tone: 'warning', title: '投放数据未能精确关联', body: review.unlinkedReason });
  }
  if (review.emptyReason) {
    notices.push({ tone: 'info', title: '还没有投放数据', body: review.emptyReason });
  }
  if (notices.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-review-notices>
      {notices.map((notice) => (
        <p
          key={notice.title}
          className={cx(
            'rounded-md px-4 py-3 text-caption',
            notice.tone === 'danger' && 'bg-danger-soft text-danger',
            notice.tone === 'warning' && 'bg-warning-soft text-ink-secondary',
            notice.tone === 'info' && 'bg-info-soft text-info',
          )}
          role={notice.tone === 'danger' ? 'alert' : undefined}
        >
          <span className="font-medium">{notice.title}：</span>
          {notice.body}
        </p>
      ))}
    </div>
  );
}

export default function DashboardPage(): JSX.Element {
  const projectId = useSelectionStore((state) => state.projectId);
  const projectTitle = useSelectionStore((state) => state.title);
  const points = useSelectionStore((state) => state.points);
  // 工程还没确定前不读报表:空 projectId 会读成"没有交付记录"
  const { loading, error, review, ranking, manifest, reload } = useReview(projectId || null, points);
  const loadProject = useSelectionStore((state) => state.loadProject);
  // 复盘排行要用这次交付覆盖的候选点:工程回填后必须读真实点集,不能停在空数组
  const setPoints = useSelectionStore((state) => state.setPoints);
  useEffect(() => {
    if (!projectId || points.length > 0 || !desktop?.getAiPoints) return;
    let alive = true;
    void desktop.getAiPoints().then((loaded) => {
      if (!alive || useSelectionStore.getState().projectId !== projectId) return;
      if (loaded.length > 0) setPoints(loaded);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [projectId, points.length, setPoints]);
  // 复盘读的是真实报表:必须等工程确定后才加载,否则会先按空工程读出"没有交付记录"
  const [hydrated, setHydrated] = useState(false);
  // 复盘页可能被单独打开(整页跳转后 store 是内存态):先按真实工程回填,再读报表
  useEffect(() => {
    if (projectId) return;
    let alive = true;
    void openCurrentProject(desktop)
      .then((project) => {
        if (!alive || !project) return;
        loadProject({
          projectId: project.id,
          title: project.title,
          materialDir: project.sourceDir,
          workDir: project.workDir,
        });
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setHydrated(true);
      });
    return () => { alive = false; };
  }, [projectId, loadProject]);

  const go = (section: AppSection) => {
    navigateTo(SECTION_PATH[section]);
  };

  return (
    <AppShell
      activeSection="review"
      projectName={projectTitle}
      onNavigate={go}
      onOpenTasks={() => dispatch('tasks')}
      onOpenMaterials={() => dispatch('materials')}
      onOpenSettings={() => dispatch('settings')}
    >
      <div className="flex flex-col gap-4 px-6 py-5" data-review>
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="font-title text-title-section text-ink">复盘</h1>
            <p className="max-w-[62ch] text-caption text-ink-muted">
              每一次交付的投放结果与 AI 成本;所有数字都来自本机真实报表,没有数据就显示 —。
            </p>
          </div>
          <Button variant="secondary" onClick={reload} aria-label="刷新复盘数据">
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            刷新
          </Button>
        </header>

        {error ? (
          <Card className="px-5 py-4">
            <p className="text-caption text-danger" role="alert">{error}</p>
          </Card>
        ) : null}

        {loading && !review && !error ? (
          <Card className="px-5 py-8" aria-busy="true" aria-label="正在读取复盘数据">
            <p className="text-caption text-ink-muted">正在读取投放报表与 AI 成本…</p>
          </Card>
        ) : null}

        {review ? (
          <>
            <StateNotice review={review} />

            <Card className="flex flex-col gap-4 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <h2 className="font-title text-title-sm text-ink">本次交付</h2>
                  <p className="text-micro text-ink-muted">
                    {manifest
                      ? `草稿「${manifest.draftName}」· 交付于 ${formatExportedAt(manifest.exportedAt)}`
                      : '这部作品还没有成功的交付记录,投放数据无法关联到具体交付。'}
                  </p>
                </div>
                {manifest ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="neutral">{manifest.mode === 'draft' ? '剪映草稿' : manifest.mode === 'mp4' ? '成片 MP4' : '草稿 + MP4'}</Badge>
                    <Badge variant="success">{manifest.combos} 条组合</Badge>
                  </div>
                ) : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <KpiTile label="交付条数" value={formatKpi(review.kpis.deliveredCombos)} unit="条" hint="来自交付记录" />
                <KpiTile label="投放消耗" value={formatKpi(review.kpis.spend, '元')} hint="精确同名投放行合计" />
                <KpiTile label="点击率" value={formatKpi(review.kpis.ctr, '%')} hint={review.kpis.ctrFormula} />
                <KpiTile label="转化数" value={formatKpi(review.kpis.conversions)} unit="次" hint="精确同名投放行合计" />
                <KpiTile label="AI 成本" value={formatKpi(review.kpis.aiCost, '元')} hint="本机 LLM 记账,本工程累计" />
                <KpiTile
                  label="数据覆盖"
                  value={`${review.coverage.matchedRows} / ${review.coverage.perfRows}`}
                  unit="行"
                  hint={`报表 ${review.coverage.perfRows} 行,计入 ${review.coverage.matchedRows} 行`}
                />
              </div>
              <dl className="grid gap-2 border-t border-paper-muted pt-3 text-micro text-ink-muted sm:grid-cols-3">
                <div className="flex gap-2">
                  <dt>报表来源：</dt>
                  <dd className="text-ink-secondary">{review.platform || '—'}</dd>
                </div>
                <div className="flex gap-2">
                  <dt>报表导入：</dt>
                  <dd className="lumen-numeric text-ink-secondary">{formatExportedAt(review.importedAt)}</dd>
                </div>
                <div className="flex gap-2">
                  <dt>交付时间：</dt>
                  <dd className="lumen-numeric text-ink-secondary">{formatExportedAt(review.manifestExportedAt)}</dd>
                </div>
              </dl>
            </Card>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="flex flex-col gap-3 px-5 py-4">
                <div className="flex flex-col gap-1">
                  <h2 className="font-title text-title-sm text-ink">钩子投放排行</h2>
                  <p className="text-micro text-ink-muted">
                    只列本次交付实际用到的候选点。投放数据只到整条成片粒度,单点消耗没有来源,不拆分、不估算;
                    组合评分是模型自评(非校准),不是投放表现。
                  </p>
                </div>
                {ranking.length === 0 ? (
                  <EmptyState
                    icon={<ClipboardCheck size={28} strokeWidth={1.75} />}
                    title={
                      !manifest
                        ? '还没有可排行的交付'
                        : !review.determinate
                          ? '投放数据未能精确关联,不给排行'
                          : '交付记录里没有候选点信息'
                    }
                    description="完成一次交付后,复盘会按这次交付真正用到的候选点给出排行。"
                    className="min-h-32"
                  />
                ) : (
                  <ul className="flex flex-col divide-y divide-paper-muted" aria-label="钩子投放排行">
                    {ranking.map((item) => (
                      <li key={item.pointId} className="flex flex-wrap items-center justify-between gap-2 py-2" data-rank-item={item.pointId}>
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="lumen-numeric text-caption text-ink-secondary">{item.pointId}</span>
                          <Badge variant="neutral">{item.hookType}</Badge>
                        </div>
                        <div className="flex items-center gap-4 text-micro text-ink-muted">
                          <span>投放消耗 {formatKpi(item.spend, '元')}</span>
                          <span>自评分 {formatKpi(item.score)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="flex flex-col gap-3 px-5 py-4">
                <div className="flex flex-col gap-1">
                  <h2 className="font-title text-title-sm text-ink">报表里没算进 KPI 的投放行</h2>
                  <p className="text-micro text-ink-muted">
                    名字与本次交付草稿不完全相同(包含、相似都不算),或与另一行完全相同而判为重复导出;这些行原样列出,不参与合计。
                  </p>
                </div>
                {review.unmatched.length === 0 ? (
                  <EmptyState
                    icon={<BarChart3 size={28} strokeWidth={1.75} />}
                    title="没有未关联的投放行"
                    description={review.coverage.perfRows === 0 ? '还没有导入投放报表。' : '报表里的每一行都与本次交付草稿精确对应。'}
                    className="min-h-32"
                  />
                ) : (
                  <ul className="flex max-h-72 flex-col divide-y divide-paper-muted overflow-y-auto" aria-label="未计入 KPI 的投放行">
                    {review.unmatched.map((row, index) => (
                      <li key={`${row.name}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span className="min-w-0 truncate text-caption text-ink-secondary">{row.name}</span>
                        <span className="lumen-numeric text-micro text-ink-muted">
                          消耗 {formatKpi(row.spend, '元')} · CTR {formatKpi(row.ctr, '%')} · 转化 {formatKpi(row.conversions)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <p className="text-caption text-ink-muted">
                投放数据来自本机导入的平台报表;AI 成本来自本机记账。两者都不出网。
              </p>
              <Button variant="ghost" onClick={() => go('selection')}>回到选片台</Button>
            </Card>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}

function dispatch(panel: 'tasks' | 'materials' | 'settings'): void {
  window.dispatchEvent(new CustomEvent(`muxi:open-${panel}`));
}