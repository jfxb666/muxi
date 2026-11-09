/**
 * 顶栏品牌标识（AppTopbar / WorkflowHeader 共用）。
 *
 * 24×24 琥珀橙圆角方块内嵌几何切片图标（抽象「时间线段 / 切点」图形，
 * currentColor 深色描边），右侧为艺术化英文 MUXI + CUT STUDIO 与橙色强调点。
 * 高度、shrink-0、间距沿用原品牌块的尺寸，保证两个顶栏布局对齐不跳动。
 */
export function BrandMark() {
  return (
    <div className="flex items-center gap-tight shrink-0 select-none" aria-label="MUXI CUT STUDIO">
      <span className="w-6 h-6 rounded-md bg-brand-primary text-text-inverse flex items-center justify-center shadow-sm shrink-0">
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {/* 一段素材被两道切点切成三节，中间节带播放标记 */}
          <rect x="3" y="6.5" width="18" height="11" rx="1.6" />
          <line x1="8.5" y1="6.5" x2="8.5" y2="17.5" />
          <line x1="15.5" y1="6.5" x2="15.5" y2="17.5" />
          <path d="M11 9.6 L13.6 12 L11 14.4 Z" fill="currentColor" stroke="none" />
        </svg>
      </span>

      <span className="flex items-center gap-snug shrink-0">
        <span className="font-semibold text-body text-text-primary tracking-[0.18em] whitespace-nowrap">
          MUXI
        </span>
        <span className="w-px h-3.5 bg-border-subtle shrink-0" aria-hidden="true" />
        <span className="text-micro text-text-muted tracking-[0.14em] whitespace-nowrap">
          CUT STUDIO
        </span>
      </span>

      <span className="w-1.5 h-1.5 rounded-full bg-brand-primary shrink-0" aria-hidden="true" />
    </div>
  );
}
