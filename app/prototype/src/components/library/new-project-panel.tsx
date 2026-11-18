import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { desktop, type ProjectSummary } from '../../desktop/bridge';
import { createProjectWithMode, type ScanMode } from '../../utils/selection-analysis';
import { Button, Field, Input, Overlay } from '../lumen/ui';

export interface NewProjectPanelProps {
  open: boolean;
  onClose(): void;
  onCreated(project: ProjectSummary, mode: ScanMode): void;
}

export function NewProjectPanel({ open, onClose, onCreated }: NewProjectPanelProps) {
  const [sourceDir, setSourceDir] = useState('');
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<ScanMode>('deep');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pickDirectory = async () => {
    const picked = await desktop?.pickDirectory({ title: '选择素材目录' });
    if (picked && !picked.canceled && picked.path) {
      setSourceDir(picked.path);
      if (!title.trim()) setTitle(picked.path.split(/[\\/]/).filter(Boolean).pop() || '');
    }
  };

  const create = async () => {
    if (!sourceDir || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!desktop) throw new Error('当前环境没有桌面桥，无法创建真实工程。');
      const result = await createProjectWithMode(desktop, { sourceDir, title, mode });
      if (!result.ok || !result.project) throw new Error(result.error || '工程创建或打开失败');
      onCreated(result.project, mode);
      setSourceDir('');
      setTitle('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Overlay open={open} label="新建工程" onClose={busy ? undefined : onClose}>
      <div className="flex flex-col gap-5">
        <div>
          <h2 className="font-title text-title-md text-ink">新建工程</h2>
          <p className="mt-1 text-body text-ink-muted">一个素材目录对应一个工程，已有工程会直接打开。</p>
        </div>
        <Field label="素材目录" htmlFor="new-project-dir" hint="只读取该目录中的真实视频，不复制素材。">
          <div className="flex gap-2">
            <Input id="new-project-dir" value={sourceDir} readOnly placeholder="尚未选择目录" />
            <Button className="shrink-0" onClick={() => void pickDirectory()} disabled={busy}>
              <FolderOpen size={17} strokeWidth={1.75} aria-hidden="true" />选择素材目录
            </Button>
          </div>
        </Field>
        <Field label="工程名称" htmlFor="new-project-title">
          <Input id="new-project-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} />
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-caption font-medium text-ink-secondary">识别方式</legend>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-paper-border p-3">
            <input type="radio" name="scan-mode" value="deep" checked={mode === 'deep'} onChange={() => setMode('deep')} className="mt-1" />
            <span><strong className="block text-body text-ink">全片精看</strong><span className="text-caption text-ink-muted">使用已配置的云端模型分析高光，真实费用以使用记录为准。</span></span>
          </label>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-paper-border p-3">
            <input type="radio" name="scan-mode" value="quick" checked={mode === 'quick'} onChange={() => setMode('quick')} className="mt-1" />
            <span><strong className="block text-body text-ink">台词快扫</strong><span className="text-caption text-ink-muted">使用本地规则，不调用云端模型；不会生成模型自评置信度。</span></span>
          </label>
        </fieldset>
        {error ? <p role="alert" className="rounded-md bg-danger-soft p-3 text-body text-danger">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>取消</Button>
          <Button onClick={() => void create()} disabled={!sourceDir || busy}>{busy ? '正在创建…' : '创建并扫描'}</Button>
        </div>
      </div>
    </Overlay>
  );
}
