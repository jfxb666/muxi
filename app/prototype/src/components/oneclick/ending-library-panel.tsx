/**
 * oneclick 工作台·片尾库管理(设置抽屉内挂载):
 * 按目录导入(选目录 → 列文件 → 逐文件 ffprobe 探测)→ 按段数均分预览。
 * 语义对齐六页版片尾库(library.store.ts):整目录导入覆盖旧列表、单文件探测失败不中断、
 * 时长越界(<1s 或 >15s)标黄不阻断、同片尾相邻分配不落同段(round-robin)。
 */
import { FolderOpen, Loader2, Trash2 } from 'lucide-react';
import React from 'react';
import { desktop } from '../../desktop/bridge';
import { useOneclickStore } from '../../stores/oneclick.store';
import { splitEndings, type AssignedEnding } from '../../utils/ending-split';

/** 面板本地的片尾条目:目录导入的真探测产物,一个文件一条 */
interface EndingSlot {
  name: string;
  path: string;
  /** ffprobe 秒数;null = 未探测到(不参与均分) */
  durationSec: number | null;
  /** 展示文本,探测不到给「—」 */
  durationText: string;
  sizeText: string;
  status: 'ready' | 'error';
  error?: string;
}

export function EndingLibraryPanel() {
  const demoId = useOneclickStore((s) => s.demoId);
  const [slots, setSlots] = React.useState<EndingSlot[]>([]);
  const [importing, setImporting] = React.useState('');
  const [segmentCount, setSegmentCount] = React.useState(1);
  const [toast, setToast] = React.useState('');

  React.useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /** 演示集只作交互预览:片尾写操作一律拦截(material-grid 同款口径) */
  const blockDemo = () => {
    if (demoId) {
      setToast('演示数据,不参与片尾管理');
      return true;
    }
    return false;
  };

  const importFromDirectory = async () => {
    if (blockDemo()) return;
    if (!desktop?.pickDirectory || !desktop?.listEpisodes || !desktop?.probeDirectory) {
      setToast('未接桌面壳:目录导入需在桌面端(Electron)里使用');
      return;
    }
    setImporting('正在选择片尾目录…');
    try {
      const picked = await desktop.pickDirectory({ title: '选择片尾素材目录' });
      if (picked.canceled || !picked.path) return;
      const dir = picked.path;

      setImporting('正在列出片尾文件…');
      // adopt:false = 只列文件/只探测,不把该目录采纳为片尾库目录(评审 round1)
      const listed = await desktop.listEpisodes(dir, { adopt: false });
      if (!listed.ok) {
        setToast('目录导入失败:' + (listed.error || '目录不可访问'));
        return;
      }
      if (listed.episodes.length === 0) {
        setToast('该目录没有可导入的视频文件(mp4/mov/mkv/avi/flv/wmv/m4v/ts/mpeg/mpg/webm)');
        return;
      }

      setImporting('正在逐个探测时长…');
      const probed = await desktop.probeDirectory(dir, { adopt: false });
      const episodes = Array.isArray(probed.episodes) ? probed.episodes : [];
      const probes = Array.isArray(probed.probes) ? probed.probes : [];
      // ffprobe 缺失等全局失败:probes 为空且带 error(单文件失败不进这个分支)
      if (episodes.length === 0 && probed.error) {
        setToast('目录导入失败:' + probed.error);
        return;
      }

      // episodes 与 probes 按下标一一对应(probeDirectory 串行探测保证)
      const importedSlots: EndingSlot[] = episodes.map((episode, index) => {
        const probe = probes[index];
        const name = episode.name.replace(/\.[^.]+$/, '') || episode.name;
        if (!probe || !probe.ok) {
          return {
            name,
            path: episode.path,
            durationSec: null,
            durationText: '—',
            sizeText: episode.sizeText || '—',
            status: 'error',
            error: (probe && probe.error) || '探测失败',
          };
        }
        const durationSec =
          typeof probe.duration === 'number' && probe.duration > 0 ? probe.duration : null;
        return {
          name,
          path: episode.path,
          durationSec,
          durationText: probe.durationText || (durationSec != null ? durationSec.toFixed(1) + 's' : '—'),
          sizeText: probe.sizeText || episode.sizeText || '—',
          status: 'ready',
        };
      });

      // 整目录语义:一次导入覆盖旧列表
      setSlots(importedSlots);
      // 评审 round1:ready 片尾路径写回工程 store,导出区 hasEnding 由此判定
      useOneclickStore.getState().setEndingFiles(
        importedSlots.filter((slot) => slot.status === 'ready').map((slot) => slot.path),
      );
      const imported = importedSlots.filter((slot) => slot.status === 'ready').length;
      const failed = importedSlots.length - imported;
      setToast(
        failed > 0
          ? '已导入 ' + imported + ' 段片尾,' + failed + ' 段探测失败'
          : '已从目录导入 ' + imported + ' 段片尾',
      );
    } catch (error) {
      setToast('目录导入失败:' + String((error as Error)?.message ?? error));
    } finally {
      setImporting('');
    }
  };

  const removeSlot = (target: EndingSlot) => {
    if (blockDemo()) return;
    // 评审 round1:先算 next 再落 store(不在 setState updater 里做副作用)
    const next = slots.filter((slot) => slot.path !== target.path);
    setSlots(next);
    useOneclickStore.getState().setEndingFiles(
      next.filter((slot) => slot.status === 'ready').map((slot) => slot.path),
    );
    setToast('已移除「' + target.name + '」');
  };

  // 均分预览:只有探测成功的条目参与;段序由 splitEndings 平铺保证(余数从第 1 段起依次多分)
  const readyProbes = slots
    .filter((slot) => slot.status === 'ready' && slot.durationSec != null)
    .map((slot) => ({ path: slot.path, durationSec: slot.durationSec as number }));
  const assigned: AssignedEnding[] =
    readyProbes.length > 0 && segmentCount >= 1 ? splitEndings(readyProbes, segmentCount) : [];
  const segmentGroups: AssignedEnding[][] = [];
  let cursor = 0;
  for (let j = 0; j < segmentCount; j += 1) {
    const count = Math.floor(assigned.length / segmentCount) + (j < assigned.length % segmentCount ? 1 : 0);
    segmentGroups.push(assigned.slice(cursor, cursor + count));
    cursor += count;
  }
  const warnCount = assigned.filter((item) => item.warn).length;

  const toastNode = toast ? (
    <div className="fixed bottom-loose left-1/2 z-50 -translate-x-1/2 rounded-md border border-border-subtle bg-surface-elevated px-snug py-tight text-caption text-text-primary shadow-[var(--shadow-overlay)]">
      {toast}
    </div>
  ) : null;

  return (
    <div className="flex flex-col gap-tight">
      <div className="flex items-center justify-between gap-tight">
        <div>
          <p className="text-caption font-medium text-text-primary">片尾库管理</p>
          <p className="text-micro text-text-muted">按目录导入片尾,探测时长后按段数均分到每条成片。</p>
        </div>
        <button
          type="button"
          data-testid="ending-import"
          disabled={importing !== ''}
          onClick={() => void importFromDirectory()}
          className="flex shrink-0 items-center gap-micro rounded-md border border-border-subtle bg-surface-raised px-snug py-tight text-caption font-medium text-text-primary u-t-hover hover:border-brand-primary hover:text-brand-primary disabled:opacity-60"
        >
          {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5" />}
          {importing || '从目录导入'}
        </button>
      </div>

      {slots.length === 0 ? (
        <div className="rounded-md border border-dashed border-border-strong bg-surface-base p-snug text-caption text-text-muted">
          还没有片尾素材。点「从目录导入」选择片尾文件夹,会逐个探测时长。
        </div>
      ) : (
        <div className="flex flex-col gap-micro">
          {slots.map((slot) => (
            <div
              key={slot.path}
              className="flex items-center justify-between gap-tight rounded-md border border-border-subtle bg-surface-base px-snug py-tight"
            >
              <div className="min-w-0">
                <p className="truncate text-caption font-medium text-text-primary">{slot.name}</p>
                <p className="text-micro text-text-muted">
                  {slot.status === 'error'
                    ? slot.error || '探测失败'
                    : [slot.durationText, slot.sizeText].filter((text) => text !== '—').join(' · ') || '—'}
                </p>
              </div>
              <button
                type="button"
                data-testid="ending-remove"
                onClick={() => removeSlot(slot)}
                className="shrink-0 rounded p-micro text-text-muted u-t-hover hover:text-status-error"
                title="移除"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {slots.length > 0 && (
        <div className="flex flex-col gap-micro rounded-md border border-border-subtle bg-surface-base p-snug">
          <div className="flex items-center justify-between gap-tight">
            <p className="text-caption font-medium text-text-primary">按段数均分</p>
            <label className="flex items-center gap-micro text-caption text-text-secondary">
              段数
              <input
                type="number"
                min={1}
                value={segmentCount}
                onChange={(event) => setSegmentCount(Math.max(1, Math.floor(Number(event.target.value) || 1)))}
                className="w-16 rounded-sm border border-border-subtle bg-surface-raised px-micro py-micro text-caption text-text-primary focus:border-brand-primary focus:shadow-[0_0_0_3px_hsl(var(--color-brand-primary)/0.14)] focus:outline-none"
              />
            </label>
          </div>
          <div className="flex flex-col gap-micro">
            {segmentGroups.map((group, index) => (
              <div key={index} className="flex items-start gap-tight text-caption">
                <span className="shrink-0 text-text-muted">第 {index + 1} 段</span>
                <span className="min-w-0 flex-1 break-words text-text-primary">
                  {group.length === 0
                    ? '—'
                    : group.map((item) => (
                        <span
                          key={item.path + group.indexOf(item)}
                          className={item.warn ? 'mr-micro text-status-warning' : 'mr-micro'}
                        >
                          {item.warn ? '⚠ ' : ''}
                          {item.path.split(/[\\/]/).pop()}
                        </span>
                      ))}
                </span>
              </div>
            ))}
          </div>
          {warnCount > 0 && (
            <p className="text-micro text-status-warning">
              ⚠ {warnCount} 条片尾时长越界(短于 1s 或长于 15s),仍会照常分配。
            </p>
          )}
        </div>
      )}

      {toastNode}
    </div>
  );
}
