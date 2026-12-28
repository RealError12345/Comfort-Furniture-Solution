import React, { useEffect } from 'react';
import { CountUp } from '../Motion';
import { ChevronDown, ChevronLeft, ChevronRight, Inbox, Search, X } from 'lucide-react';

/* ==========================================================================
   Comfort Furniture Solution — shared presentation components.
   Pure UI: no data access, no business logic.
   ========================================================================== */

type Icon = React.ComponentType<{ className?: string }>;
export type Tone = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'gold';

/* ---------- Layout ---------- */

export const PageContainer: React.FC<{ children: React.ReactNode; className?: string; wide?: boolean }> = ({
  children,
  className = '',
  wide = false,
}) => (
  <div className={`px-4 py-6 lg:px-8 lg:py-8 ${wide ? 'max-w-[1600px]' : 'max-w-[1360px]'} w-full mx-auto flex flex-col gap-6 ${className}`}>
    {children}
  </div>
);

/** Content for AppShell's `headerContent`: title + subtitle on the left, actions on the right. */
export const HeaderBar: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
}> = ({ title, subtitle, actions, badge }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 w-full min-w-0">
    <div className="min-w-0">
      <div className="flex items-center gap-2.5 flex-wrap">
        <h1 className="text-[18px] sm:text-[20px] leading-tight font-semibold tracking-[-0.02em] text-on-surface truncate">{title}</h1>
        {badge}
      </div>
      {subtitle && <p className="hidden sm:block text-[12.5px] text-on-surface-variant mt-0.5 truncate">{subtitle}</p>}
    </div>
    {actions && <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">{actions}</div>}
  </div>
);

/** In-page section heading (used above cards and between page areas). */
export const SectionTitle: React.FC<{ title: React.ReactNode; hint?: React.ReactNode; actions?: React.ReactNode }> = ({
  title,
  hint,
  actions,
}) => (
  <div className="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-on-surface">{title}</h2>
      {hint && <p className="text-[12.5px] text-on-surface-variant mt-0.5">{hint}</p>}
    </div>
    {actions}
  </div>
);

export const Card: React.FC<{ children: React.ReactNode; className?: string; padded?: boolean; floating?: boolean }> = ({
  children,
  className = '',
  padded = true,
  floating = false,
}) => <section className={`saas-card ${floating ? 'saas-card-float' : ''} ${padded ? 'p-5' : ''} ${className}`}>{children}</section>;

export const CardHeader: React.FC<{
  title: React.ReactNode;
  hint?: React.ReactNode;
  icon?: Icon;
  actions?: React.ReactNode;
  bordered?: boolean;
}> = ({ title, hint, icon: Icon, actions, bordered = true }) => (
  <div className={`flex flex-wrap items-center justify-between gap-3 px-5 py-4 ${bordered ? 'border-b border-outline-variant' : ''}`}>
    <div className="flex items-center gap-3 min-w-0">
      {Icon && (
        <span className="w-8 h-8 rounded-lg bg-primary-container text-primary flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4" />
        </span>
      )}
      <div className="min-w-0">
        <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-on-surface truncate">{title}</h2>
        {hint && <p className="text-[12px] text-on-surface-variant mt-0.5">{hint}</p>}
      </div>
    </div>
    {actions}
  </div>
);

/* ---------- Stats ---------- */

const TONE_ICON: Record<Tone, string> = {
  success: 'bg-success-container text-success',
  warning: 'bg-warning-container text-warning',
  error: 'bg-error-container text-error',
  info: 'bg-primary-container text-primary',
  neutral: 'bg-surface-container text-on-surface-variant',
  gold: 'bg-secondary-container text-secondary',
};

export const StatCard: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: Icon;
  tone?: Tone;
  onClick?: () => void;
}> = ({ label, value, hint, icon: Icon, tone = 'info', onClick }) => {
  const Tag: any = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`saas-card saas-card-float p-3.5 sm:p-4 text-left flex flex-col gap-2.5 sm:gap-3 min-w-0 overflow-hidden ${
        onClick ? 'cursor-pointer active:scale-[0.99]' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-on-surface-variant truncate">{label}</span>
        {Icon && (
          <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${TONE_ICON[tone]}`}>
            <Icon className="w-4 h-4" />
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="text-[clamp(1.05rem,1.4vw,1.3rem)] leading-snug font-semibold tracking-[-0.02em] text-on-surface tabular-nums break-words"><CountUp value={value} /></p>
        {hint && <p className="text-[12px] text-on-surface-variant mt-1 truncate">{hint}</p>}
      </div>
    </Tag>
  );
};

export const StatGrid: React.FC<{ children: React.ReactNode; cols?: 2 | 3 | 4 | 5 }> = ({ children, cols = 4 }) => {
  const map = {
    2: 'sm:grid-cols-2',
    3: 'sm:grid-cols-3',
    4: 'lg:grid-cols-4',
    5: 'lg:grid-cols-3 xl:grid-cols-5',
  } as const;
  return <div className={`grid grid-cols-2 ${map[cols]} gap-3 sm:gap-4`}>{children}</div>;
};

/* ---------- Badges & avatars ---------- */

const BADGE: Record<Tone, string> = {
  success: 'bg-success-container text-on-success-container border-success-border',
  warning: 'bg-warning-container text-on-warning-container border-warning-border',
  error: 'bg-error-container text-on-error-container border-error-border',
  info: 'bg-primary-container text-on-primary-container border-primary-border',
  neutral: 'bg-surface-container text-on-surface-variant border-outline-variant',
  gold: 'bg-secondary-container text-on-primary-container border-primary-border',
};
const DOT: Record<Tone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
  info: 'bg-primary',
  neutral: 'bg-subtle',
  gold: 'bg-secondary',
};

export const StatusBadge: React.FC<{ tone?: Tone; children: React.ReactNode; dot?: boolean; className?: string }> = ({
  tone = 'neutral',
  children,
  dot = true,
  className = '',
}) => (
  <span className={`inline-flex items-center gap-1.5 px-2.5 h-[22px] rounded-full border text-[11.5px] font-medium whitespace-nowrap ${BADGE[tone]} ${className}`}>
    {dot && <span className={`w-1.5 h-1.5 rounded-full ${DOT[tone]}`} />}
    {children}
  </span>
);

export const CodeChip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="inline-flex items-center px-1.5 h-[20px] rounded-md bg-surface-container border border-outline-variant font-mono text-[11px] font-semibold text-on-surface-variant">
    {children}
  </span>
);

export const Avatar: React.FC<{ initials: string; size?: 'sm' | 'md' | 'lg'; muted?: boolean }> = ({
  initials,
  size = 'md',
  muted = false,
}) => {
  const s = { sm: 'w-7 h-7 text-[10.5px]', md: 'w-9 h-9 text-[12px]', lg: 'w-14 h-14 text-[18px]' }[size];
  return (
    <span
      className={`${s} rounded-full shrink-0 inline-flex items-center justify-center font-semibold ${
        muted ? 'bg-surface-container-high text-on-surface-variant' : 'saas-gradient-accent text-on-solid'
      }`}
    >
      {initials}
    </span>
  );
};

/* ---------- Buttons ---------- */

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
const BTN: Record<BtnVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover shadow-[var(--shadow-sm)] border border-transparent',
  secondary: 'bg-surface text-on-surface border border-outline hover:bg-surface-container-low hover:border-subtle',
  ghost: 'bg-transparent text-on-surface-variant border border-transparent hover:bg-surface-container hover:text-on-surface',
  danger: 'bg-surface text-error border border-error-border hover:bg-error-container',
  soft: 'bg-primary-container text-on-primary-container border border-primary-border hover:bg-primary-container-high',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
  size?: 'sm' | 'md';
  icon?: Icon;
  iconRight?: Icon;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  iconRight: IconR,
  className = '',
  children,
  type = 'button',
  ...rest
}) => (
  <button
    type={type}
    {...rest}
    className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:pointer-events-none ${
      size === 'sm' ? 'h-8 px-3 text-[12.5px]' : 'h-10 px-4 text-[13px]'
    } ${BTN[variant]} ${className}`}
  >
    {Icon && <Icon className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />}
    {children}
    {IconR && <IconR className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />}
  </button>
);

export const IconButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: Icon; label: string; tone?: 'default' | 'danger' | 'success' }
> = ({ icon: Icon, label, tone = 'default', className = '', type = 'button', ...rest }) => (
  <button
    type={type}
    aria-label={label}
    title={label}
    {...rest}
    className={`w-9 h-9 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg transition-colors disabled:opacity-50 ${
      tone === 'danger'
        ? 'text-on-surface-variant hover:text-error hover:bg-error-container'
        : tone === 'success'
        ? 'text-on-surface-variant hover:text-success hover:bg-success-container'
        : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
    } ${className}`}
  >
    <Icon className="w-4 h-4" />
  </button>
);

/* ---------- Form controls ---------- */

export const inputCls =
  'w-full h-10 rounded-xl border border-outline bg-surface-container-low px-3 text-[13.5px] text-on-surface placeholder:text-subtle transition-colors hover:border-subtle focus:bg-surface disabled:opacity-60 disabled:cursor-not-allowed';
export const textareaCls =
  'w-full rounded-xl border border-outline bg-surface-container-low px-3 py-2.5 text-[13.5px] text-on-surface placeholder:text-subtle transition-colors hover:border-subtle focus:bg-surface';

export const Field: React.FC<{
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ label, hint, error, required, children, className = '' }) => (
  <label className={`flex flex-col gap-1.5 min-w-0 ${className}`}>
    <span className="text-[12.5px] font-medium text-on-surface">
      {label}
      {required && <span className="text-error ml-0.5">*</span>}
    </span>
    {children}
    {error ? (
      <span className="text-[12px] text-error">{error}</span>
    ) : (
      hint && <span className="text-[12px] text-on-surface-variant">{hint}</span>
    )}
  </label>
);

export const SelectField: React.FC<React.SelectHTMLAttributes<HTMLSelectElement> & { wrapperClassName?: string }> = ({
  className = '',
  wrapperClassName = '',
  children,
  ...rest
}) => (
  <span className={`relative block ${wrapperClassName}`}>
    <select {...rest} className={`${inputCls} appearance-none pr-9 cursor-pointer ${className}`}>
      {children}
    </select>
    <ChevronDown className="w-4 h-4 text-subtle absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
  </span>
);

export const SearchInput: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { wrapperClassName?: string }> = ({
  className = '',
  wrapperClassName = '',
  ...rest
}) => (
  <span className={`relative block ${wrapperClassName}`}>
    <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
    <input type="text" {...rest} className={`${inputCls} pl-9 ${className}`} />
  </span>
);

/** Pill tabs / segmented filter. */
export function SegmentedTabs<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode; count?: number }[];
  size?: 'sm' | 'md';
}) {
  return (
    <div role="tablist" className="inline-flex flex-wrap p-0.5 rounded-xl bg-surface-container border border-outline-variant gap-0.5">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={`inline-flex items-center gap-1.5 rounded-lg font-medium transition-colors ${
              size === 'sm' ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3 text-[12.5px]'
            } ${
              active
                ? 'bg-surface text-on-surface shadow-[var(--shadow-sm)]'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {o.label}
            {o.count !== undefined && (
              <span className={`tabular-nums text-[11px] ${active ? 'text-primary' : 'text-subtle'}`}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Search + filters strip that sits directly above a table. */
export const Toolbar: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({ children, right }) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">{children}</div>
    {right && <div className="flex items-center gap-2">{right}</div>}
  </div>
);

/* ---------- Tables ---------- */

export const TableCard: React.FC<{ children: React.ReactNode; footer?: React.ReactNode; className?: string }> = ({
  children,
  footer,
  className = '',
}) => (
  <div className={`saas-card overflow-hidden ${className}`}>
    <div className="overflow-x-auto">{children}</div>
    {footer && <div className="border-t border-outline-variant px-5 py-3 bg-surface-container-low">{footer}</div>}
  </div>
);

export const Table: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <table className={`w-full text-left border-collapse text-[13px] ${className}`}>{children}</table>
);

export const THead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <thead className="bg-surface-container-low">
    <tr className="border-b border-outline-variant">{children}</tr>
  </thead>
);

export const Th: React.FC<{ children?: React.ReactNode; align?: 'left' | 'right' | 'center'; className?: string }> = ({
  children,
  align = 'left',
  className = '',
}) => (
  <th
    scope="col"
    className={`px-4 h-11 text-[12px] font-medium text-on-surface-variant whitespace-nowrap ${
      align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
    } ${className}`}
  >
    {children}
  </th>
);

export const TBody: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <tbody className="divide-y divide-outline-variant">{children}</tbody>
);

export const Td: React.FC<
  React.TdHTMLAttributes<HTMLTableCellElement> & { align?: 'left' | 'right' | 'center'; nowrap?: boolean }
> = ({ align = 'left', nowrap, className = '', children, ...rest }) => (
  <td
    {...rest}
    className={`px-4 py-3.5 align-middle ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : ''} ${
      nowrap ? 'whitespace-nowrap' : ''
    } ${className}`}
  >
    {children}
  </td>
);

export const Pagination: React.FC<{
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  noun?: string;
}> = ({ page, pageSize, total, onPage, noun = 'results' }) => {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-on-surface-variant">
      <span className="tabular-nums">
        Showing {from}–{to} of {total} {noun}
      </span>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <IconButton icon={ChevronLeft} label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} />
          <span className="px-2 tabular-nums text-on-surface font-medium">
            {page} / {pages}
          </span>
          <IconButton icon={ChevronRight} label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)} />
        </div>
      )}
    </div>
  );
};

export const EmptyState: React.FC<{
  icon?: Icon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ icon: Icon = Inbox, title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center px-6 py-14">
    <span className="w-12 h-12 rounded-2xl bg-surface-container text-subtle flex items-center justify-center mb-4">
      <Icon className="w-6 h-6" />
    </span>
    <p className="text-[14px] font-semibold text-on-surface">{title}</p>
    {description && <p className="text-[13px] text-on-surface-variant mt-1 max-w-sm">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Spinner: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-block w-4 h-4 rounded-full border-2 border-outline border-t-primary animate-spin ${className}`} />
);

/* ---------- Overlays ---------- */

const MODAL_SIZE = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' } as const;

export const Modal: React.FC<{
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: Icon;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: keyof typeof MODAL_SIZE;
  ariaLabel?: string;
  /** Close on Esc (default true). Pass false when the page already owns an Esc handler. */
  escape?: boolean;
}> = ({ title, description, icon: Icon, onClose, children, footer, size = 'md', ariaLabel, escape = false }) => {
  useEffect(() => {
    if (!escape) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [escape, onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || (typeof title === 'string' ? title : undefined)}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim/55 backdrop-blur-[3px] p-0 sm:p-4 no-print"
    >
      <div
        className={`cf-pop w-full ${MODAL_SIZE[size]} max-h-[94vh] sm:max-h-[90vh] flex flex-col bg-surface border border-outline-variant rounded-t-3xl sm:rounded-2xl shadow-[var(--shadow-lg)]`}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-outline-variant shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            {Icon && (
              <span className="w-9 h-9 rounded-xl bg-primary-container text-primary flex items-center justify-center shrink-0">
                <Icon className="w-[18px] h-[18px]" />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-on-surface">{title}</h2>
              {description && <p className="text-[12.5px] text-on-surface-variant mt-0.5">{description}</p>}
            </div>
          </div>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        <div className="px-6 py-5 overflow-y-auto flex-1 min-h-0">{children}</div>
        {footer && (
          <div className="px-6 py-4 border-t border-outline-variant bg-surface-container-low rounded-b-2xl flex flex-wrap items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/** Right-hand slide-over panel. */
export const Drawer: React.FC<{
  title: React.ReactNode;
  description?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: 'md' | 'lg';
  escape?: boolean;
}> = ({ title, description, onClose, children, footer, width = 'md', escape = false }) => {
  useEffect(() => {
    if (!escape) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [escape, onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} className="fixed inset-0 z-50 no-print">
      <div className="absolute inset-0 bg-scrim/50 backdrop-blur-[2px]" onClick={onClose} />
      <aside
        className={`cf-drawer absolute right-0 top-0 h-full w-full ${
          width === 'lg' ? 'sm:max-w-[640px]' : 'sm:max-w-[480px]'
        } bg-surface border-l border-outline-variant shadow-[var(--shadow-lg)] flex flex-col`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-outline-variant shrink-0">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-on-surface truncate">{title}</h2>
            {description && <p className="text-[12.5px] text-on-surface-variant mt-0.5">{description}</p>}
          </div>
          <IconButton icon={X} label="Close panel" onClick={onClose} />
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-outline-variant bg-surface-container-low flex flex-wrap gap-2 justify-end shrink-0">{footer}</div>}
      </aside>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ title, message, confirmLabel, cancelLabel = 'Cancel', tone = 'primary', onConfirm, onCancel }) => (
  <Modal
    size="sm"
    title={title}
    onClose={onCancel}
    footer={
      <>
        <Button onClick={onCancel}>{cancelLabel}</Button>
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </>
    }
  >
    <p className="text-[13.5px] leading-relaxed text-on-surface-variant">{message}</p>
  </Modal>
);

/* ---------- Detail rows ---------- */

export const DetailList: React.FC<{ items: { label: string; value: React.ReactNode }[]; cols?: 1 | 2 }> = ({
  items,
  cols = 1,
}) => (
  <dl className={`grid gap-x-8 gap-y-4 ${cols === 2 ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
    {items.map((it) => (
      <div key={it.label} className="min-w-0">
        <dt className="text-[12px] text-on-surface-variant">{it.label}</dt>
        <dd className="text-[13.5px] font-medium text-on-surface mt-0.5 break-words">{it.value || '—'}</dd>
      </div>
    ))}
  </dl>
);

export const Notice: React.FC<{ tone?: Tone; icon?: Icon; title?: React.ReactNode; children: React.ReactNode }> = ({
  tone = 'info',
  icon: Icon,
  title,
  children,
}) => (
  <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-[12.5px] leading-relaxed ${BADGE[tone]}`}>
    {Icon && <Icon className="w-4 h-4 shrink-0 mt-0.5" />}
    <div className="min-w-0">
      {title && <p className="font-semibold">{title}</p>}
      <div className={title ? 'mt-0.5' : ''}>{children}</div>
    </div>
  </div>
);
