/**
 * PathText —— 绝对路径等宽展示（纯展示，W2 页面自己喂数据）
 * 超长时中置省略（保留头尾，中间 …），全文进 title；路径为空如实显示「—」。
 */

export interface PathTextProps {
  path: string;
  /** 可选：超过该字符数才触发中置省略（省略号占 1 字符预算） */
  maxChars?: number;
}

/** 中置省略：head…tail，纯函数（供测试直接覆盖边界） */
export function middleTruncatePath(value: string, maxChars: number): string {
  if (maxChars < 1) return '…';
  if (value.length <= maxChars) return value;
  if (maxChars === 1) return '…';
  const keep = maxChars - 1;
  const head = Math.ceil(keep / 2);
  const tail = Math.floor(keep / 2);
  return `${value.slice(0, head)}…${tail > 0 ? value.slice(-tail) : ''}`;
}

export function PathText({ path, maxChars }: PathTextProps) {
  const trimmed = path.trim();
  if (!trimmed) {
    return <span className="font-mono text-caption text-text-muted">—</span>;
  }
  const needsTruncate = typeof maxChars === 'number' && maxChars > 0 && trimmed.length > maxChars;
  const display = needsTruncate ? middleTruncatePath(trimmed, maxChars as number) : trimmed;
  return (
    <span className="font-mono text-caption text-text-muted break-all" dir="ltr" title={trimmed}>
      {display}
    </span>
  );
}
