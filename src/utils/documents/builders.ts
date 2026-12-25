import { computeInvoiceTotals, formatNumber, formatShortDate } from '../../data/seedData';
import { AttendanceRecord, CompanySettings, Invoice, PaymentRecord, ServiceChargeRecord, ServicePaymentEntry, Showroom, StaffMember } from '../../types';
import { formatOtherItemStaffReference, formatWarrantyLabel, getEffectiveWarrantyMonths } from '../otherProducts';
import { calculateWarrantyExpiryIso, formatWarrantyDateLabel } from '../warranty';
import { DOCUMENT_KIND_LABEL, DocCell, DocSection, DocTone, DocumentKind, PaperDocument } from './model';

/* ==========================================================================
   Documents are DERIVED from existing business records (invoices, payments,
   deliveries, per-item warranty). Nothing is duplicated or stored separately,
   so the document history can never drift from the real data.
   ========================================================================== */

export interface DocumentRef {
  kind: DocumentKind;
  invoiceId: string;
  /** Receipts: the payment this receipt belongs to. */
  paymentId?: string;
  /** Warranty certificates: the order form / direct item the certificate covers. */
  itemId?: string;
  /** Service receipts: the service charge (invoiceId is '' for these; paymentId is the service payment). */
  serviceChargeId?: string;
}

export interface DocumentContext {
  invoices: Invoice[];
  showrooms: Showroom[];
  settings: CompanySettings;
  /** Needed only for service receipts. */
  serviceCharges?: ServiceChargeRecord[];
}

export interface DocumentRecord {
  key: string;
  ref: DocumentRef;
  kind: DocumentKind;
  number: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  invoiceId: string;
  invoiceNo: string;
  /** Business date of the underlying record (not the print time). */
  date: string;
  createdBy: string;
  showroomCode: string;
  voided: boolean;
}

export const refKey = (ref: DocumentRef) =>
  [ref.kind, ref.invoiceId, ref.paymentId ?? '', ref.itemId ?? '', ref.serviceChargeId ?? ''].join(':').replace(/:+$/, '');

/* ---------- Item helpers ---------- */

export interface InvoiceItemLine {
  id: string;
  label: string;
  title: string;
  sub: string[];
  qty: number;
  unitPrice: number;
  lineTotal: number;
  warrantyMonths: number;
  deliveryStatus: string;
  deliveryDate: string;
}

function resolveDelivery(
  invoice: Invoice,
  item: { deliveryStatus?: string; actualDeliveryDate?: string }
): { status: string; date: string } {
  const status = item.deliveryStatus || invoice.deliveryStatus;
  const date =
    item.actualDeliveryDate ||
    (item.deliveryStatus === 'Delivered' ? invoice.actualDeliveryDate || '' : '') ||
    (invoice.deliveryStatus === 'Delivered' ? invoice.actualDeliveryDate || '' : '');
  return { status, date };
}

export function getInvoiceItemLines(invoice: Invoice): InvoiceItemLine[] {
  const lines: InvoiceItemLine[] = [];
  invoice.forms.forEach((form, idx) => {
    const isBed = form.formType === 'bed';
    const qty = Math.max(1, Number(form.quantity) || 1);
    const unitPrice = Number(form.unitPrice) || 0;
    const specLine = isBed
      ? `${form.length} × ${form.width} · ${form.legType} · ${form.fabricBody}`
      : `${form.sofaDetails.size} · ${form.divanSpec.position} Divan · ${form.fabricBody}`;
    const title = form.productTitle?.trim() || form.productName;
    const sub = [form.productType];
    if (form.productTitle?.trim() && form.productTitle.trim() !== form.productName) sub.push(`Model: ${form.productName}`);
    sub.push(specLine);
    if (form.description?.trim()) sub.push(form.description.trim());
    if (form.additionalSpecs?.trim()) sub.push(`Specs: ${form.additionalSpecs.trim()}`);
    if (form.productNotes?.trim()) sub.push(`Note: ${form.productNotes.trim()}`);
    const del = resolveDelivery(invoice, form);
    lines.push({
      id: form.id,
      label: isBed ? `Bed Order Form #${idx + 1}` : `Sofa Order Form #${idx + 1}`,
      title,
      sub,
      qty,
      unitPrice,
      lineTotal: unitPrice * qty,
      warrantyMonths: getEffectiveWarrantyMonths(form),
      deliveryStatus: del.status,
      deliveryDate: del.date,
    });
  });
  (invoice.otherItems || []).forEach((item, idx) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const unitPrice = Number(item.unitPrice) || 0;
    const sub: string[] = [item.category];
    if (item.description?.trim()) sub.push(item.description.trim());
    const ref = formatOtherItemStaffReference(item);
    if (ref) sub.push(`Referred by: ${ref}`);
    const del = resolveDelivery(invoice, item);
    lines.push({
      id: item.id,
      label: `${item.category} #${idx + 1}`,
      title: item.productName,
      sub,
      qty,
      unitPrice,
      lineTotal: unitPrice * qty,
      warrantyMonths: getEffectiveWarrantyMonths(item),
      deliveryStatus: del.status,
      deliveryDate: del.date,
    });
  });
  return lines;
}

/* ---------- Shared pieces ---------- */

const generatedStamp = () =>
  new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const safeFile = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'document';

function brandFor(ctx: DocumentContext, invoice: Invoice): PaperDocument['brand'] {
  return brandForShowroom(ctx, invoice.showroomCode);
}

function brandForShowroom(ctx: DocumentContext, showroomCode: string): PaperDocument['brand'] {
  const sr = ctx.showrooms.find((s) => s.code === showroomCode);
  const lines: string[] = [];
  if (sr) {
    lines.push(`${sr.name} (${sr.code})`);
    if (sr.address) lines.push(sr.address);
    const contact = [sr.phone && `Tel: ${sr.phone}`, sr.email].filter(Boolean).join(' · ');
    if (contact) lines.push(contact);
  } else {
    const contact = [ctx.settings.headOfficePhone && `Tel: ${ctx.settings.headOfficePhone}`, ctx.settings.headOfficeEmail]
      .filter(Boolean)
      .join(' · ');
    if (contact) lines.push(contact);
  }
  return { name: ctx.settings.companyName, tagline: ctx.settings.tagline || undefined, lines };
}

const customerLines = (invoice: Invoice) =>
  [invoice.customerName, invoice.customerPhone && `Phone: ${invoice.customerPhone}`, invoice.customerAddress, invoice.customerEmail].filter(
    (v): v is string => Boolean(v && String(v).trim())
  );

const bdt = (n: number) => formatNumber(n);

function itemsTable(lines: InvoiceItemLine[], title: string): DocSection {
  return {
    type: 'table',
    title,
    columns: [
      { header: '#', align: 'center', weight: 0.5 },
      { header: 'Item', weight: 5 },
      { header: 'Qty', align: 'center', weight: 0.8 },
      { header: 'Unit price', align: 'right', weight: 1.7 },
      { header: 'Amount (BDT)', align: 'right', weight: 1.9 },
    ],
    rows: lines.map((l, i) => [
      String(i + 1),
      { text: l.title, bold: true, sub: [...l.sub, `Warranty: ${formatWarrantyLabel(l.warrantyMonths)}`] },
      String(l.qty),
      bdt(l.unitPrice),
      { text: bdt(l.lineTotal), bold: true },
    ]),
    emptyText: 'No items on this order.',
  };
}

function totalsRows(invoice: Invoice, withPayments: boolean): Extract<DocSection, { type: 'totals' }>['rows'] {
  const t = computeInvoiceTotals(invoice);
  const rows: Extract<DocSection, { type: 'totals' }>['rows'] = [{ label: 'Subtotal', value: bdt(t.subtotal) }];
  if (invoice.vatRate) rows.push({ label: `VAT (${invoice.vatRate}%)`, value: bdt(t.vatAmount) });
  if (invoice.deliveryFee) rows.push({ label: 'Delivery fee', value: bdt(invoice.deliveryFee) });
  if (invoice.discount) rows.push({ label: 'Discount', value: `- ${bdt(invoice.discount)}` });
  rows.push({ label: 'Grand total', value: `BDT ${bdt(t.grandTotal)}`, strong: true });
  if (withPayments) {
    rows.push({ label: 'Amount paid', value: bdt(t.paidAmount), tone: 'success' });
    rows.push({ label: 'Balance due', value: bdt(t.dueAmount), tone: t.dueAmount > 0 ? 'warning' : 'success' });
  }
  return rows;
}

function paymentsTable(invoice: Invoice): DocSection {
  return {
    type: 'table',
    title: 'Payments received',
    columns: [
      { header: 'Receipt no.', weight: 2.2 },
      { header: 'Date', weight: 1.8 },
      { header: 'Method', weight: 2.2 },
      { header: 'Received by', weight: 1.8 },
      { header: 'Amount (BDT)', align: 'right', weight: 1.7 },
    ],
    rows: invoice.payments.map((p) => [
      p.receiptNo,
      p.date,
      { text: p.method, sub: p.stage ? [p.stage] : undefined },
      p.recordedBy,
      { text: bdt(p.amount), bold: true },
    ]),
    emptyText: 'No payments recorded yet.',
  };
}

const paymentTone = (s: 'Paid' | 'Partially Paid' | 'Due'): DocTone =>
  s === 'Paid' ? 'success' : s === 'Partially Paid' ? 'warning' : 'error';

/* ---------- Individual documents ---------- */

function buildInvoice(invoice: Invoice, ctx: DocumentContext): PaperDocument {
  const totals = computeInvoiceTotals(invoice);
  const sr = ctx.showrooms.find((s) => s.code === invoice.showroomCode);
  const notes: string[] = [];
  if (invoice.paymentNotes?.trim()) notes.push(`Payment notes: ${invoice.paymentNotes.trim()}`);
  if (invoice.voided) notes.push(`This invoice was voided${invoice.voidReason ? `: ${invoice.voidReason}` : '.'}`);
  const sections: DocSection[] = [
    itemsTable(getInvoiceItemLines(invoice), 'Order summary'),
    { type: 'totals', rows: totalsRows(invoice, true) },
  ];
  if (invoice.payments.length) sections.push(paymentsTable(invoice));
  if (notes.length) sections.push({ type: 'text', title: 'Notes', lines: notes });
  return {
    kind: 'invoice',
    paper: 'a4',
    title: 'Sales Invoice',
    number: invoice.invoiceNo,
    fileName: `${safeFile(invoice.invoiceNo)}-invoice.pdf`,
    brand: brandFor(ctx, invoice),
    meta: [
      { label: 'Invoice no.', value: invoice.invoiceNo },
      { label: 'Invoice date', value: formatShortDate(invoice.invoiceDate) },
      { label: 'Expected delivery', value: formatShortDate(invoice.expectedDeliveryDate) },
      { label: 'Payment status', value: totals.paymentStatus },
    ],
    badge: invoice.voided ? { text: 'VOID', tone: 'error' } : { text: totals.paymentStatus.toUpperCase(), tone: paymentTone(totals.paymentStatus) },
    parties: [
      { title: 'Customer', lines: customerLines(invoice) },
      {
        title: 'Order reference',
        lines: [
          sr ? `${sr.name} (${sr.code})` : invoice.showroomCode,
          `Salesperson: ${invoice.staffName}`,
          `Delivery: ${invoice.deliveryStatus}`,
        ],
      },
    ],
    sections,
    signatures: ['Customer signature', 'Authorized signature'],
    generatedAt: generatedStamp(),
    author: invoice.createdBy || invoice.staffName,
  };
}

function buildQuotation(invoice: Invoice, ctx: DocumentContext): PaperDocument {
  const sr = ctx.showrooms.find((s) => s.code === invoice.showroomCode);
  const number = `QT-${invoice.invoiceNo}`;
  return {
    kind: 'quotation',
    paper: 'a4',
    title: 'Quotation',
    number,
    fileName: `${safeFile(number)}-quotation.pdf`,
    brand: brandFor(ctx, invoice),
    meta: [
      { label: 'Quotation no.', value: number },
      { label: 'Date', value: formatShortDate(invoice.invoiceDate) },
      { label: 'Prepared by', value: invoice.createdBy || invoice.staffName },
    ],
    badge: { text: 'NOT AN INVOICE', tone: 'warning' },
    parties: [
      { title: 'Prepared for', lines: customerLines(invoice) },
      { title: 'Showroom', lines: [sr ? `${sr.name} (${sr.code})` : invoice.showroomCode, `Salesperson: ${invoice.staffName}`] },
    ],
    sections: [
      itemsTable(getInvoiceItemLines(invoice), 'Quoted items'),
      { type: 'totals', rows: totalsRows(invoice, false) },
      {
        type: 'text',
        title: 'Notes',
        lines: [
          'This quotation is an estimate prepared from a draft order. It is not an invoice and does not confirm an order or reserve stock.',
          ...(invoice.additionalDetails?.customerRequests?.trim()
            ? [`Customer requests: ${invoice.additionalDetails.customerRequests.trim()}`]
            : []),
        ],
      },
    ],
    signatures: ['Customer acceptance', 'Authorized signature'],
    generatedAt: generatedStamp(),
    author: invoice.createdBy || invoice.staffName,
  };
}

function buildReceipt(invoice: Invoice, payment: PaymentRecord, ctx: DocumentContext): PaperDocument {
  const totals = computeInvoiceTotals(invoice);
  const sr = ctx.showrooms.find((s) => s.code === invoice.showroomCode);
  const details: Array<{ label: string; value: string }> = [
    { label: 'Payment date', value: payment.date },
    { label: 'Payment method', value: payment.method },
  ];
  if (payment.stage) details.push({ label: 'Payment type', value: payment.stage });
  details.push({ label: 'Received by', value: payment.recordedBy });
  if (payment.note?.trim()) details.push({ label: 'Note', value: payment.note.trim() });
  return {
    kind: 'receipt',
    paper: 'a5',
    title: 'Payment Receipt',
    number: payment.receiptNo,
    fileName: `${safeFile(payment.receiptNo)}-receipt.pdf`,
    brand: brandFor(ctx, invoice),
    meta: [
      { label: 'Receipt no.', value: payment.receiptNo },
      { label: 'Invoice no.', value: invoice.invoiceNo },
      { label: 'Date', value: payment.date },
    ],
    badge: invoice.voided ? { text: 'INVOICE VOIDED', tone: 'error' } : undefined,
    parties: [
      { title: 'Received from', lines: customerLines(invoice) },
      { title: 'Against invoice', lines: [invoice.invoiceNo, sr ? `${sr.name} (${sr.code})` : invoice.showroomCode, `Dated ${formatShortDate(invoice.invoiceDate)}`] },
    ],
    sections: [
      { type: 'details', title: 'Payment details', items: details },
      {
        type: 'totals',
        rows: [
          { label: 'Invoice total', value: bdt(totals.grandTotal) },
          { label: 'Total paid to date', value: bdt(totals.paidAmount), tone: 'success' },
          { label: 'Balance due', value: bdt(totals.dueAmount), tone: totals.dueAmount > 0 ? 'warning' : 'success' },
          { label: 'Amount received', value: `BDT ${bdt(payment.amount)}`, strong: true },
        ],
      },
      { type: 'text', lines: ['Totals reflect all payments recorded on the invoice at the time this receipt was generated.'] },
    ],
    signatures: ['Customer', 'Received by'],
    generatedAt: generatedStamp(),
    author: payment.recordedBy,
  };
}

function buildChallan(invoice: Invoice, ctx: DocumentContext): PaperDocument {
  const totals = computeInvoiceTotals(invoice);
  const sr = ctx.showrooms.find((s) => s.code === invoice.showroomCode);
  const number = `DC-${invoice.invoiceNo}`;
  const lines = getInvoiceItemLines(invoice);
  const delivered = invoice.deliveryStatus === 'Delivered';
  const notes: string[] = [];
  if (invoice.deliveryNotes?.trim()) notes.push(`Delivery notes: ${invoice.deliveryNotes.trim()}`);
  if (invoice.additionalDetails?.deliveryInstructions?.trim())
    notes.push(`Delivery instructions: ${invoice.additionalDetails.deliveryInstructions.trim()}`);
  const meta = [
    { label: 'Challan no.', value: number },
    { label: 'Invoice no.', value: invoice.invoiceNo },
    {
      label: delivered ? 'Delivered on' : 'Expected delivery',
      value: formatShortDate(delivered ? invoice.actualDeliveryDate || invoice.expectedDeliveryDate : invoice.expectedDeliveryDate),
    },
  ];
  if (invoice.deliveryTime) meta.push({ label: 'Delivery time', value: invoice.deliveryTime });
  meta.push({ label: 'Balance due', value: `BDT ${bdt(totals.dueAmount)}` });
  return {
    kind: 'challan',
    paper: 'a4',
    title: 'Delivery Challan',
    number,
    fileName: `${safeFile(number)}-challan.pdf`,
    brand: brandFor(ctx, invoice),
    meta,
    badge: {
      text: invoice.deliveryStatus.toUpperCase(),
      tone: delivered ? 'success' : invoice.deliveryStatus === 'Overdue' ? 'error' : 'warning',
    },
    parties: [
      { title: 'Deliver to', lines: customerLines(invoice) },
      { title: 'Dispatched from', lines: [sr ? `${sr.name} (${sr.code})` : invoice.showroomCode, ...(sr?.address ? [sr.address] : [])] },
    ],
    sections: [
      {
        type: 'table',
        title: 'Items for delivery',
        columns: [
          { header: '#', align: 'center', weight: 0.5 },
          { header: 'Item', weight: 5 },
          { header: 'Qty', align: 'center', weight: 0.8 },
          { header: 'Delivery status', weight: 2 },
        ],
        rows: lines.map((l, i) => [
          String(i + 1),
          { text: l.title, bold: true, sub: l.sub.slice(0, 3) },
          String(l.qty),
          {
            text: l.deliveryStatus,
            tone: l.deliveryStatus === 'Delivered' ? 'success' : l.deliveryStatus === 'Overdue' ? 'error' : 'neutral',
            sub: l.deliveryDate ? [formatShortDate(l.deliveryDate)] : undefined,
          } as DocCell,
        ]),
        emptyText: 'No items on this order.',
      },
      ...(notes.length ? [{ type: 'text', title: 'Notes', lines: notes } as DocSection] : []),
      {
        type: 'text',
        lines: ['Please inspect the goods on delivery. Sign below to confirm the items listed above were received in good condition.'],
      },
    ],
    signatures: ['Received by (customer)', 'Delivered by'],
    generatedAt: generatedStamp(),
    author: invoice.createdBy || invoice.staffName,
  };
}

function buildWarranty(invoice: Invoice, itemId: string, ctx: DocumentContext): PaperDocument | null {
  const lines = getInvoiceItemLines(invoice);
  const seq = lines.findIndex((l) => l.id === itemId);
  if (seq < 0) return null;
  const line = lines[seq];
  if (line.warrantyMonths <= 0 || !line.deliveryDate) return null;
  const expiry = calculateWarrantyExpiryIso(line.deliveryDate, line.warrantyMonths);
  const number = `WC-${invoice.invoiceNo}-${seq + 1}`;
  const sr = ctx.showrooms.find((s) => s.code === invoice.showroomCode);
  return {
    kind: 'warranty',
    paper: 'a4',
    title: 'Warranty Certificate',
    number,
    fileName: `${safeFile(number)}-warranty.pdf`,
    brand: brandFor(ctx, invoice),
    meta: [
      { label: 'Certificate no.', value: number },
      { label: 'Invoice no.', value: invoice.invoiceNo },
      { label: 'Coverage starts', value: formatWarrantyDateLabel(line.deliveryDate) },
    ],
    parties: [
      { title: 'Issued to', lines: customerLines(invoice) },
      { title: 'Issued by', lines: [sr ? `${sr.name} (${sr.code})` : invoice.showroomCode, ...(sr?.address ? [sr.address] : [])] },
    ],
    sections: [
      {
        type: 'details',
        title: 'Covered product',
        items: [
          { label: 'Product', value: line.title },
          { label: 'Quantity', value: String(line.qty) },
          { label: 'Specification', value: line.sub.join(' · ') },
          { label: 'Invoice date', value: formatShortDate(invoice.invoiceDate) },
        ],
      },
      {
        type: 'details',
        title: 'Warranty coverage',
        items: [
          { label: 'Warranty period', value: formatWarrantyLabel(line.warrantyMonths) },
          { label: 'Coverage start (delivery date)', value: formatWarrantyDateLabel(line.deliveryDate) },
          { label: 'Coverage expiry', value: formatWarrantyDateLabel(expiry) },
        ],
      },
      {
        type: 'text',
        title: 'Warranty terms',
        lines: [
          ctx.settings.warrantyNote?.trim() ||
            'This warranty covers the product listed above from its delivery date for the stated period.',
          'Please keep this certificate together with your invoice. Present both when requesting warranty service.',
        ],
      },
    ],
    signatures: ['Customer', 'Authorized signature & stamp'],
    generatedAt: generatedStamp(),
    author: invoice.createdBy || invoice.staffName,
  };
}

/** Builds the printable document for a reference, or null if it cannot be produced from current records. */

/* ---------- Service charge receipts ---------- */

/** Chronological order of payments on a service charge (oldest first) — receipts are numbered in this order. */
function orderedServicePayments(charge: ServiceChargeRecord): ServicePaymentEntry[] {
  return [...charge.payments].sort(
    (a, b) =>
      (a.date || '').localeCompare(b.date || '') ||
      (a.createdAtIso || '').localeCompare(b.createdAtIso || '') ||
      a.id.localeCompare(b.id)
  );
}

/** e.g. SVC-DHK-0004 -> SVR-DHK-0004-2 for the second payment taken. */
export function serviceReceiptNumber(charge: ServiceChargeRecord, paymentId: string): string {
  const idx = orderedServicePayments(charge).findIndex((p) => p.id === paymentId);
  return `SVR-${charge.id.replace(/^SVC-/, '')}-${idx >= 0 ? idx + 1 : 1}`;
}

function buildServiceReceipt(charge: ServiceChargeRecord, payment: ServicePaymentEntry, ctx: DocumentContext): PaperDocument {
  const number = serviceReceiptNumber(charge, payment.id);
  const ordered = orderedServicePayments(charge);
  const upToThis = ordered.slice(0, ordered.findIndex((p) => p.id === payment.id) + 1);
  const paidToDate = upToThis.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, charge.chargeAmount - paidToDate);
  const sr = ctx.showrooms.find((s) => s.code === charge.showroomCode);
  const details: Array<{ label: string; value: string }> = [
    { label: 'Payment date', value: formatShortDate(payment.date) },
    { label: 'Payment method', value: payment.method },
    { label: 'Received by', value: payment.recordedBy },
  ];
  if (payment.note?.trim()) details.push({ label: 'Note', value: payment.note.trim() });
  return {
    kind: 'service_receipt',
    paper: 'a5',
    title: 'Service Charge Receipt',
    number,
    fileName: `${safeFile(number)}-service-receipt.pdf`,
    brand: brandForShowroom(ctx, charge.showroomCode),
    meta: [
      { label: 'Receipt no.', value: number },
      { label: 'Service ref.', value: charge.id },
      { label: 'Complaint', value: charge.complaintId },
      { label: 'Date', value: formatShortDate(payment.date) },
    ],
    badge: remaining <= 0 ? { text: 'PAID IN FULL', tone: 'success' } : { text: 'PARTLY PAID', tone: 'warning' },
    parties: [
      { title: 'Received from', lines: [charge.customerName, charge.customerPhone && `Phone: ${charge.customerPhone}`].filter(Boolean) as string[] },
      {
        title: 'Service for',
        lines: [charge.productName, `Invoice ${charge.invoiceNo}`, sr ? `${sr.name} (${sr.code})` : charge.showroomCode].filter(Boolean),
      },
    ],
    sections: [
      { type: 'text', title: 'Service description', lines: [charge.description || 'Warranty service visit charge'] },
      { type: 'details', title: 'Payment details', items: details },
      {
        type: 'totals',
        rows: [
          { label: 'Service charge', value: bdt(charge.chargeAmount) },
          { label: 'Paid to date', value: bdt(paidToDate), tone: 'success' },
          { label: 'Balance due', value: bdt(remaining), tone: remaining > 0 ? 'warning' : 'success' },
          { label: 'Amount received', value: `BDT ${bdt(payment.amount)}`, strong: true },
        ],
      },
      {
        type: 'text',
        lines: [
          'This is a receipt for a warranty service charge. It is separate from the furniture invoice and is not part of the invoice total.',
        ],
      },
    ],
    signatures: ['Customer', 'Received by'],
    generatedAt: generatedStamp(),
    author: payment.recordedBy,
  };
}

/** Receipts for every service charge payment (shown in the Document Center). */
export function listServiceReceiptRecords(charges: ServiceChargeRecord[], invoices: Invoice[]): DocumentRecord[] {
  const out: DocumentRecord[] = [];
  for (const charge of charges) {
    const inv = invoices.find((i) => i.invoiceNo === charge.invoiceNo);
    for (const p of orderedServicePayments(charge)) {
      const ref: DocumentRef = { kind: 'service_receipt', invoiceId: '', paymentId: p.id, serviceChargeId: charge.id };
      out.push({
        key: refKey(ref),
        ref,
        kind: 'service_receipt',
        number: serviceReceiptNumber(charge, p.id),
        customerId: inv?.customerId || '',
        customerName: charge.customerName,
        customerPhone: charge.customerPhone,
        invoiceId: inv?.id || '',
        invoiceNo: charge.invoiceNo,
        date: p.date,
        createdBy: p.recordedBy,
        showroomCode: charge.showroomCode,
        voided: false,
      });
    }
  }
  return out;
}

/* ---------- Attendance reports ---------- */

export interface AttendanceSummaryRow {
  staffId: string;
  name: string;
  showroomCode: string;
  workingDays: number;
  present: number;
  halfDay: number;
  leave: number;
  absent: number;
  flagged: number;
}

const monthLabel = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
};

/** Company-wide monthly attendance summary (all staff on one PDF). */
export function buildAttendanceSummaryDocument(
  month: string,
  rows: AttendanceSummaryRow[],
  ctx: DocumentContext,
  author: string
): PaperDocument {
  const number = `ATT-${month}`;
  const totalPresent = rows.reduce((s, r) => s + r.present + r.halfDay * 0.5, 0);
  return {
    kind: 'report',
    paper: 'a4',
    title: 'Monthly Attendance Summary',
    number,
    fileName: `${number}-attendance-summary.pdf`,
    brand: { name: ctx.settings.companyName, tagline: ctx.settings.tagline || undefined, lines: ['All showrooms'] },
    meta: [
      { label: 'Month', value: monthLabel(month) },
      { label: 'Staff', value: String(rows.length) },
      { label: 'Working days', value: String(rows[0]?.workingDays ?? 0) },
    ],
    parties: [],
    sections: [
      {
        type: 'table',
        title: 'Presence by staff member',
        columns: [
          { header: '#', align: 'center', weight: 0.5 },
          { header: 'Staff', weight: 3 },
          { header: 'Showroom', align: 'center', weight: 1.2 },
          { header: 'Present', align: 'center', weight: 1 },
          { header: 'Half day', align: 'center', weight: 1 },
          { header: 'Leave', align: 'center', weight: 1 },
          { header: 'Absent', align: 'center', weight: 1 },
          { header: 'Attendance', align: 'right', weight: 1.3 },
        ],
        rows: rows.map((r, i) => [
          String(i + 1),
          { text: r.name, bold: true },
          r.showroomCode,
          { text: String(r.present), tone: 'success' as DocTone },
          String(r.halfDay),
          String(r.leave),
          { text: String(r.absent), tone: (r.absent > 0 ? 'error' : 'neutral') as DocTone },
          { text: r.workingDays > 0 ? `${Math.round(((r.present + r.halfDay * 0.5) / r.workingDays) * 100)}%` : '—', bold: true },
        ]),
        emptyText: 'No staff accounts.',
      },
      {
        type: 'text',
        lines: [
          `Working days exclude each staff member’s weekly off days. Total present-days across staff: ${totalPresent}.`,
          'Days with no check-in are counted as absent. Check-ins rejected on review also count as absent.',
        ],
      },
    ],
    generatedAt: generatedStamp(),
    author,
  };
}

export interface AttendanceDayRow {
  date: string;
  weekday: string;
  label: string;
  tone: DocTone;
  detail: string;
}

/** One staff member's month: summary plus a day-by-day list. */
export function buildAttendanceStaffDocument(
  month: string,
  member: Pick<StaffMember, 'name' | 'showroomCode' | 'email'>,
  summary: AttendanceSummaryRow,
  days: AttendanceDayRow[],
  ctx: DocumentContext,
  author: string
): PaperDocument {
  const slug = member.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'staff';
  const number = `ATT-${month}-${slug}`;
  return {
    kind: 'report',
    paper: 'a4',
    title: 'Staff Attendance Report',
    number,
    fileName: `${number}.pdf`,
    brand: brandForShowroom(ctx, member.showroomCode),
    meta: [
      { label: 'Month', value: monthLabel(month) },
      { label: 'Staff', value: member.name },
      { label: 'Showroom', value: member.showroomCode || '—' },
    ],
    parties: [],
    sections: [
      {
        type: 'details',
        title: 'Month at a glance',
        items: [
          { label: 'Working days', value: String(summary.workingDays) },
          { label: 'Present', value: String(summary.present) },
          { label: 'Half days', value: String(summary.halfDay) },
          { label: 'On leave', value: String(summary.leave) },
          { label: 'Absent', value: String(summary.absent) },
          {
            label: 'Attendance',
            value: summary.workingDays > 0 ? `${Math.round(((summary.present + summary.halfDay * 0.5) / summary.workingDays) * 100)}%` : '—',
          },
        ],
      },
      {
        type: 'table',
        title: 'Day by day',
        columns: [
          { header: 'Date', weight: 1.6 },
          { header: 'Day', weight: 1.2 },
          { header: 'Status', weight: 1.6 },
          { header: 'Details', weight: 4 },
        ],
        rows: days.map((d) => [d.date, d.weekday, { text: d.label, bold: true, tone: d.tone }, d.detail]),
        emptyText: 'No days to show.',
      },
    ],
    generatedAt: generatedStamp(),
    author,
  };
}

export function buildDocument(ref: DocumentRef, ctx: DocumentContext): PaperDocument | null {
  if (ref.kind === 'service_receipt') {
    const charge = (ctx.serviceCharges || []).find((c) => c.id === ref.serviceChargeId);
    const payment = charge?.payments.find((p) => p.id === ref.paymentId);
    return charge && payment ? buildServiceReceipt(charge, payment, ctx) : null;
  }
  const invoice = ctx.invoices.find((i) => i.id === ref.invoiceId);
  if (!invoice) return null;
  switch (ref.kind) {
    case 'invoice':
      return invoice.status === 'Finalized' ? buildInvoice(invoice, ctx) : null;
    case 'quotation':
      return invoice.status === 'Draft' && getInvoiceItemLines(invoice).length > 0 ? buildQuotation(invoice, ctx) : null;
    case 'receipt': {
      const payment = invoice.payments.find((p) => p.id === ref.paymentId);
      return payment ? buildReceipt(invoice, payment, ctx) : null;
    }
    case 'challan':
      return invoice.status === 'Finalized' && !invoice.voided && getInvoiceItemLines(invoice).length > 0
        ? buildChallan(invoice, ctx)
        : null;
    case 'warranty':
      return invoice.status === 'Finalized' && !invoice.voided && ref.itemId ? buildWarranty(invoice, ref.itemId, ctx) : null;
    default:
      return null;
  }
}

/** Whether a document of this kind can be produced for the invoice (used to show/hide action buttons). */
export function availableDocumentKinds(invoice: Invoice): DocumentKind[] {
  const kinds: DocumentKind[] = [];
  const hasItems = getInvoiceItemLines(invoice).length > 0;
  if (invoice.status === 'Finalized') kinds.push('invoice');
  if (invoice.status === 'Draft' && hasItems) kinds.push('quotation');
  if (invoice.payments.length) kinds.push('receipt');
  if (invoice.status === 'Finalized' && !invoice.voided && hasItems) kinds.push('challan');
  if (invoice.status === 'Finalized' && !invoice.voided && getInvoiceItemLines(invoice).some((l) => l.warrantyMonths > 0 && l.deliveryDate))
    kinds.push('warranty');
  return kinds;
}

/** Lists every document that can be generated from the given invoices, for the searchable history. */
export function listDocumentRecords(invoices: Invoice[]): DocumentRecord[] {
  const out: DocumentRecord[] = [];
  const base = (invoice: Invoice) => ({
    customerId: invoice.customerId,
    customerName: invoice.customerName,
    customerPhone: invoice.customerPhone,
    invoiceId: invoice.id,
    invoiceNo: invoice.invoiceNo,
    showroomCode: invoice.showroomCode,
    voided: !!invoice.voided,
  });
  const push = (ref: DocumentRef, number: string, date: string, createdBy: string, invoice: Invoice) =>
    out.push({ key: refKey(ref), ref, kind: ref.kind, number, date, createdBy, ...base(invoice) });

  for (const invoice of invoices) {
    const creator = invoice.createdBy || invoice.staffName;
    const lines = getInvoiceItemLines(invoice);
    if (invoice.status === 'Finalized') {
      push({ kind: 'invoice', invoiceId: invoice.id }, invoice.invoiceNo, invoice.invoiceDate, creator, invoice);
    } else if (lines.length > 0) {
      push({ kind: 'quotation', invoiceId: invoice.id }, `QT-${invoice.invoiceNo}`, invoice.invoiceDate, creator, invoice);
    }
    for (const p of invoice.payments) {
      push({ kind: 'receipt', invoiceId: invoice.id, paymentId: p.id }, p.receiptNo, p.date, p.recordedBy, invoice);
    }
    if (invoice.status === 'Finalized' && !invoice.voided && lines.length > 0) {
      const challanDate =
        invoice.deliveryStatus === 'Delivered' && invoice.actualDeliveryDate ? invoice.actualDeliveryDate : invoice.expectedDeliveryDate;
      push({ kind: 'challan', invoiceId: invoice.id }, `DC-${invoice.invoiceNo}`, challanDate || invoice.invoiceDate, creator, invoice);
      lines.forEach((l, i) => {
        if (l.warrantyMonths > 0 && l.deliveryDate) {
          push(
            { kind: 'warranty', invoiceId: invoice.id, itemId: l.id },
            `WC-${invoice.invoiceNo}-${i + 1}`,
            l.deliveryDate,
            creator,
            invoice
          );
        }
      });
    }
  }
  return out;
}

export const documentKindLabel = (kind: DocumentKind) => DOCUMENT_KIND_LABEL[kind];
