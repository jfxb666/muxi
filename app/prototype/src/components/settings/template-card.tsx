import { useEffect, useState } from 'react';
import { Film, Loader2 } from 'lucide-react';
import { desktop } from '../../desktop/bridge';
import { useSettingsStore, type TemplateKind } from '../../stores/settings.store';
import { HintLine, SectionCard } from './help';

const KIND_TITLE: Record<TemplateKind, string> = { head: '片头模板', tail: '片尾模板' };
const KIND_SIDE: Record<TemplateKind, string> = { head: '片头', tail: '片尾' };

const HINTS: Record<TemplateKind, string> = {
  head: '选了就放在每条成片的最前面。',
  tail: '选了就放在每条成片的最后面。',
};

const fileNameOf = (path: string) => path.split(/[\\/]/).pop() || path;

function TemplateCard({ kind }: { kind: TemplateKind }) {
  const items = useSettingsStore((state) => state.templateItems[kind]);
  const value = useSettingsStore((state) => (kind === 'head' ? state.headTemplate : state.tailTemplate));
  const busy = useSettingsStore((state) => state.templateBusy);
  const loaded = useSettingsStore((state) => state.templateLoaded);
  const setHeadTemplate = useSettingsStore((state) => state.setHeadTemplate);
  const setTailTemplate = useSettingsStore((state) => state.setTailTemplate);
  const importTemplate = useSettingsStore((state) => state.importTemplate);
  const deleteTemplate = useSettingsStore((state) => state.deleteTemplate);

  const desktopReady = Boolean(desktop?.templateList);
  const importing = busy === `${kind}-import`;
  const deleting = busy === `${kind}-delete`;
  const waiting = busy !== '';
  // 渲染层守卫：只有模板库清单里的文件才给「删除」按钮
  const selectedInLibrary = value !== '' && items.some((item) => item.path === value);
  const setValue = kind === 'head' ? setHeadTemplate : setTailTemplate;

  // 选中模板的缩略图:走 media:// 白名单(mediaUrl),没图/加载失败回退文件名图标
  const selected = items.find((item) => item.path === value) || null;
  const [thumbUrl, setThumbUrl] = useState('');
  useEffect(() => {
    let alive = true;
    setThumbUrl('');
    const thumbPath = selected?.thumbPath;
    if (!thumbPath || !desktop?.mediaUrl) return;
    desktop.mediaUrl(thumbPath)
      .then((res) => { if (alive && res.ok && res.url) setThumbUrl(res.url); })
      .catch(() => {});
    return () => { alive = false; };
  }, [selected?.thumbPath]);

  return (
    <div className="rounded-md border border-border-subtle bg-surface-base p-snug flex flex-col gap-tight">
      <span className="text-caption text-text-secondary">{KIND_TITLE[kind]}</span>
      <select
        className="ui-field"
        value={value}
        aria-label={KIND_TITLE[kind]}
        disabled={!desktopReady || waiting}
        onChange={(event) => setValue(event.target.value)}
      >
        <option value="">不使用</option>
        {items.map((item) => (
          <option key={item.path} value={item.path}>
            {item.name}
          </option>
        ))}
        {value !== '' && !selectedInLibrary && (
          <option value={value}>{fileNameOf(value)}（不在模板库里）</option>
        )}
      </select>
      {value !== '' && (
        <div className="flex items-center gap-tight">
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={KIND_TITLE[kind] + '缩略图'}
              onError={() => setThumbUrl('')}
              className="h-16 w-28 rounded-sm border border-border-subtle object-cover"
            />
          ) : (
            <span className="flex min-w-0 items-center gap-tight text-caption text-text-secondary">
              <Film size={14} aria-hidden="true" />
              <span className="truncate">{fileNameOf(selected?.path || value)}</span>
            </span>
          )}
        </div>
      )}
      <div className="flex items-center gap-tight">
        <button
          type="button"
          className="ui-btn ui-btn--secondary"
          disabled={!desktopReady || waiting}
          onClick={() => void importTemplate(kind)}
        >
          {importing && <Loader2 size={14} className="animate-spin" />}
          导入视频/图片
        </button>
        {selectedInLibrary && (
          <button
            type="button"
            className="ui-btn ui-btn--danger"
            disabled={waiting}
            onClick={() => void deleteTemplate(kind, value)}
          >
            {deleting && <Loader2 size={14} className="animate-spin" />}
            删除
          </button>
        )}
      </div>
      {!desktopReady && <HintLine>浏览器预览里读不到模板库，请在桌面应用内选择。</HintLine>}
      {desktopReady && loaded && items.length === 0 && <HintLine>模板库还是空的，导入一个视频或图片就能在这里选。</HintLine>}
      <HintLine>{HINTS[kind]}</HintLine>
    </div>
  );
}

/** 素材配置区：片头/片尾两张模板卡（选库内模板 / 导入 / 删除库内文件） */
export function TemplateSection() {
  const refreshTemplates = useSettingsStore((state) => state.refreshTemplates);
  const listError = useSettingsStore((state) => state.templateListError);

  useEffect(() => {
    void refreshTemplates();
  }, [refreshTemplates]);

  return (
    <SectionCard
      title="片头片尾模板"
      desc="想给每条成片加固定的开头或结尾，就从模板库挑一个，也可以导入自己的视频或图片（图片会自动转成 5 秒模板视频）。"
    >
      {listError !== '' && <HintLine tone="error">{listError}</HintLine>}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-tight">
        <TemplateCard kind="head" />
        <TemplateCard kind="tail" />
      </div>
      <HintLine>导入的文件会复制进模板库（图片自动转成 5 秒模板视频）；删除只删库里的副本，不会动你原来的文件。</HintLine>
    </SectionCard>
  );
}
