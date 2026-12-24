import type { ReactElement } from 'react';
import { IconAlert, IconCheck } from '@ui/components/Icons';

export interface ToastState {
  readonly id: number;
  readonly message: string;
  readonly tone?: 'default' | 'success' | 'error';
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

interface ToastProps {
  readonly toast: ToastState | null;
  readonly onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps): ReactElement | null {
  if (!toast) return null;

  return (
    <div
      key={toast.id}
      className={`toast toast-${toast.tone ?? 'default'}`}
      role="status"
      aria-live="polite"
    >
      <span className="toast-icon">
        {toast.tone === 'error' ? <IconAlert size={15} /> : <IconCheck size={15} />}
      </span>
      <span className="toast-msg">{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            toast.onAction?.();
            onDismiss();
          }}
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
}
