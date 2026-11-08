import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { desktop } from '../desktop/bridge';
import { useStartStore } from '../stores/start.store';
import { FileVideo, Info, Loader2, X } from 'lucide-react';

/**
 * 模板导入弹层（M3 真化）：只做一件事——把用户选的模板视频绝对路径写进 config.template.video。
 * 抠图、Overlay 轨注入、字幕带冲突校验全部在产线运行时执行（run_pipeline + preflight），
 * 界面不再做浏览器端抠底 / 包围盒识别 / 缩略图合成，也不展示任何示例素材。
 */

const VIDEO_FILTERS = [{ name: '视频', extensions: ['mp4', 'mov', 'mkv', 'webm'] }];

const fileNameOf = (path: string) => path.replace(/\\/g, '/').split('/').pop() ?? path;

export function TemplateImport() {
  const setOpen = useStartStore((s) => s.setTemplateImportOpen);
  const showToast = useStartStore((s) => s.showToast);

  const [videoPath, setVideoPath] = useState('');
  const [busy, setBusy] = useState('');
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    // 打开弹层即读当前 config（主进程 setConfig 深合并回填的 template.video）
    if (!desktop?.getConfig) return undefined;
    let alive = true;
    desktop
      .getConfig()
      .then((cfg) => {
        if (alive) setVideoPath(cfg.template?.video ?? '');
      })
      .catch(() => {
        if (alive) setErrorText('读取配置失败，模板状态未知');
      });
    return () => {
      alive = false;
    };
  }, []);

  const handlePick = async () => {
    if (!desktop?.pickFile || !desktop?.setConfig) {
      setErrorText('浏览器预览没有主进程：模板视频要在桌面壳里选择（选择后写入 config.template.video）');
      return;
    }
    setBusy('等待选择模板视频…');
    setErrorText('');
    try {
      const picked = await desktop.pickFile({
        title: '选择模板视频',
        filters: VIDEO_FILTERS,
      });
      if (picked.canceled || !picked.path) return;
      await desktop.setConfig({ template: { video: picked.path } });
      setVideoPath(picked.path);
      showToast(`已选择模板视频「${fileNameOf(picked.path)}」· 抠图与注入在产线运行时执行`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '模板视频选择失败');
    } finally {
      setBusy('');
    }
  };

  const handleClear = async () => {
    if (!desktop?.setConfig) return;
    setBusy('清除模板…');
    setErrorText('');
    try {
      await desktop.setConfig({ template: { video: '' } });
      setVideoPath('');
      showToast('已清除模板视频 · 产线将生成无模板叠加的草稿');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '清除模板失败');
    } finally {
      setBusy('');
    }
  };

  const hasVideo = videoPath.trim().length > 0;

  // 页面按 isTemplateImportOpen 条件挂载本组件;Radix 承担焦点圈定 / Esc / 遮罩点击关闭
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) setOpen(false);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="u-overlay-in fixed inset-0 z-[60] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="ui-dlg-panel fixed inset-0 z-[60] flex items-center justify-center p-base pointer-events-none"
        >
          <div className="u-modal-in pointer-events-auto relative w-[640px] max-w-[94vw] bg-surface-raised border border-border-subtle rounded-xl shadow-xl flex flex-col overflow-hidden">
            <header className="px-base py-snug border-b border-border-subtle flex items-start justify-between gap-base shrink-0">
              <div className="flex flex-col gap-micro min-w-0">
                <span className="text-caption text-text-muted">模板导入 · 可选</span>
                <Dialog.Title asChild>
                  <span className="text-body font-semibold text-text-primary">选择模板视频，写入本机配置</span>
                </Dialog.Title>
              </div>
              <Dialog.Close
                asChild
                className="w-7 h-7 rounded-sm flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-elevated shrink-0"
              >
                <button type="button" title="关闭模板导入" aria-label="关闭模板导入">
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </header>

            <div className="p-base flex flex-col gap-snug">
          {/* 卡片主区（沿用原素材卡位置与虚线卡样式）：整卡点击 = 系统文件选择器 */}
          <button
            type="button"
            onClick={() => void handlePick()}
            disabled={busy.length > 0}
            className={`w-full min-h-[170px] rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-snug transition-colors ${
              busy
                ? 'border-border-subtle bg-surface-base/40 cursor-wait'
                : 'border-border-strong bg-surface-base/50 hover:border-brand-primary/60 cursor-pointer'
            }`}
          >
            <div className="w-12 h-12 rounded-lg bg-surface-elevated text-brand-primary border border-border-subtle flex items-center justify-center">
              <FileVideo className="w-5 h-5" />
            </div>
            <span className="text-body font-semibold text-text-primary">
              {hasVideo ? '重新选择模板视频' : '选择模板视频'}
            </span>
            <span className="text-caption text-text-muted">MP4 / MOV / MKV / WebM · 路径写入 config.template.video</span>
          </button>

          {busy && (
            <div className="flex items-center gap-micro text-caption text-brand-primary font-mono">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {busy}
            </div>
          )}

          {errorText && (
            <div className="rounded-lg border border-status-error/40 bg-status-error/10 px-snug py-snug text-caption text-status-error leading-relaxed">
              {errorText}
            </div>
          )}

          {/* 状态区：如实反映 config.template.video */}
          {hasVideo ? (
            <div className="rounded-lg border border-brand-primary/40 bg-brand-primary/5 px-snug py-snug flex flex-col gap-micro">
              <span className="text-caption font-semibold text-text-primary flex items-center gap-micro">
                <FileVideo className="w-3.5 h-3.5 text-brand-primary shrink-0" />
                已选择:{fileNameOf(videoPath)}
              </span>
              <span className="text-micro font-mono text-text-muted break-all leading-relaxed">{videoPath}</span>
              <span className="text-micro text-text-muted leading-relaxed">
                抠图与注入在产线运行时执行,模板元素侵入字幕区(画面下方 78%–95%)会在产线硬校验报错
              </span>
              <div className="flex items-center gap-snug pt-micro">
                <button
                  type="button"
                  onClick={() => void handleClear()}
                  disabled={busy.length > 0}
                  className="ui-btn ui-btn--danger h-auto px-snug py-micro text-caption"
                >
                  清除模板
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-border-subtle bg-surface-base/60 px-snug py-snug flex flex-col gap-micro">
              <span className="text-caption text-text-secondary">未设置模板(可选):产线将生成无模板叠加的草稿</span>
            </div>
          )}

          <div className="flex items-start gap-micro text-micro text-text-muted leading-relaxed">
            <Info className="w-3 h-3 mt-micro shrink-0" />
            <span>
              界面只保存模板视频的绝对路径，不做抠图预览、不做元素识别；产线运行时由 ffprobe 判定抠图路线并注入 Overlay 轨。
            </span>
          </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
