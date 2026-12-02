import clsx from 'clsx';
import { Loader2 } from 'lucide-react';
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react';

export const cn = clsx;

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-white hover:bg-accent/90',
  secondary: 'border border-line bg-surface hover:bg-subtle',
  ghost: 'hover:bg-subtle',
  danger: 'text-danger hover:bg-danger/10',
};

export const Button = ({
  variant = 'secondary',
  loading,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) => (
  <button
    type="button"
    {...props}
    disabled={disabled || loading}
    className={cn(
      'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
      VARIANTS[variant],
      className,
    )}
  >
    {loading ? <Loader2 className="size-4 animate-spin" /> : null}
    {children}
  </button>
);

export const Card = ({ className, children }: { className?: string; children: ReactNode }) => (
  <section className={cn('rounded-xl border border-line bg-surface p-4 shadow-xs', className)}>
    {children}
  </section>
);

export const CardTitle = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="mb-3 flex items-center justify-between gap-2">
    <h2 className="text-sm font-semibold tracking-tight">{children}</h2>
    {action}
  </div>
);

const field =
  'w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20';

export const Input = ({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) => (
  <input {...props} className={cn(field, className)} />
);

export const Textarea = ({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...props} className={cn(field, 'min-h-24', className)} />
);

export const Select = ({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...props} className={cn(field, 'pr-8', className)} />
);

export const Label = ({ children, hint }: { children: ReactNode; hint?: string }) => (
  <span className="mb-1 block text-xs font-medium text-muted">
    {children}
    {hint ? <span className="ml-1 font-normal opacity-70">{hint}</span> : null}
  </span>
);

export const Badge = ({ className, children }: { className?: string; children: ReactNode }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
      className,
    )}
  >
    {children}
  </span>
);

export const ErrorText = ({ error }: { error: unknown }) =>
  error ? (
    <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
      {error instanceof Error ? error.message : String(error)}
    </p>
  ) : null;

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
    {children}
  </p>
);

export const Modal = ({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) =>
  open ? (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/30 p-4 pt-[10vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-xl bg-surface p-5 shadow-xl">
        <h2 className="mb-4 text-base font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  ) : null;
