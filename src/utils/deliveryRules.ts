import type { Invoice } from '../types';

export type DeliveryStatus = Invoice['deliveryStatus'];

/** Friendly names: Pending = Not Started, Scheduled = In Progress, Delivered = Completed. */
export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  Pending: 'Not Started',
  Scheduled: 'In Progress',
  Delivered: 'Delivered (Completed)',
  Overdue: 'Overdue',
};

export const MIN_PROGRESS_NOTE_LENGTH = 3;

export function hasProgressNote(note: string | undefined | null): boolean {
  return (note ?? '').trim().length >= MIN_PROGRESS_NOTE_LENGTH;
}

/**
 * Returns an error message when the requested delivery change is not allowed, otherwise null.
 *  - Every status save needs a written progress note.
 *  - Once Delivered, the status can never go back (not even for Admin).
 *  - Once Delivered, only Admin may correct the delivery date (status stays Delivered).
 */
export function validateDeliveryChange(params: {
  current: DeliveryStatus | undefined;
  next: DeliveryStatus;
  note: string | undefined | null;
  isAdmin: boolean;
}): string | null {
  const { current, next, note, isAdmin } = params;
  if (!hasProgressNote(note)) {
    return 'Write a progress note before saving this status.';
  }
  if (current === 'Delivered') {
    if (next !== 'Delivered') {
      return 'This is already Delivered. A delivered product cannot be moved back to Not Started or In Progress.';
    }
    if (!isAdmin) {
      return 'Delivery is confirmed and locked. Only Admin can correct the delivery date.';
    }
  }
  return null;
}
