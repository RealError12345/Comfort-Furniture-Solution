import { useSyncExternalStore } from 'react';
import { DocumentRef } from '../../utils/documents/builders';
import { Invoice, StoredDocumentKind } from '../../types';
import { PaperDocument } from '../../utils/documents/model';

/**
 * Tiny global store so any screen can open the document preview with one call,
 * without threading state through AppContext.
 */
export interface AdhocDocument {
  doc: PaperDocument;
  /** Stable key for the stored copy, e.g. attendance:ATT-2026-12 */
  docKey: string;
  kind: StoredDocumentKind;
  showroomCode: string;
}

export interface DocumentPreviewRequest {
  /** A document derived from business records (invoice, receipt, service receipt …). */
  ref?: DocumentRef;
  /** A ready-made company report (attendance). Admin only. */
  adhoc?: AdhocDocument;
  autoPrint?: boolean;
}

let current: DocumentPreviewRequest | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openDocumentPreview(ref: DocumentRef, opts: { autoPrint?: boolean } = {}) {
  current = { ref, autoPrint: opts.autoPrint };
  emit();
}

export function openAdhocPreview(adhoc: AdhocDocument, opts: { autoPrint?: boolean } = {}) {
  current = { adhoc, autoPrint: opts.autoPrint };
  emit();
}

export function closeDocumentPreview() {
  current = null;
  emit();
}

export function useDocumentPreviewRequest(): DocumentPreviewRequest | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null
  );
}

/**
 * Advance payment typed on a not-yet-finalized invoice. Drafts cannot hold real payments (receipts are
 * issued on finalize), so the amount is remembered here and overlaid as a "pending" payment in previews
 * ONLY — it never reaches dashboards, revenue or the database until the invoice is finalized.
 */
export interface PlannedAdvance {
  amount: number;
  method: string;
}
const plannedAdvances = new Map<string, PlannedAdvance>();

export function setPlannedAdvance(invoiceId: string, advance: PlannedAdvance | null) {
  if (!advance || !(advance.amount > 0)) plannedAdvances.delete(invoiceId);
  else plannedAdvances.set(invoiceId, advance);
}

export function getPlannedAdvance(invoiceId: string): PlannedAdvance | undefined {
  return plannedAdvances.get(invoiceId);
}

/** Returns the invoice with the planned advance shown as a payment, for preview/PDF rendering only. */
export function withPlannedAdvance<T extends Invoice | undefined>(invoice: T): T {
  if (!invoice || invoice.status === 'Finalized' || invoice.payments.length > 0) return invoice;
  const planned =
    invoice.plannedAdvance && invoice.plannedAdvance.amount > 0
      ? invoice.plannedAdvance
      : plannedAdvances.get(invoice.id);
  if (!planned) return invoice;
  return {
    ...invoice,
    payments: [
      {
        id: 'preview-pay',
        receiptNo: 'PENDING',
        date: invoice.invoiceDate,
        amount: planned.amount,
        method: planned.method,
        stage: 'Advance',
        note: 'Advance payment — receipt is issued when the invoice is finalized.',
        recordedBy: invoice.staffName,
      },
    ],
  } as T;
}
