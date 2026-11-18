import { useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import type { ComboItem, ProjectConfigResponse, ProjectParamSchemaItem } from '../../desktop/bridge';
import { useSelectionStore } from '../../stores/selection.store';
import { Badge, Button, Card, EmptyState, Field, Input, Select, Textarea, cx } from '../lumen/ui';
import { CLEAR_STYLE_PRESET, STYLE_PRESETS, activePresetId, applyPreset, type StyleAspectPatch } from '../../utils/style-presets';
import { advancedGroups, type ComboSort, type EndTypeFilter } from '../../utils/selection-compose';
import { ComboPlayer } from './combo-player';

/** 风格补丁是结构化对象,提交前摊平为参数键值对 */
const stylePatch = (patch: StyleAspectPatch): Record<string, unknown> => ({ ...patch });

const seconds = (ms: number): string => `${Math.round(ms / 1000)} 秒`;

/** schema 缺失时如实提示,不臆造范围/默认值 */
function MissingParam({ name }: { name: string }) {
  return <span className="text-micro text-warning">{name} 不在当前工程 schema</span>;
}

/** schema 项 → 受控控件;类型不认识的项如实提示,不猜控件 */
function SchemaControl({
  item,
  id,
  value,
  onChange,
}: {
  item: ProjectParamSchemaItem | undefined;
  id: string;
  value: unknown;
  onChange: (next: unknown) => void;
}) {
  if (!item) return null;
  if (item.type === 'boolean') {
    return (
      <label className="flex min-h-11 items-center gap-2 text-body text-ink" htmlFor={id}>
        <input id={id} type="checkbox" className="h-4 w-4" checked={Boolean(value)} onChange={(event) => onChange(event.target.checked)} />
        <span>{item.label}</span>
      </label>
    );
  }
  if (item.type === 'enum') {
    return (
      <Select id={id} value={String(value ?? '')} onChange={(event) => onChange(event.target.value)}>
        {(item.options ?? []).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    );
  }
  if (item.type === 'number') {
    return (
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="number"
          min={item.min}
          max={item.max}
          step={item.step}
          value={Number.isFinite(Number(value)) ? Number(value) : ''}
          onChange={(event) => onChange(event.target.value === '' ? '' : Number(event.target.value))}
        />
        {item.unit ? <span className="text-micro text-ink-muted">{item.unit}</span> : null}
      </div>
    );
  }
  if (item.type === 'string') {
    return <Input id={id} value={String(value ?? '')} onChange={(event) => onChange(event.target.value)} />;
  }
  return <span className="text-micro text-ink-muted">该类型暂不支持编辑,保留工程原值</span>;
}

export interface ComposePanelProps {
  config: ProjectConfigResponse | null;
  configError: string | null;
  onRetryConfig: () => void;
  onSaveConfig: (patch: Record<string, unknown>) => Promise<boolean>;
  estimating: boolean;
  onReestimate: () => void;
}

export function ComposePanel({ config, configError, onRetryConfig, onSaveConfig, estimating, onReestimate }: ComposePanelProps) {
  const points = useSelectionStore((state) => state.points);
  const decisions = useSelectionStore((state) => state.decisions);
  const paramOverrides = useSelectionStore((state) => state.paramOverrides);
  const estimate = useSelectionStore((state) => state.estimate);
  const selection = useSelectionStore((state) => state.selection);
  const order = useSelectionStore((state) => state.order);
  const prefs = useSelectionStore((state) => state.composePrefs);
  const pickedAll = useSelectionStore((state) => state.pickedAll);
  const updateProject = useSelectionStore((state) => state.updateProject);
  const toggleCombo = useSelectionStore((state) => state.toggleCombo);
  const pickAllCombos = useSelectionStore((state) => state.pickAllCombos);
  const clearComboSelection = useSelectionStore((state) => state.clearComboSelection);
  const applyStartEngineToCombos = useSelectionStore((state) => state.applyStartEngineToCombos);
  const moveComboOrder = useSelectionStore((state) => state.moveComboOrder);
  const setComposePrefs = useSelectionStore((state) => state.setComposePrefs);
  const setSelection = useSelectionStore((state) => state.setSelection);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [styleOpen, setStyleOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [previewNo, setPreviewNo] = useState<number | null>(null);

  const schema = config?.schema ?? [];
  const schemaMap = useMemo(() => new Map(schema.map((item) => [item.key, item])), [schema]);
  const groups = useMemo(() => advancedGroups(schema), [schema]);
  const acceptedCount = useMemo(() => points.filter((point) => decisions[point.point_id] === 'accepted').length, [points, decisions]);

  if (configError) {
    return <EmptyState title="工程参数读取失败" description={configError} action={<Button onClick={onRetryConfig}>重新读取参数</Button>} />;
  }
  if (!config) {
    return <EmptyState title="正在读取工程参数" description="参数来自工程 schema,不显示占位数值。" />;
  }

  const realConfig = config.config;
  const valueOf = (key: string): unknown => (key in paramOverrides ? paramOverrides[key] : realConfig[key]);
  const stage = (patch: Record<string, unknown>) => updateProject({ paramOverrides: { ...paramOverrides, ...patch } });
  const overridesCount = Object.keys(paramOverrides).length;

  /** 保存成功才清未保存改动;失败保留改动并说明预估仍按改动值算 */
  const commit = async (patch: Record<string, unknown>, label: string) => {
    const ok = await onSaveConfig(patch);
    setSaveError(ok ? null : `${label}保存失败,参数未写回工程;当前预估仍按改动值计算。`);
    if (ok) updateProject({ paramOverrides: {} });
  };
  const saveStaged = (keys: string[], label: string) => {
    const patch: Record<string, unknown> = {};
    for (const key of keys) patch[key] = valueOf(key);
    return commit(patch, label);
  };

  const activeStyle = activePresetId(valueOf('customHighlightAspects'), valueOf('customHookAspects'));
  const rows = estimate?.combos ?? [];
  const ordered = order.map((no) => rows.find((row) => row.no === no)).filter((row): row is ComboItem => Boolean(row));
  const text = search.trim().toLowerCase();
  const visible = text
    ? ordered.filter((row) => [row.no, row.startEpisode, row.endEpisode, row.narration ?? ''].join(' ').toLowerCase().includes(text))
    : ordered;
  const previewCombo = previewNo === null ? null : rows.find((row) => row.no === previewNo) ?? null;

  /** 拖拽换位:按目标位置重排 order,勾选集合同步截取 */
  const dropAt = (from: number, index: number) => {
    if (from === rows[index]?.no) return;
    const next = [...order];
    const fromIndex = next.indexOf(from);
    if (fromIndex < 0) return;
    next.splice(fromIndex, 1);
    next.splice(index, 0, from);
    setSelection(next.filter((no) => selection.includes(no)), next.filter((no) => selection.includes(no)));
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="flex min-w-0 flex-col gap-4" aria-label="组合参数">
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="font-title text-title-sm text-ink">内容风格</h2>
          <Button variant="ghost" className="justify-start" onClick={() => setStyleOpen((open) => !open)} aria-expanded={styleOpen}>
            {styleOpen ? '收起预设' : `选择预设(${STYLE_PRESETS.length} 套)`}
          </Button>
          {styleOpen ? (
            <div className="flex flex-col gap-2" role="group" aria-label="风格预设">
              {STYLE_PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  variant={activeStyle === preset.id ? 'primary' : 'secondary'}
                  className="justify-start"
                  aria-pressed={activeStyle === preset.id}
                  onClick={() => void commit(stylePatch(applyPreset(preset)), `风格预设「${preset.name}」`)}
                >
                  {preset.name}
                </Button>
              ))}
              <Button variant="ghost" onClick={() => void commit(stylePatch(CLEAR_STYLE_PRESET), '清空风格')}>
                清空风格,改用手填
              </Button>
            </div>
          ) : null}
          <Field label="高光偏好" htmlFor="compose-highlight" hint={schemaMap.get('customHighlightAspects')?.hint}>
            {schemaMap.get('customHighlightAspects') ? (
              <Textarea
                id="compose-highlight"
                value={String(valueOf('customHighlightAspects') ?? '')}
                onChange={(event) => stage({ customHighlightAspects: event.target.value })}
              />
            ) : (
              <MissingParam name="customHighlightAspects" />
            )}
          </Field>
          <Field label="钩子偏好" htmlFor="compose-hook" hint={schemaMap.get('customHookAspects')?.hint}>
            {schemaMap.get('customHookAspects') ? (
              <Textarea
                id="compose-hook"
                value={String(valueOf('customHookAspects') ?? '')}
                onChange={(event) => stage({ customHookAspects: event.target.value })}
              />
            ) : (
              <MissingParam name="customHookAspects" />
            )}
          </Field>
          <Button variant="secondary" onClick={() => void saveStaged(['customHighlightAspects', 'customHookAspects'], '内容风格')}>
            保存内容风格
          </Button>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <h2 className="font-title text-title-sm text-ink">单条时长</h2>
          <div className="grid grid-cols-2 gap-2">
            <Field label={schemaMap.get('minTotal')?.label ?? '最短(秒)'} htmlFor="compose-min">
              <SchemaControl item={schemaMap.get('minTotal')} id="compose-min" value={valueOf('minTotal')} onChange={(next) => stage({ minTotal: next })} />
            </Field>
            <Field label={schemaMap.get('maxTotal')?.label ?? '最长(秒)'} htmlFor="compose-max">
              <SchemaControl item={schemaMap.get('maxTotal')} id="compose-max" value={valueOf('maxTotal')} onChange={(next) => stage({ maxTotal: next })} />
            </Field>
          </div>

          <h2 className="font-title text-title-sm text-ink">出片条数</h2>
          <Field label={schemaMap.get('quantityMode')?.label ?? '生成数量'} htmlFor="compose-qty-mode">
            <SchemaControl item={schemaMap.get('quantityMode')} id="compose-qty-mode" value={valueOf('quantityMode')} onChange={(next) => stage({ quantityMode: next })} />
          </Field>
          <Field label={schemaMap.get('customQuantity')?.label ?? '指定条数'} htmlFor="compose-qty">
            <SchemaControl item={schemaMap.get('customQuantity')} id="compose-qty" value={valueOf('customQuantity')} onChange={(next) => stage({ customQuantity: next })} />
          </Field>

          <h2 className="font-title text-title-sm text-ink">开场方式</h2>
          <Field label={schemaMap.get('headRangeEpisodes')?.label ?? '前 N 集范围'} htmlFor="compose-head-range" hint={schemaMap.get('headRangeEpisodes')?.hint}>
            <SchemaControl item={schemaMap.get('headRangeEpisodes')} id="compose-head-range" value={valueOf('headRangeEpisodes')} onChange={(next) => stage({ headRangeEpisodes: next })} />
          </Field>
          <Field label={schemaMap.get('openPerHead')?.label ?? '每个开头产出'} htmlFor="compose-open-per-head">
            <SchemaControl item={schemaMap.get('openPerHead')} id="compose-open-per-head" value={valueOf('openPerHead')} onChange={(next) => stage({ openPerHead: next })} />
          </Field>

          <h2 className="font-title text-title-sm text-ink">去重</h2>
          <Field label="规避相似" htmlFor="compose-avoid" hint={schemaMap.get('avoidSimilar')?.hint}>
            <SchemaControl item={schemaMap.get('avoidSimilar')} id="compose-avoid" value={valueOf('avoidSimilar')} onChange={(next) => stage({ avoidSimilar: next })} />
          </Field>

          <h2 className="font-title text-title-sm text-ink">黄金3秒</h2>
          <Field label="黄金3秒重剪" htmlFor="compose-golden" hint={schemaMap.get('goldenCut')?.hint}>
            <SchemaControl item={schemaMap.get('goldenCut')} id="compose-golden" value={valueOf('goldenCut')} onChange={(next) => stage({ goldenCut: next })} />
          </Field>

          <Button
            variant="secondary"
            onClick={() =>
              void saveStaged(
                ['minTotal', 'maxTotal', 'quantityMode', 'customQuantity', 'headRangeEpisodes', 'openPerHead', 'avoidSimilar', 'goldenCut'],
                '常用参数',
              )
            }
          >
            保存常用参数
          </Button>
        </Card>

        <Card className="flex flex-col gap-2 p-4">
          <Button variant="ghost" className="justify-start" onClick={() => setAdvancedOpen((open) => !open)} aria-expanded={advancedOpen}>
            高级参数({groups.reduce((total, group) => total + group.items.length, 0)} 项)
          </Button>
          {advancedOpen
            ? groups.map((group) => {
                const open = openGroups[group.title] ?? false;
                return (
                  <div key={group.title} className="flex flex-col gap-1">
                    <Button variant="ghost" className="justify-start" onClick={() => setOpenGroups((prev) => ({ ...prev, [group.title]: !open }))} aria-expanded={open}>
                      {group.title}({group.items.length})
                    </Button>
                    {open
                      ? group.items.map((item) => (
                          <Field key={item.key} label={item.label} htmlFor={`adv-${item.key}`} hint={item.hint} error={item.risk}>
                            <SchemaControl item={item} id={`adv-${item.key}`} value={valueOf(item.key)} onChange={(next) => stage({ [item.key]: next })} />
                          </Field>
                        ))
                      : null}
                  </div>
                );
              })
            : null}
          {overridesCount > 0 ? (
            <>
              <p className="text-micro text-warning">
                有 {overridesCount} 项改动未保存:预估按改动值计算,保存后才写回工程。
              </p>
              <Button onClick={() => void commit({ ...paramOverrides }, '全部改动')}>保存全部改动({overridesCount})</Button>
            </>
          ) : null}
          {saveError ? (
            <p role="alert" className="text-micro text-danger">
              {saveError}
            </p>
          ) : null}
        </Card>
      </aside>

      <section className="flex min-w-0 flex-col gap-3" aria-label="组合网格">
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-title text-title-sm text-ink">组合网格</h2>
            <p className="text-caption text-ink-secondary">
              已采纳 {acceptedCount} 个候选
              {estimate ? ` · 可用 ${estimate.available ?? 0} 条` : estimating ? ' · 预估中' : ' · 尚无预估'}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="结尾状态" htmlFor="compose-endtype">
              <Select id="compose-endtype" value={prefs.endType} onChange={(event) => setComposePrefs({ endType: event.target.value as EndTypeFilter })}>
                <option value="all">全部结尾</option>
                <option value="hook">悬念收尾</option>
                <option value="highlight">原片收尾</option>
              </Select>
            </Field>
            <Field label="排序" htmlFor="compose-sort">
              <Select id="compose-sort" value={prefs.sort} onChange={(event) => setComposePrefs({ sort: event.target.value as ComboSort })}>
                <option value="source">可用序</option>
                <option value="score">钩子评分</option>
                <option value="duration">单条时长</option>
              </Select>
            </Field>
            <Field label="搜索" htmlFor="compose-search">
              <Input id="compose-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="集号/旁白/序号" />
            </Field>
            <Button onClick={() => applyStartEngineToCombos('smart')} disabled={rows.length === 0}>
              智能挑 10
            </Button>
            <Button onClick={() => (pickedAll ? clearComboSelection() : pickAllCombos())} disabled={rows.length === 0}>
              {pickedAll ? '取消全选' : '全选'}
            </Button>
            <Button variant="ghost" onClick={clearComboSelection} disabled={selection.length === 0}>
              清空
            </Button>
            <Button variant="ghost" onClick={onReestimate} disabled={estimating}>
              立即预估
            </Button>
          </div>
          {estimate?.warnings?.length ? (
            <ul className="flex flex-col gap-1 text-micro text-warning">
              {estimate.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          {rows.length === 0 ? (
            <EmptyState
              title={acceptedCount === 0 ? '还没有已采纳候选' : '当前参数无可用组合'}
              description={
                acceptedCount === 0
                  ? '组合只用候选池里已采纳的高光与钩子;先回去采纳几条再来。'
                  : '上方警告说明了卡在哪一步;放宽时长、提高每个开头产出后再预估。'
              }
            />
          ) : (
            <ol className="flex flex-col gap-2">
              {visible.map((row, index) => (
                <li
                  key={row.no}
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(row.no));
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    const from = Number(event.dataTransfer.getData('text/plain'));
                    if (Number.isFinite(from)) dropAt(from, index);
                  }}
                  className={cx(
                    'flex flex-wrap items-center gap-3 rounded-md border px-3 py-2',
                    selection.includes(row.no) ? 'border-seal bg-seal-soft' : 'border-paper-border bg-paper',
                  )}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={selection.includes(row.no)}
                    onChange={() => toggleCombo(row.no)}
                    aria-label={`选择组合 ${row.no}`}
                  />
                  <span className="lumen-numeric w-10 text-caption text-ink-muted">#{row.no}</span>
                  <span className="min-w-0 flex-1 truncate text-caption text-ink">
                    第 {row.startEpisode}–{row.endEpisode} 集 · {seconds(row.endMs - row.startMs)}
                  </span>
                  <Badge variant={row.endType === 'hook' ? 'info' : 'neutral'}>{row.endType === 'hook' ? '悬念收尾' : '原片收尾'}</Badge>
                  {Number.isFinite(row.endHookScoreWeighted) ? (
                    <span className="lumen-numeric text-caption text-ink-secondary">{row.endHookScoreWeighted} 分</span>
                  ) : null}
                  <Button variant="ghost" aria-label={`预览组合 ${row.no}`} onClick={() => setPreviewNo(row.no)}>
                    <Play size={18} aria-hidden="true" /> 预览
                  </Button>
                  <Button variant="ghost" aria-label={`上移组合 ${row.no}`} onClick={() => moveComboOrder(order.indexOf(row.no), -1)}>
                    上移
                  </Button>
                  <Button variant="ghost" aria-label={`下移组合 ${row.no}`} onClick={() => moveComboOrder(order.indexOf(row.no), 1)}>
                    下移
                  </Button>
                </li>
              ))}
            </ol>
          )}
          <p className="text-micro text-ink-muted">已选 {selection.length} 条 · 上下顺序即出片顺序 · 勾选与顺序只写本工程</p>
        </Card>
        {previewCombo ? (
          <ComboPlayer combo={previewCombo} onClose={() => setPreviewNo(null)} />
        ) : null}
      </section>
    </div>
  );
}