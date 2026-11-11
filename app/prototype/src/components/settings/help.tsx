import type { ReactNode } from 'react';

/** 参数旁边的「?」：点开看白话解释，不跳转、不遮挡 */
export function HelperCircle({
  open,
  onClick,
  label,
}: {
  open: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={'「' + label + '」是什么意思'}
      onClick={onClick}
      className={
        'shrink-0 w-[18px] h-[18px] rounded-full border text-micro leading-none flex items-center justify-center transition-colors u-press ' +
        (open
          ? 'border-brand-primary text-brand-primary bg-brand-primary/10'
          : 'border-border-subtle text-text-muted hover:text-text-secondary hover:border-border-strong')
      }
    >
      ?
    </button>
  );
}

/** 三段式白话解释：是什么 / 什么时候要改 / 改了会怎样 */
export function HelpPanel({ what, when, effect }: { what: string; when: string; effect: string }) {
  const rows = [
    { tag: '是什么', text: what },
    { tag: '什么时候改', text: when },
    { tag: '改了会怎样', text: effect },
  ];
  return (
    <div className="rounded-sm border border-border-subtle bg-surface-raised px-snug py-tight flex flex-col gap-micro u-fade-in">
      {rows.map((row) => (
        <div key={row.tag} className="flex gap-tight text-micro">
          <span className="shrink-0 text-text-muted">{row.tag}</span>
          <span className="text-text-secondary leading-relaxed">{row.text}</span>
        </div>
      ))}
    </div>
  );
}

/** 统一的分区卡片：标题 + 一句说明 + 右侧动作 + 内容 */
export function SectionCard({
  title,
  desc,
  actions,
  children,
  tone = 'raised',
}: {
  title: string;
  desc?: string;
  actions?: ReactNode;
  children: ReactNode;
  tone?: 'raised' | 'flat';
}) {
  return (
    <section
      className={
        tone === 'raised'
          ? 'bg-surface-raised border border-border-subtle rounded-md p-comfortable flex flex-col gap-snug'
          : 'bg-surface-base border border-border-subtle rounded-md p-comfortable flex flex-col gap-snug'
      }
    >
      <header className="flex items-start gap-tight">
        <div className="flex-1 min-w-0 flex flex-col gap-micro">
          <h2 className="font-semibold text-body-lg text-text-primary tracking-tight">{title}</h2>
          {desc && <p className="text-caption text-text-muted leading-relaxed">{desc}</p>}
        </div>
        {actions && <div className="flex items-center gap-tight shrink-0">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

/** 一句提示条：图标 + 白话说明（不放大段技术细节） */
export function HintLine({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'ok' | 'warn' | 'error' }) {
  const toneClass =
    tone === 'ok'
      ? 'text-status-success'
      : tone === 'warn'
        ? 'text-status-warning'
        : tone === 'error'
          ? 'text-status-error'
          : 'text-text-muted';
  return <p className={'text-micro leading-relaxed ' + toneClass}>{children}</p>;
}
