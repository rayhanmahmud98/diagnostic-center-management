import React, { useEffect } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Inbox, Loader2, Search, X } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16834B] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
  const sizes =
    size === 'sm'
      ? 'px-3 py-1.5 text-xs min-h-[var(--control-height-sm)]'
      : 'px-4 py-2 text-sm min-h-[var(--control-height)]';
  const variants = {
    primary: 'bg-[#16834B] text-white hover:bg-[#126C3E] border border-[#16834B]',
    secondary: 'bg-white text-[#17251F] hover:bg-[#F7F9F8] border border-[#D5DFD9]',
    danger: 'bg-[#D92332] text-white hover:bg-[#B81C29] border border-[#D92332]',
    ghost: 'bg-transparent text-[#78847D] hover:bg-[#EAF4EE] hover:text-[#123C32] border border-transparent',
  };

  return (
    <button
      disabled={disabled || loading}
      className={`${base} ${sizes} ${variants[variant]} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

const STATUS_STYLE_MAP: Record<string, { bg: string; text: string; label?: string }> = {
  // Nominal / Completed / Released / Paid
  paid: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#16834B]', label: 'Paid' },
  released: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#16834B]', label: 'Released' },
  approved: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#16834B]', label: 'Approved' },
  verified: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#123C32]', label: 'Verified' },
  completed: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#16834B]', label: 'Completed' },
  active: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#16834B]', label: 'Active' },
  confirmed: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#16834B]', label: 'Confirmed' },
  succeeded: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#16834B]', label: 'Succeeded' },
  normal: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#16834B]', label: 'Normal' },
  negative: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#16834B]', label: 'Negative' },
  received_by_lab: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#123C32]', label: 'Received by Lab' },
  sample_received: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#123C32]', label: 'Sample Received' },

  // In Progress / Partial / Pending Clinical Actions
  partially_paid: { bg: 'bg-[#F2F6F4] border-[#C9DBD2]', text: 'text-[#123C32]', label: 'Partially Paid' },
  partially_refunded: { bg: 'bg-[#F2F6F4] border-[#C9DBD2]', text: 'text-[#123C32]', label: 'Partially Refunded' },
  waiting: { bg: 'bg-[#F7F9F8] border-[#E8EDE9]', text: 'text-[#78847D]', label: 'Waiting' },
  sample_waiting: { bg: 'bg-[#F7F9F8] border-[#E8EDE9]', text: 'text-[#78847D]', label: 'Sample Waiting' },
  collected: { bg: 'bg-[#EAF4EE] border-[#C9DBD2]', text: 'text-[#123C32]', label: 'Collected' },
  sample_collected: { bg: 'bg-[#EAF4EE] border-[#C9DBD2]', text: 'text-[#123C32]', label: 'Sample Collected' },
  in_lab: { bg: 'bg-[#F2F6F4] border-[#C9DBD2]', text: 'text-[#123C32]', label: 'In Lab' },
  processing: { bg: 'bg-[#F2F6F4] border-[#C9DBD2]', text: 'text-[#123C32]', label: 'Processing' },
  result_entered: { bg: 'bg-[#F2F6F4] border-[#C9DBD2]', text: 'text-[#123C32]', label: 'Result Entered' },
  result_submitted: { bg: 'bg-[#F2F6F4] border-[#BBDCC9]', text: 'text-[#123C32]', label: 'Pending Verification' },
  submitted: { bg: 'bg-[#F2F6F4] border-[#BBDCC9]', text: 'text-[#123C32]', label: 'Submitted' },
  amended: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'Amended' },
  scheduled: { bg: 'bg-[#F2F6F4] border-[#C9DBD2]', text: 'text-[#123C32]', label: 'Scheduled' },
  checked_in: { bg: 'bg-[#EAF4EE] border-[#BBDCC9]', text: 'text-[#123C32]', label: 'Checked In' },
  in_progress: { bg: 'bg-[#F2F6F4] border-[#C9DBD2]', text: 'text-[#123C32]', label: 'In Progress' },
  urgent: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'Urgent' },
  low: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'Low' },
  high: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'High' },
  recollection_required: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'Recollection Required' },
  superseded: { bg: 'bg-[#F7F9F8] border-[#E8EDE9]', text: 'text-[#78847D]', label: 'Superseded' },

  // Critical / Rejected / Unpaid / Cancelled
  unpaid: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'Unpaid' },
  critical: { bg: 'bg-[#FDF2F3] border-[#D92332]', text: 'text-[#D92332]', label: 'Critical' },
  stat: { bg: 'bg-[#FDF2F3] border-[#D92332]', text: 'text-[#D92332]', label: 'STAT' },
  rejected: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'Rejected' },
  cancelled: { bg: 'bg-[#F7F9F8] border-[#E8EDE9]', text: 'text-[#78847D]', label: 'Cancelled' },
  refunded: { bg: 'bg-[#F7F9F8] border-[#E8EDE9]', text: 'text-[#78847D]', label: 'Refunded' },
  failed: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'Failed' },
  abnormal: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'Abnormal' },
  positive: { bg: 'bg-[#FDF2F3] border-[#F4C4C8]', text: 'text-[#D92332]', label: 'Positive' },
  inactive: { bg: 'bg-[#F7F9F8] border-[#E8EDE9]', text: 'text-[#78847D]', label: 'Inactive' },
};

export function StatusBadge({ status, label }: { status?: string | null; label?: string }) {
  const safeStatus = typeof status === 'string' && status.trim() ? status : 'unknown';
  const key = safeStatus.toLowerCase();
  const style = STATUS_STYLE_MAP[key] || {
    bg: 'bg-[#F7F9F8] border-[#E8EDE9]',
    text: 'text-[#17251F]',
  };
  const display =
    label ||
    style.label ||
    safeStatus
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 ${style.bg} ${style.text}`}
    >
      {display}
    </span>
  );
}

export function FormField({
  label,
  required,
  error,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <label htmlFor={htmlFor} className="text-xs font-medium text-[#17251F] leading-snug">
        {label}
        {required && <span className="text-[#D92332] ml-0.5">*</span>}
      </label>
      {children}
      {hint && !error && <span className="text-xs text-[#78847D] leading-snug">{hint}</span>}
      {error && <span className="text-xs text-[#D92332] leading-snug">{error}</span>}
    </div>
  );
}

function hasExplicitWidthClass(className: string): boolean {
  return /(?:^|\s)(?:[a-z0-9-]+:)*w-/.test(className);
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className = '', ...props }, ref) => {
    const widthClass = hasExplicitWidthClass(className) ? '' : 'w-full';
    return (
      <input
        ref={ref}
        className={`${widthClass} min-w-0 rounded-lg border border-[#D5DFD9] bg-white px-3 py-2 text-sm text-[#17251F] placeholder:text-[#78847D] focus:border-[#16834B] focus:outline-none focus:ring-2 focus:ring-[#16834B]/15 disabled:bg-[#F7F9F8] disabled:text-[#78847D] min-h-[var(--control-height)] ${className}`}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className = '', children, ...props }, ref) => {
    const widthClass = hasExplicitWidthClass(className) ? '' : 'w-full';
    return (
      <select
        ref={ref}
        className={`${widthClass} min-w-0 rounded-lg border border-[#D5DFD9] bg-white px-3 py-2 text-sm text-[#17251F] focus:border-[#16834B] focus:outline-none focus:ring-2 focus:ring-[#16834B]/15 disabled:bg-[#F7F9F8] min-h-[var(--control-height)] ${className}`}
        {...props}
      >
        {children}
      </select>
    );
  }
);
Select.displayName = 'Select';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className = '', ...props }, ref) => (
    <textarea
      ref={ref}
      className={`w-full min-w-0 rounded-lg border border-[#D5DFD9] bg-white px-3 py-2 text-sm text-[#17251F] placeholder:text-[#78847D] focus:border-[#16834B] focus:outline-none focus:ring-2 focus:ring-[#16834B]/15 disabled:bg-[#F7F9F8] ${className}`}
      {...props}
    />
  )
);
Textarea.displayName = 'Textarea';

export function CheckboxField({
  checked,
  onChange,
  label,
  tone = 'default',
  className = '',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  tone?: 'default' | 'danger';
  className?: string;
}) {
  const accent = tone === 'danger' ? 'accent-[#D92332]' : 'accent-[#16834B]';
  const textTone = tone === 'danger' ? 'text-[#D92332] font-medium' : 'text-[#17251F]';
  return (
    <label className={`inline-flex items-center gap-2.5 text-sm cursor-pointer select-none ${textTone} ${className}`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className={`h-4 w-4 rounded border-[#D5DFD9] shrink-0 cursor-pointer ${accent}`}
      />
      <span className="leading-snug">{label}</span>
    </label>
  );
}

export function PageToolbar({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 ${className}`}>
      {children}
    </div>
  );
}

export interface TabOption<T extends string> {
  id: T;
  label: string;
}

export function TabGroup<T extends string>({
  tabs,
  value,
  onChange,
  className = '',
}: {
  tabs: ReadonlyArray<TabOption<T>>;
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={`inline-flex flex-wrap items-center gap-1 p-1 bg-[#E8EDE9]/80 border border-[#E8EDE9] rounded-lg max-w-full ${className}`}
    >
      {tabs.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`px-3.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              active
                ? 'bg-white text-[#123C32] font-semibold shadow-sm'
                : 'text-[#78847D] font-medium hover:text-[#17251F]'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function TableContainer({
  children,
  footer,
  className = '',
}: {
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`dcms-card overflow-hidden ${className}`}>
      <div className="overflow-x-auto">{children}</div>
      {footer}
    </div>
  );
}

export function ActionCell({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`inline-flex flex-nowrap items-center justify-end gap-1.5 whitespace-nowrap ${className}`}>
      {children}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-2xl',
  dismissible = true,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  dismissible?: boolean;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open || !dismissible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, dismissible, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="no-print fixed inset-0 z-[var(--z-modal)] flex items-start sm:items-center justify-center bg-[#123C32]/45 p-3 sm:p-4 overflow-y-auto"
    >
      <div
        className={`w-full ${maxWidth} rounded-xl border border-[#E8EDE9] bg-white shadow-[var(--shadow-modal)] my-auto flex flex-col max-h-[calc(100vh-1.5rem)] sm:max-h-[calc(100vh-2.5rem)]`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E8EDE9] px-5 sm:px-6 py-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#17251F] leading-snug">{title}</h2>
            {subtitle && <p className="text-xs text-[#78847D] mt-0.5 leading-snug">{subtitle}</p>}
          </div>
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${title}`}
              className="rounded-md p-1.5 text-[#78847D] hover:bg-[#F7F9F8] hover:text-[#17251F] shrink-0 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="p-5 sm:p-6 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

export function LoadingState({ message = 'Loading records...' }: { message?: string }) {
  return (
    <div className="dcms-card flex flex-col items-center justify-center py-14 px-6 text-center">
      <Loader2 className="h-6 w-6 animate-spin text-[#16834B] mb-3" />
      <p className="text-sm text-[#78847D]">{message}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="dcms-card flex flex-col items-center justify-center py-14 px-6 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#EAF4EE] text-[#16834B] mb-3">
        <Inbox className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold text-[#17251F]">{title}</h3>
      <p className="text-sm text-[#78847D] mt-1 max-w-md">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-[#F4C4C8] bg-[#FDF2F3] py-10 px-6 text-center">
      <AlertCircle className="h-6 w-6 text-[#D92332] mb-2" />
      <h3 className="text-sm font-semibold text-[#17251F]">Unable to load data</h3>
      <p className="text-sm text-[#78847D] mt-1 max-w-md">{message}</p>
      {onRetry && (
        <div className="mt-4">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        </div>
      )}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  subtext,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  tone?: 'default' | 'teal' | 'green' | 'amber' | 'rose' | 'red';
}) {
  const valueTone =
    tone === 'teal' || tone === 'green'
      ? 'text-[#16834B]'
      : tone === 'amber'
      ? 'text-[#123C32]'
      : tone === 'rose' || tone === 'red'
      ? 'text-[#D92332]'
      : 'text-[#17251F]';

  return (
    <div className="dcms-card px-5 py-4 h-full flex flex-col justify-between">
      <div>
        <p className="text-xs font-medium text-[#78847D] leading-snug">{label}</p>
        <p className={`mt-1.5 text-2xl font-semibold tracking-tight font-mono tabular-nums ${valueTone}`}>
          {value}
        </p>
      </div>
      {subtext && <p className="mt-1.5 text-xs text-[#78847D] leading-snug">{subtext}</p>}
    </div>
  );
}

export function SearchBar({
  value,
  onChange,
  placeholder = 'Search...',
  className = '',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={`relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-md ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#78847D]" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full min-w-0 rounded-lg border border-[#D5DFD9] bg-white pl-9 pr-3 py-2 text-sm text-[#17251F] placeholder:text-[#78847D] focus:border-[#16834B] focus:outline-none focus:ring-2 focus:ring-[#16834B]/15 min-h-[var(--control-height)]"
      />
    </div>
  );
}

export function PaginationControls({
  page,
  totalPages,
  total,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1 && total <= 20) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E8EDE9] bg-white px-4 py-3 text-xs text-[#78847D] rounded-b-xl">
      <span className="tabular-nums">
        Page {page} of {totalPages} · {total} records
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Next page"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
