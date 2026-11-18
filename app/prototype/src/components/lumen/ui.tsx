import {
  forwardRef,
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createModalFocusSession } from './modal-focus';

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}

const buttonVariants = {
  primary: 'border-seal-active bg-seal-active text-paper hover:border-seal-dark hover:bg-seal-dark',
  secondary: 'border-paper-border bg-paper text-ink hover:border-seal hover:text-seal-dark',
  ghost: 'border-transparent bg-transparent text-ink-secondary hover:bg-paper-soft hover:text-ink',
  danger: 'border-danger bg-danger text-paper hover:bg-danger-soft hover:text-danger',
} as const;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'secondary', type = 'button', disabled, onClick, ...props },
  ref,
) {
  // 禁用态用 aria-disabled 而不是原生 disabled:原生 disabled 的按钮拿不到键盘焦点,
  // 键盘用户就没机会听到"为什么不能点"(产出栏「再选 N 条」)。点击仍被拦截。
  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        'lumen-control inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border px-4 text-body font-medium',
        'disabled:cursor-not-allowed disabled:opacity-50',
        disabled ? 'lumen-control-disabled cursor-not-allowed opacity-50' : '',
        buttonVariants[variant],
        className,
      )}
      aria-disabled={disabled || undefined}
      onClick={disabled ? (event) => event.preventDefault() : onClick}
      {...props}
    />
  );
});

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx('rounded-lg border border-paper-muted bg-paper shadow-sm', className)}
      {...props}
    />
  );
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}

const badgeVariants = {
  neutral: 'bg-paper-soft text-ink-secondary',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-ink-secondary',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
} as const;

export function Badge({ className, variant = 'neutral', ...props }: BadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex min-h-6 items-center rounded-sm px-2 text-micro font-medium',
        badgeVariants[variant],
        className,
      )}
      {...props}
    />
  );
}

export interface FieldProps extends HTMLAttributes<HTMLDivElement> {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
}

export function Field({ label, htmlFor, hint, error, className, children, ...props }: FieldProps) {
  return (
    <div className={cx('flex flex-col gap-2', className)} {...props}>
      <label className="text-caption font-medium text-ink-secondary" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-micro text-danger" role="alert">{error}</p>
      ) : hint ? (
        <p className="text-micro text-ink-muted">{hint}</p>
      ) : null}
    </div>
  );
}

const fieldClassName = cx(
  'lumen-control w-full rounded-md border border-paper-border bg-paper px-3 text-body text-ink',
  'placeholder:text-ink-faint hover:border-ink-faint focus:border-seal',
);

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={cx(fieldClassName, 'min-h-11', className)} {...props} />;
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return <textarea ref={ref} className={cx(fieldClassName, 'min-h-24 py-3', className)} {...props} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, ...props }, ref) {
    return <select ref={ref} className={cx(fieldClassName, 'min-h-11', className)} {...props} />;
  },
);

export interface EmptyStateProps extends HTMLAttributes<HTMLElement> {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  ...props
}: EmptyStateProps) {
  return (
    <section
      className={cx('flex min-h-48 flex-col items-center justify-center gap-3 px-6 py-8 text-center', className)}
      {...props}
    >
      {icon ? <div className="text-ink-faint" aria-hidden="true">{icon}</div> : null}
      <h2 className="font-title text-title-sm text-ink">{title}</h2>
      {description ? <p className="max-w-md text-body text-ink-muted">{description}</p> : null}
      {action}
    </section>
  );
}

export interface OverlayProps {
  open: boolean;
  label: string;
  children: ReactNode;
  onClose?: () => void;
  className?: string;
}

export function Overlay({ open, label, children, onClose, className }: OverlayProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const active = document.activeElement;
    const session = createModalFocusSession(
      dialog,
      active instanceof HTMLElement ? active : null,
      () => onCloseRef.current?.(),
    );
    document.addEventListener('keydown', session.handleKeyDown);
    return () => {
      document.removeEventListener('keydown', session.handleKeyDown);
      session.restoreFocus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="lumen-overlay fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <section
        ref={dialogRef}
        className={cx(
          'lumen-overlay-panel max-h-full w-full max-w-lg overflow-auto rounded-lg border border-paper-border bg-paper p-6 shadow-lg',
          className,
        )}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
      >
        {children}
      </section>
    </div>
  );
}
