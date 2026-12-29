import React from 'react';
import { AlertTriangle } from 'lucide-react';

export interface Toast {
  id: number;
  message: string;
  leaving?: boolean;
}

/** Tick that draws itself. Without motion it is simply shown complete. */
export const DrawnCheck: React.FC = () => (
  <svg className="cf-tick w-4 h-4 text-success shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle pathLength={100} cx="12" cy="12" r="10" />
    <path pathLength={100} d="m7.5 12.5 3 3 6-6.5" />
  </svg>
);

/** Newest message at the bottom; older ones sit back above it. Tap one to dismiss it. */
export const ToastStack: React.FC<{
  toasts: Toast[];
  isError: (message: string) => boolean;
  onDismiss: (id: number) => void;
}> = ({ toasts, isError, onDismiss }) => (
  <div role="status" className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2 no-print max-w-[calc(100vw-2rem)] pointer-events-none">
    {toasts.map((toast, i) => {
      const depth = toasts.length - 1 - i;
      return (
        <button
          key={toast.id}
          type="button"
          onClick={() => onDismiss(toast.id)}
          style={{ scale: String(1 - depth * 0.04), opacity: 1 - depth * 0.18 }}
          className={`cf-pop cf-toast ${toast.leaving ? 'cf-toast-out' : ''} pointer-events-auto origin-bottom-right text-left px-4 py-3 rounded-xl bg-inverse-surface text-on-solid text-[13px] font-medium shadow-[var(--shadow-lg)] border border-inverse-border flex items-center gap-2.5`}
        >
          {isError(toast.message) ? <AlertTriangle className="w-4 h-4 text-error shrink-0" /> : <DrawnCheck />}
          <span>{toast.message}</span>
        </button>
      );
    })}
  </div>
);
