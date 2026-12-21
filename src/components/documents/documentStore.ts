import { useSyncExternalStore } from 'react';
import { DocumentRef } from '../../utils/documents/builders';

/**
 * Tiny global store so any screen can open the document preview with one call,
 * without threading state through AppContext.
 */
export interface DocumentPreviewRequest {
  ref: DocumentRef;
  autoPrint?: boolean;
}

let current: DocumentPreviewRequest | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openDocumentPreview(ref: DocumentRef, opts: { autoPrint?: boolean } = {}) {
  current = { ref, autoPrint: opts.autoPrint };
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
