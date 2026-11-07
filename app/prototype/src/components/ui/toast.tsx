/**
 * Toast —— 轻提示（纯展示，状态由调用页持有）
 * 位置固定底部居中，进场 200ms、出场 120ms；六页共用同一外观。
 */
export function Toast({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="ui-toast" role="status" aria-live="polite">
      {message}
    </div>
  );
}
