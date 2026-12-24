import type { ReactElement } from 'react';
import { ModalSheet } from '@ui/components/ModalSheet';

interface ConfirmModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly message: string;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly danger?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmModalProps): ReactElement | null {
  return (
    <ModalSheet
      open={open}
      title={title}
      maxWidth={400}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn-sheet btn-sheet-secondary" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn-sheet ${danger ? 'btn-sheet-danger' : 'btn-sheet-primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="confirm-message">{message}</p>
    </ModalSheet>
  );
}
