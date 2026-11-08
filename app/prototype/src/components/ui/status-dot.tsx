/**
 * StatusDot —— 三态语义点（纯展示，W2 页面自己喂数据）
 * pass 绿 / warn 琥珀 / fail 红，色值全部走 status-* token；
 * 与预检清单（pass/warn/fail）同一套语义口径。
 */

export interface StatusDotProps {
  status: 'pass' | 'warn' | 'fail';
  /** 可选文字标签；不给时为读屏用户保留状态词 */
  label?: string;
}

const DOT_TONE: Record<StatusDotProps['status'], string> = {
  pass: 'bg-status-success',
  warn: 'bg-status-warning',
  fail: 'bg-status-error',
};

const STATUS_WORD: Record<StatusDotProps['status'], string> = {
  pass: '通过',
  warn: '警告',
  fail: '失败',
};

export function StatusDot({ status, label }: StatusDotProps) {
  return (
    <span className="inline-flex items-center gap-micro min-w-0">
      <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${DOT_TONE[status]}`} />
      {label ? (
        <span className="text-caption text-text-secondary truncate min-w-0">{label}</span>
      ) : (
        <span className="sr-only">{STATUS_WORD[status]}</span>
      )}
    </span>
  );
}
