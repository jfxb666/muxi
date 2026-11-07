/**
 * Skeleton —— 加载态骨架
 * 全站唯一的加载视觉：静态底色 + 1200ms 横向扫光，减少动效时静止。
 */
export function Skeleton({ rows = 3, className = '' }: { rows?: number; className?: string }) {
  return (
    <div className={`flex flex-col gap-snug ${className}`} aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="ui-skeleton ui-sk-line"
          style={{ width: index === rows - 1 ? '60%' : `${92 - index * 6}%` }}
        />
      ))}
    </div>
  );
}

export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-base" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="ui-skeleton ui-sk-card" />
      ))}
    </div>
  );
}
