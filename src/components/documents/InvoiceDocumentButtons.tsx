import React, { useMemo } from 'react';
import { FileText, PenLine, Receipt, ShieldCheck, Truck } from 'lucide-react';
import { Invoice } from '../../types';
import { DocumentRecord, listDocumentRecords } from '../../utils/documents/builders';
import { DocumentKind } from '../../utils/documents/model';
import { Button } from '../ui';
import { openDocumentPreview } from './documentStore';

const ICON: Record<DocumentKind, React.ComponentType<{ className?: string }>> = {
  invoice: FileText,
  quotation: PenLine,
  receipt: Receipt,
  challan: Truck,
  warranty: ShieldCheck,
  service_receipt: Receipt,
};

const labelFor = (r: DocumentRecord) => {
  switch (r.kind) {
    case 'invoice':
      return 'Invoice PDF';
    case 'quotation':
      return 'Quotation PDF';
    case 'receipt':
      return `Receipt ${r.number}`;
    case 'challan':
      return 'Delivery challan';
    case 'service_receipt':
      return `Service receipt ${r.number}`;
    default:
      return `Warranty ${r.number}`;
  }
};

/** Preview / download / print / share entry points for every document available on one invoice. */
export const InvoiceDocumentButtons: React.FC<{
  invoice: Invoice;
  kinds?: DocumentKind[];
  size?: 'sm' | 'md';
  emptyText?: string;
}> = ({ invoice, kinds, size = 'sm', emptyText }) => {
  const records = useMemo(
    () => listDocumentRecords([invoice]).filter((r) => !kinds || kinds.includes(r.kind)),
    [invoice, kinds]
  );
  if (records.length === 0) {
    return emptyText ? <p className="text-[12.5px] text-on-surface-variant">{emptyText}</p> : null;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {records.map((r) => (
        <Button key={r.key} size={size} icon={ICON[r.kind]} onClick={() => openDocumentPreview(r.ref)}>
          {labelFor(r)}
        </Button>
      ))}
    </div>
  );
};
