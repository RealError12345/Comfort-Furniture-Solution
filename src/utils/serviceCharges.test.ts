import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPaymentToServiceChargeRecord,
  aggregateServiceCharges,
  backfillServiceChargesFromWarranties,
  editServiceChargeRecordDetails,
  upsertServiceChargeFromComplaint,
} from './serviceCharges';
import { ServiceChargeRecord, WarrantyRecord } from '../types';

function makeComplaint(overrides: Partial<WarrantyRecord> = {}): WarrantyRecord {
  return {
    id: 'CLM-DHK-0045',
    formId: 'bed-148-1',
    showroom: 'DHK',
    customerName: 'Kamrul Hasan',
    phone: '01715001122',
    address: 'Banani, Dhaka',
    invoiceNo: 'CFS-DHK-000148',
    invoiceDate: '05 Dec 2026',
    invoicePayment: 'Paid in Full',
    productName: 'King Size Hydraulic Bed',
    productSpec: '84" × 72" · Charcoal Linen',
    durationMonths: 24,
    durationLabel: '24 Months',
    deliveryDate: '2026-12-10',
    hasComplaint: true,
    complaintDate: '2026-12-12',
    status: 'Accepted / In Progress',
    problemDesc: 'Armrest cushion replaced after accidental damage.',
    inspectionNotes: 'Technician quote approved.',
    rejectionReason: '',
    photos: [],
    createdBy: 'Arif Rahman (Staff · DHK)',
    createdAt: '12 Dec 2026 · 09:30 AM',
    prevClaims: [],
    activityLog: [],
    ...overrides,
  };
}

test('service charge lifecycle: create Unpaid -> Partially Paid -> Paid without payment duplication on edits', () => {
  const complaint = makeComplaint();
  let store: ServiceChargeRecord[] = [];

  // 1. Create service charge from complaint
  const createRes = upsertServiceChargeFromComplaint(store, complaint, {
    actor: 'Arif Rahman',
    description: 'Out-of-warranty side rail replacement',
    chargeAmount: 6000,
    todayIso: '2026-12-12',
  });
  assert.equal(createRes.ok, true);
  if (!createRes.ok) return;

  store = createRes.nextRecords;
  assert.equal(store.length, 1);
  assert.equal(store[0].id, 'SVC-DHK-0001');
  assert.equal(store[0].complaintId, 'CLM-DHK-0045');
  assert.equal(store[0].paymentStatus, 'Unpaid');
  assert.equal(store[0].amountPaid, 0);
  assert.equal(store[0].remainingAmount, 6000);
  assert.equal(store[0].paymentMethod, 'Not Paid Yet');

  // 2. Partial payment
  const pay1 = addPaymentToServiceChargeRecord(store[0], {
    actor: 'Arif Rahman',
    amount: 2500,
    method: 'Cash at Showroom',
    date: '2026-12-12',
    note: 'Advance service payment',
  });
  assert.equal(pay1.ok, true);
  if (!pay1.ok) return;

  store = [pay1.record];
  assert.equal(store[0].paymentStatus, 'Partially Paid');
  assert.equal(store[0].amountPaid, 2500);
  assert.equal(store[0].remainingAmount, 3500);
  assert.equal(store[0].payments.length, 1);

  // 3. Edit service description & amount — MUST NOT duplicate payment records
  const editRes = editServiceChargeRecordDetails(store[0], {
    actor: 'Arif Rahman',
    description: 'Out-of-warranty side rail + corner bracket replacement',
    chargeAmount: 6500,
    todayIso: '2026-12-13',
  });
  assert.equal(editRes.ok, true);
  if (!editRes.ok) return;

  store = [editRes.record];
  assert.equal(store[0].payments.length, 1, 'Editing must never duplicate existing payments');
  assert.equal(store[0].amountPaid, 2500);
  assert.equal(store[0].remainingAmount, 4000);
  assert.equal(store[0].paymentStatus, 'Partially Paid');

  // 4. Reject overpayment
  const overpay = addPaymentToServiceChargeRecord(store[0], {
    actor: 'Arif Rahman',
    amount: 4500,
    method: 'Card',
    date: '2026-12-14',
  });
  assert.equal(overpay.ok, false);

  // 5. Final settlement
  const pay2 = addPaymentToServiceChargeRecord(store[0], {
    actor: 'Arif Rahman',
    amount: 4000,
    method: 'Mobile Banking (bKash / Nagad)',
    date: '2026-12-14',
  });
  assert.equal(pay2.ok, true);
  if (!pay2.ok) return;

  assert.equal(pay2.record.paymentStatus, 'Paid');
  assert.equal(pay2.record.amountPaid, 6500);
  assert.equal(pay2.record.remainingAmount, 0);
  assert.equal(pay2.record.payments.length, 2);
  assert.equal(pay2.record.paymentMethod, 'Mobile Banking (bKash / Nagad)');
  assert.equal(pay2.record.paymentDate, '2026-12-14');
});

test('service charge backfill and showroom-scoped aggregation stay consistent', () => {
  const c1 = makeComplaint({
    id: 'CLM-DHK-0010',
    showroom: 'DHK',
    serviceCharge: {
      description: 'Foam top replacement',
      chargeAmount: 4000,
      payments: [
        { id: 'p1', amount: 4000, date: '2026-12-01', method: 'Cash', recordedBy: 'Staff' },
      ],
    },
  });
  const c2 = makeComplaint({
    id: 'CLM-CTG-0005',
    showroom: 'CTG',
    serviceCharge: {
      description: 'Fabric stitching',
      chargeAmount: 3000,
      payments: [
        { id: 'p2', amount: 1000, date: '2026-12-05', method: 'bKash', recordedBy: 'Staff' },
      ],
    },
  });

  const backfilled = backfillServiceChargesFromWarranties([], [c1, c2]);
  assert.equal(backfilled.length, 2);
  assert.equal(backfilled[0].paymentStatus, 'Paid');
  assert.equal(backfilled[1].paymentStatus, 'Partially Paid');

  const allAgg = aggregateServiceCharges(backfilled, 'ALL');
  assert.equal(allAgg.totalBilled, 7000);
  assert.equal(allAgg.totalCollected, 5000);
  assert.equal(allAgg.totalOutstanding, 2000);
  assert.equal(allAgg.byShowroom.length, 2);

  const dhkAgg = aggregateServiceCharges(backfilled, 'DHK');
  assert.equal(dhkAgg.totalBilled, 4000);
  assert.equal(dhkAgg.totalCollected, 4000);
  assert.equal(dhkAgg.totalOutstanding, 0);
});
