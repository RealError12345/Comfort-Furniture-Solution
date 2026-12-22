import React, { useState } from 'react';
import { Button, Modal, inputCls } from '../ui';
import { useApp } from '../../context/AppContext';
import { DocumentRecord, buildDocument } from '../../utils/documents/builders';
import { createPdfBundle } from '../../utils/documents/share';
import { saveDocumentSnapshot } from '../../utils/documents/storage';
import { StoredDocumentKind } from '../../types';

/**
 * Deleting a document needs a reason. Before it is hidden, a copy of the PDF is kept in private
 * storage so the Admin can always inspect what was removed; the Admin is notified automatically.
 */
export const DeleteDocumentDialog: React.FC<{ record: DocumentRecord; onClose: () => void }> = ({ record, onClose }) => {
  const { invoices, showrooms, settings, serviceCharges, storedDocuments, phase2Ready, rememberStoredDocument, deleteStoredDocument, role, showToast } = useApp();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = reason.trim().length >= 3;

  const confirm = async () => {
    if (!valid || busy) return;
    if (!phase2Ready) {
      showToast('Document deletion needs the latest database update. Ask the Admin to run the Phase 2 migration.');
      return;
    }
    setBusy(true);
    try {
      const doc = buildDocument(record.ref, { invoices, showrooms, settings, serviceCharges });
      if (doc) {
        const bundle = await createPdfBundle(doc);
        const existing = storedDocuments.find((d) => d.docKey === record.key);
        const saved = await saveDocumentSnapshot({
          doc,
          bundle,
          docKey: record.key,
          kind: record.kind as StoredDocumentKind,
          showroomCode: record.showroomCode,
          invoiceId: record.invoiceId || undefined,
          invoiceNo: record.invoiceNo,
          customerName: record.customerName,
          existing,
        });
        if (saved) rememberStoredDocument(saved);
      }
      const ok = await deleteStoredDocument(record.key, reason.trim());
      if (ok) onClose();
    } catch {
      showToast('The document could not be deleted. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      size="sm"
      title={`Delete ${record.number}?`}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!valid || busy} onClick={() => void confirm()}>
            {busy ? 'Deleting…' : 'Delete document'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-[13.5px] leading-relaxed text-on-surface-variant">
        <p>
          This removes the document from the list. The invoice and payments themselves are not changed.{' '}
          {role === 'admin'
            ? 'A copy of the PDF stays in the Deleted documents archive.'
            : 'The Admin is notified straight away and can open a saved copy of the PDF.'}
        </p>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold text-on-surface">Reason for deleting (required)</span>
          <textarea
            className={`${inputCls} min-h-[84px] py-2`}
            value={reason}
            maxLength={300}
            autoFocus
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Wrong customer name, duplicate PDF"
          />
        </label>
      </div>
    </Modal>
  );
};
