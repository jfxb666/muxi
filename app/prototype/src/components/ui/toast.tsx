/**
 * Toast —— 全局轻提示（W1.1 统一方案）
 * 渲染层只认 toast.store：堆叠展示（上限 3 条，store 侧控制）、底部居中、
 * 3s 自动消失、error 语气红边；Radix Toast 继续提供下滑手势与动画。
 * 调用方改为 `useToastStore.getState().push(message, tone)`，不再自持 message state。
 */
import { Toast as RadixToast } from 'radix-ui';
import { useToastStore, pushToast, type ToastTone } from '../../stores/toast.store';

export { pushToast };

const TOAST_DURATION_MS = 3000;

/** error 用红色边框与图标强调；success 勾；info 中性 */
const TONE_CLASS: Record<ToastTone, string> = {
  info: 'border-border-subtle',
  success: 'border-status-success/50',
  error: 'border-status-error',
};

const TONE_ICON: Record<ToastTone, string> = {
  info: '',
  success: '✓ ',
  error: '! ',
};

export function Toast() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  return (
    <RadixToast.Provider duration={TOAST_DURATION_MS} swipeDirection="down" label="通知">
      {toasts.map((item) => (
        <RadixToast.Root
          key={item.id}
          className="ui-toast"
          data-tone={item.tone}
          open
          duration={TOAST_DURATION_MS}
          onOpenChange={(open) => {
            if (!open) dismiss(item.id);
          }}
        >
          <span
            aria-hidden="true"
            className={`shrink-0 text-body-sm font-semibold ${
              item.tone === 'error'
                ? 'text-status-error'
                : item.tone === 'success'
                  ? 'text-status-success'
                  : 'text-text-secondary'
            }`}
          >
            {TONE_ICON[item.tone]}
          </span>
          <RadixToast.Description className="text-caption text-text-primary">
            {item.message}
          </RadixToast.Description>
        </RadixToast.Root>
      ))}
      <RadixToast.Viewport className="ui-toast-viewport" label="通知" />
    </RadixToast.Provider>
  );
}
