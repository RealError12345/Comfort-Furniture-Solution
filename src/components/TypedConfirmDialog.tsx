import React, { useState } from 'react';
import { Button, Modal, inputCls } from './ui';

/**
 * Confirmation for permanent actions: the user must type the exact name of the thing
 * being deleted, so a stray click can never remove an account or showroom.
 */
export const TypedConfirmDialog: React.FC<{
  title: string;
  /** Explains what will and will not be deleted. */
  children: React.ReactNode;
  /** The text the user must type (e.g. the staff member's name). */
  expected: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}> = ({ title, children, expected, confirmLabel, busy = false, onConfirm, onCancel }) => {
  const [typed, setTyped] = useState('');
  const matches = typed.trim().toLowerCase() === expected.trim().toLowerCase();
  return (
    <Modal
      size="sm"
      title={title}
      onClose={busy ? () => undefined : onCancel}
      footer={
        <>
          <Button onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!matches || busy} onClick={() => void onConfirm()}>
            {busy ? 'Deleting…' : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-[13.5px] leading-relaxed text-on-surface-variant">
        <div>{children}</div>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold text-on-surface">
            Type <span className="font-mono">{expected}</span> to confirm
          </span>
          <input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className={inputCls}
            placeholder={expected}
            aria-label={`Type ${expected} to confirm`}
          />
        </label>
      </div>
    </Modal>
  );
};
