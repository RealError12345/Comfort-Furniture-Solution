import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDocument, listServiceReceiptRecords, refKey, serviceReceiptNumber } from './builders';
import { ServiceChargeRecord } from '../../types';
import { withPlannedAdvance, setPlannedAdvance } from '../../components/documents/documentStore';
import { computeInvoiceTotals, createDefaultBedForm } from '../../data/seedData';
import { Invoice } from '../../types';

const charge: ServiceChargeRecord = {
  id: 'SVC-DHK-0004',
  complaintId: 'CLM-1',
  customerName: 'Karim',
  customerPhone: '01711111111',
  invoiceNo: 'INV-DHK-1',
  showroomCode: 'DHK',
  productName: 'Sofa',
  description: 'Frame repair visit',
  chargeAmount: 1500,
  amountPaid: 1500,
  remainingAmount: 0,
  paymentStatus: 'Paid',
  paymentMethod: 'Cash',
  paymentDate: '2026-12-10',
  payments: [
    { id: 'p2', amount: 1000, date: '2026-12-10', method: 'Cash', recordedBy: 'Staff', createdAtIso: '2026-12-10T10:00:00Z' },
    { id: 'p1', amount: 500, date: '2026-12-08', method: 'bKash', recordedBy: 'Staff', createdAtIso: '2026-12-08T10:00:00Z' },
  ],
  createdBy: 'Staff',
  createdDate: '2026-12-08',
  updatedAt: '',
  updatedBy: '',
};
const ctx = {
  invoices: [],
  showrooms: [],
  serviceCharges: [charge],
  settings: { companyName: 'CFS', tagline: '', defaultVatRate: 0, headOfficePhone: '', headOfficeEmail: '', termsVersion: '', warrantyNote: '' },
};

test('service receipts are numbered in the order payments were taken, not list order', () => {
  assert.equal(serviceReceiptNumber(charge, 'p1'), 'SVR-DHK-0004-1');
  assert.equal(serviceReceiptNumber(charge, 'p2'), 'SVR-DHK-0004-2');
});

test('service receipt PDF model shows paid-to-date and balance as of that payment', () => {
  const first = buildDocument({ kind: 'service_receipt', invoiceId: '', paymentId: 'p1', serviceChargeId: charge.id }, ctx)!;
  assert.equal(first.number, 'SVR-DHK-0004-1');
  assert.equal(first.badge?.text, 'PARTLY PAID');
  const totals = first.sections.find((s) => s.type === 'totals') as { rows: Array<{ label: string; value: string }> };
  assert.equal(totals.rows.find((r) => r.label === 'Balance due')?.value, '1,000.00');
  const last = buildDocument({ kind: 'service_receipt', invoiceId: '', paymentId: 'p2', serviceChargeId: charge.id }, ctx)!;
  assert.equal(last.badge?.text, 'PAID IN FULL');
});

test('service receipts are listed one per payment with unique keys', () => {
  const recs = listServiceReceiptRecords([charge], []);
  assert.equal(recs.length, 2);
  assert.equal(new Set(recs.map((r) => r.key)).size, 2);
  assert.ok(refKey(recs[0].ref).startsWith('service_receipt'));
});

test('unknown service payment yields no document', () => {
  assert.equal(buildDocument({ kind: 'service_receipt', invoiceId: '', paymentId: 'nope', serviceChargeId: charge.id }, ctx), null);
});

test('a planned full advance makes a draft preview show paid in full, without touching real payments', () => {
  const inv = {
    id: 'inv-1',
    status: 'Draft',
    payments: [],
    forms: [createDefaultBedForm({ unitPrice: 80000 })],
    otherItems: [],
    deliveryFee: 0,
    vatRate: 0,
    discount: 0,
    invoiceDate: '2026-12-22',
    staffName: 'S',
  } as unknown as Invoice;
  assert.equal(computeInvoiceTotals(inv).paidAmount, 0);
  setPlannedAdvance('inv-1', { amount: 80000, method: 'Cash' });
  const shown = withPlannedAdvance(inv);
  const t = computeInvoiceTotals(shown);
  assert.equal(t.paidAmount, 80000);
  assert.equal(t.dueAmount, 0);
  assert.equal(t.paymentStatus, 'Paid');
  assert.equal(inv.payments.length, 0, 'original invoice is not mutated');
  // finalized invoices are never overlaid
  assert.equal(withPlannedAdvance({ ...inv, status: 'Finalized' } as Invoice).payments.length, 0);
  setPlannedAdvance('inv-1', null);
  assert.equal(withPlannedAdvance(inv).payments.length, 0);
});
