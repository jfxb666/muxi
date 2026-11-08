/**
 * Toast —— 轻提示（Radix Toast 重包，对外签名不变：message 由调用页持有）
 * 底部居中、时长沿用 store 侧现值 3000ms（导入页 2200ms 由调用方先行清空），
 * 支持下滑手势关闭；进场 200ms、出场 120ms；六页共用同一外观。
 */
import { useEffect, useState } from 'react';
import { Toast as RadixToast } from 'radix-ui';

const TOAST_DURATION_MS = 3000;

export function Toast({ message }: { message: string }) {
  // Radix 计时器/下滑手势请求关闭时置位；新消息进来自动复位重新播放
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (message) setDismissed(false);
  }, [message]);

  const isOpen = Boolean(message) && !dismissed;

  return (
    <RadixToast.Provider duration={TOAST_DURATION_MS} swipeDirection="down" label="通知">
      {message ? (
        <RadixToast.Root
          className="ui-toast"
          open={isOpen}
          onOpenChange={(open) => {
            if (!open) setDismissed(true);
          }}
        >
          <RadixToast.Description>{message}</RadixToast.Description>
        </RadixToast.Root>
      ) : null}
      <RadixToast.Viewport className="ui-toast-viewport" label="通知" />
    </RadixToast.Provider>
  );
}
