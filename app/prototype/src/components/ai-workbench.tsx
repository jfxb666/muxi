import { useEffect, useState } from 'react';
import {
  Sparkles,
  X,
  Plus,
  Trash2,
  RefreshCw,
  Save,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { useAiStore } from '../stores/ai.store';
import { navigateTo } from '../core/navigation';
import { fmtMMSS } from '../utils/cut-mapping';
import { EmptyState } from './ui/empty-state';
import type { AiPoint } from '../desktop/bridge';

/** ms → mm:ss（复用剪辑页时间码口径） */
const tc = (ms: number): string => fmtMMSS(ms / 1000);

/**
 * AI 工作台抽屉：标记点全部来自 store（桌面桥接 aiAnalyze / getAiPoints / setAiPoints /
 * comboEstimate）。无真实数据时显示空态，不造任何演示点；浏览器直开（无桌面桥）降级为空态。
 */
export function AiWorkbench() {
  const open = useAiStore((s) => s.open);
  const setOpen = useAiStore((s) => s.setOpen);
  const points = useAiStore((s) => s.points);
  const loading = useAiStore((s) => s.loading);
  const analyzing = useAiStore((s) => s.analyzing);
  const saving = useAiStore((s) => s.saving);
  const error = useAiStore((s) => s.error);
  const estimate = useAiStore((s) => s.estimate);
  const used = useAiStore((s) => s.used);
  const cacheHit = useAiStore((s) => s.cacheHit);
  const reason = useAiStore((s) => s.reason);
  const warnings = useAiStore((s) => s.warnings);
  const statusText = useAiStore((s) => s.statusText);
  const analyze = useAiStore((s) => s.analyze);
  const refresh = useAiStore((s) => s.refresh);
  const persist = useAiStore((s) => s.persist);
  const clearError = useAiStore((s) => s.clearError);

  const [selectedId, setSelectedId] = useState<string | null>(null);

  // 每次打开抽屉时读取主进程落盘的标记点与组合预估
  useEffect(() => {
    if (open) void useAiStore.getState().refresh();
  }, [open]);

  if (!open) return null;

  const highlights = points.filter((p) => p.type === 'highlight');
  const hooks = points.filter((p) => p.type === 'hook');
  const sorted = [...points].sort((a, b) => a.start_ms - b.start_ms);
  const q = (n: number | undefined): number | string => (n === undefined ? '—' : n);

  return (
    <div className="fixed inset-0 z-40">
      {/* 遮罩 200ms 淡入 */}
      <div
        className="absolute inset-0 bg-surface-base/55 u-overlay-in"
        onClick={() => setOpen(false)}
      />

      <aside className="absolute right-0 top-0 bottom-0 w-[480px] max-w-[92vw] bg-surface-raised border-l border-border-strong shadow-2xl u-drawer-in flex flex-col">
        <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
          <span className="text-body font-semibold text-text-primary flex items-center gap-micro">
            <Sparkles className="w-4 h-4 text-brand-primary" />
            AI 工作台
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="u-focus w-6 h-6 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
            aria-label="关闭 AI 工作台"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-snug flex flex-col gap-snug">
          {/* 识别入口 + 如实状态 */}
          <div className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-tight">
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void analyze()}
              className="ui-btn ui-btn--primary w-full u-press"
            >
              {analyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {analyzing ? '识别中…' : 'AI 识别高光 · 钩子 · 旁白'}
            </button>
            {analyzing && (
              <span className="text-micro text-text-muted leading-relaxed">
                {statusText || '正在调用本地模型，读取台词表并生成标记点…'}
              </span>
            )}
            {!analyzing && reason && (
              <span className="text-micro text-text-secondary leading-relaxed">
                {used ? '已使用 LLM' : '未使用 LLM，已回退规则候选'} ·{' '}
                {cacheHit ? '命中缓存' : '未命中缓存'} · {reason}
              </span>
            )}
            {warnings.length > 0 && (
              <ul className="flex flex-col gap-micro text-micro text-status-warning">
                {warnings.map((w, i) => (
                  <li key={i}>— {w}</li>
                ))}
              </ul>
            )}
          </div>

          {/* 错误反馈（带可执行下一步） */}
          {error && (
            <div className="bg-status-error/10 border border-status-error/30 rounded-md px-snug py-tight flex items-start gap-tight text-caption text-status-error">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-micro" />
              <span className="flex-1 leading-relaxed break-all">{error}</span>
              <button
                type="button"
                onClick={clearError}
                className="w-4 h-4 rounded-sm flex items-center justify-center shrink-0 hover:opacity-70"
                aria-label="关闭错误提示"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 统计条 */}
          <div className="bg-surface-base border border-border-subtle rounded-md px-snug py-tight flex flex-col gap-micro">
            <div className="flex flex-wrap items-center gap-x-tight gap-y-micro text-caption text-text-secondary">
              <span>高光 <b className="text-text-primary u-num">{highlights.length}</b></span>
              <span className="text-border-strong">·</span>
              <span>钩子 <b className="text-text-primary u-num">{hooks.length}</b></span>
              <span className="text-border-strong">·</span>
              <span>共 <b className="text-text-primary u-num">{points.length}</b> 条</span>
              <span className="text-border-strong">·</span>
              <span>前段配额 <b className="text-text-primary u-num">{q(estimate?.headQuota)}</b> / 其余 <b className="text-text-primary u-num">{q(estimate?.tailQuota)}</b></span>
            </div>
            {estimate && estimate.warnings.length > 0 && (
              <ul className="flex flex-col gap-micro text-micro text-status-warning">
                {estimate.warnings.map((w, i) => (
                  <li key={i}>— {w}</li>
                ))}
              </ul>
            )}
          </div>

          {/* 主体：加载 / 空态 / 时间线 + 列表 */}
          {loading && points.length === 0 ? (
            <div className="text-micro text-text-muted py-snug text-center">正在读取标记点…</div>
          ) : points.length === 0 ? (
            <EmptyState
              icon={<Sparkles className="w-5 h-5 text-brand-primary" />}
              title="尚未生成标记点"
              description="请先在『理解』步骤运行分析，再点击上方「AI 识别」。浏览器直开无法读取本机标记点，请在桌面应用内操作。"
              action={
                <button
                  type="button"
                  className="ui-btn ui-btn--secondary"
                  onClick={() => {
                    setOpen(false);
                    navigateTo('understand');
                  }}
                >
                  去『理解』步骤运行分析
                </button>
              }
            />
          ) : (
            <>
              <Timeline points={sorted} selectedId={selectedId} onSelect={setSelectedId} />
              <div className="flex flex-col gap-snug">
                {sorted.map((point) => (
                  <PointCard
                    key={point.point_id}
                    point={point}
                    selected={point.point_id === selectedId}
                    onSelect={setSelectedId}
                  />
                ))}
              </div>
            </>
          )}

          {/* 手动新增（无标记点时也可用） */}
          <AddPointRow />
        </div>

        <footer className="px-base py-snug border-t border-border-subtle flex items-center gap-snug shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={() => void persist()}
            className="ui-btn ui-btn--primary u-press"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            保存标记
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void refresh()}
            className="ui-btn ui-btn--secondary u-press"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            刷新
          </button>
          <span className="text-micro text-text-muted flex-1 truncate text-right">
            {saving ? '正在保存…' : statusText || '标记点保存在本机工程目录，保存后可被组合器读取'}
          </span>
        </footer>
      </aside>
    </div>
  );
}

/** 简易时间线：按 start_ms 比例铺点，高光橙 / 钩子灰，点可点击选中 */
function Timeline({
  points,
  selectedId,
  onSelect,
}: {
  points: AiPoint[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const starts = points.map((p) => p.start_ms);
  const min = Math.min(...starts);
  const max = Math.max(...starts);
  const span = max - min || 1;

  return (
    <div className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-tight">
      <div className="flex items-center justify-between text-micro text-text-muted">
        <span>时间轴</span>
        <span className="u-num">{tc(min)} – {tc(max)}</span>
      </div>
      <div className="relative h-6">
        <div className="absolute left-0 right-0 top-1/2 h-px bg-border-subtle" aria-hidden="true" />
        {points.map((p) => {
          const pct = Math.min(98, Math.max(2, ((p.start_ms - min) / span) * 100));
          const isSel = p.point_id === selectedId;
          return (
            <button
              key={p.point_id}
              type="button"
              onClick={() => onSelect(p.point_id)}
              title={`${p.type === 'highlight' ? '高光' : '钩子'} · ${tc(p.start_ms)} · ${p.description}`}
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full u-press ${
                p.type === 'highlight' ? 'bg-brand-primary' : 'text-text-secondary bg-current'
              } ${isSel ? 'ring-2 ring-brand-primary ring-offset-2 ring-offset-surface-base' : ''}`}
              style={{ left: `${pct}%` }}
            />
          );
        })}
      </div>
      <div className="flex items-center justify-between text-micro text-text-muted u-num">
        <span>{tc(min)}</span>
        <span>{tc((min + max) / 2)}</span>
        <span>{tc(max)}</span>
      </div>
    </div>
  );
}

/** 单条标记点：时间码 / 集号 / 类型 / 描述 / 旁白编辑 / 删除 */
function PointCard({
  point,
  selected,
  onSelect,
}: {
  point: AiPoint;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const cycleNarration = useAiStore((s) => s.cycleNarration);
  const editNarration = useAiStore((s) => s.editNarration);
  const removePoint = useAiStore((s) => s.removePoint);
  const candidates = point.narration_candidates ?? [];
  const [draft, setDraft] = useState(point.assigned_narration ?? '');
  const [saved, setSaved] = useState(false);

  // 轮换旁白 / 外部刷新后，编辑框同步到最新选中句
  useEffect(() => {
    setDraft(point.assigned_narration ?? '');
    setSaved(false);
  }, [point.assigned_narration]);

  const curIndex = candidates.indexOf(point.assigned_narration ?? '');
  const cycleLabel =
    candidates.length === 0
      ? '无候选句'
      : curIndex >= 0
        ? `换一句 ${curIndex + 1}/${candidates.length}`
        : '换一句';

  return (
    <div
      onClick={() => onSelect(point.point_id)}
      className={`rounded-md border p-snug flex flex-col gap-tight cursor-pointer transition-colors ${
        selected
          ? 'border-brand-primary bg-surface-elevated'
          : 'border-border-subtle bg-surface-base'
      }`}
    >
      <div className="flex items-center gap-tight flex-wrap">
        <span className="text-caption font-mono u-num text-text-primary">{tc(point.start_ms)}</span>
        <span className="text-micro text-text-muted">第 {point.episode} 集</span>
        <span
          className={`text-micro px-micro py-micro rounded-sm border ${
            point.type === 'highlight'
              ? 'text-brand-primary border-brand-primary/40 bg-brand-primary/10'
              : 'text-text-secondary border-border-subtle bg-surface-elevated'
          }`}
        >
          {point.type === 'highlight' ? '高光' : '钩子'}
        </span>
        {point.source === 'manual' && (
          <span className="text-micro text-text-muted">手动</span>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            removePoint(point.point_id);
          }}
          className="ml-auto u-press flex items-center gap-micro text-micro text-text-muted hover:text-status-error transition-colors"
          title="删除该标记点"
        >
          <Trash2 className="w-3.5 h-3.5" />
          删除
        </button>
      </div>

      <p className="text-caption text-text-secondary leading-relaxed">
        {point.description || '（无描述）'}
      </p>
      {(point.end_point_reason || point.hook_type) && (
        <p className="text-micro text-text-muted leading-relaxed">
          {point.end_point_reason ? `收尾：${point.end_point_reason}` : ''}
          {point.end_point_reason && point.hook_type ? ' · ' : ''}
          {point.hook_type ? `钩子类型：${point.hook_type}` : ''}
        </p>
      )}

      <div className="flex flex-col gap-micro border-t border-border-subtle pt-tight">
        <span className="text-micro text-text-muted">旁白</span>
        {point.assigned_narration && (
          <div className="text-caption text-text-primary bg-brand-primary/10 border border-brand-primary/30 rounded-sm px-snug py-tight leading-relaxed">
            {point.assigned_narration}
          </div>
        )}
        <button
          type="button"
          disabled={candidates.length === 0}
          onClick={(e) => {
            e.stopPropagation();
            cycleNarration(point.point_id);
          }}
          className="ui-btn ui-btn--secondary self-start u-press"
          title={candidates.length === 0 ? '该点没有候选旁白句' : '在候选句里轮换'}
        >
          {cycleLabel}
        </button>
        <textarea
          className="ui-field"
          rows={2}
          value={draft}
          placeholder="编辑旁白文案"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            setDraft(e.target.value);
            setSaved(false);
          }}
        />
        <div className="flex items-center gap-tight flex-wrap">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              editNarration(point.point_id, draft);
              setSaved(true);
            }}
            className="ui-btn ui-btn--primary u-press"
          >
            保存修改
          </button>
          {saved && (
            <span className="text-micro text-status-success">已更新，记得点底部「保存标记」落盘</span>
          )}
        </div>
      </div>
    </div>
  );
}

/** 手动新增：一行输入时间码 + 描述 + 类型，不新开页面 */
function AddPointRow() {
  const addPoint = useAiStore((s) => s.addPoint);
  const [time, setTime] = useState('');
  const [desc, setDesc] = useState('');
  const [type, setType] = useState<'highlight' | 'hook'>('highlight');
  const [err, setErr] = useState('');

  const parseTimecode = (text: string): number | null => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
    if (!m) return null;
    return (Number(m[1]) * 60 + Number(m[2])) * 1000;
  };

  const submit = () => {
    const startMs = parseTimecode(time);
    if (startMs === null) {
      setErr('时间码格式应为 mm:ss，例如 01:23');
      return;
    }
    if (!desc.trim()) {
      setErr('请填写描述');
      return;
    }
    const point: AiPoint = {
      point_id: `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      episode: 1,
      sub_index: 0,
      start_ms: startMs,
      end_ms: startMs + 4000,
      type,
      score: 0,
      description: desc.trim(),
      tag: type === 'highlight' ? '高光' : '钩子',
      source: 'manual',
    };
    addPoint(point);
    setTime('');
    setDesc('');
    setErr('');
  };

  return (
    <div className="bg-surface-base border border-border-subtle rounded-md p-snug flex flex-col gap-tight">
      <div className="flex items-center justify-between gap-tight">
        <span className="text-caption font-semibold text-text-secondary">手动新增标记点</span>
        <div className="ui-segment">
          <button type="button" aria-pressed={type === 'highlight'} onClick={() => setType('highlight')}>
            高光
          </button>
          <button type="button" aria-pressed={type === 'hook'} onClick={() => setType('hook')}>
            钩子
          </button>
        </div>
      </div>
      <div className="flex items-center gap-tight">
        <input
          className="ui-field font-mono w-24 shrink-0"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          placeholder="mm:ss"
          aria-label="时间码"
        />
        <input
          className="ui-field flex-1 min-w-0"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="描述，例如：真相将揭"
          aria-label="描述"
        />
        <button type="button" onClick={submit} className="ui-btn ui-btn--secondary shrink-0 u-press">
          <Plus className="w-3.5 h-3.5" />
          新增
        </button>
      </div>
      {err && <span className="text-micro text-status-error">{err}</span>}
      <span className="text-micro text-text-muted leading-relaxed">
        时间码按 mm:ss 填写。新增后可在上方列表中编辑旁白，最后点底部「保存标记」落盘。
      </span>
    </div>
  );
}
