import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDailyNoticesFromState,
  formatNoticeDateHeading,
  formatNoticePaymentSummary,
} from './dailyNotices.ts';
import type { Invoice, Showroom } from '../types.ts';

const SHOWROOMS: Showroom[] = [
  { id: 's1', code: 'PTH', name: 'Panthapath Branch', subtitle: '', address: 'Dhaka', phone: '017', email: '', status: 'Active', nextSequence: 1 },
  { id: 's2', code: 'UTT', name: 'Uttara Branch', subtitle: '', address: 'Dhaka', phone: '018', email: '', status: 'Active', nextSequence: 1 },
];

const INVOICES: Invoice[] = [
  {
    id: 'i1',
    invoiceNo: 'P-579',
    showroomCode: 'PTH',
    staffName: 'S1',
    invoiceDate: '2026-12-20',
    expectedDeliveryDate: '2026-12-27',
    deliveryTime: '2:00 PM',
    deliveryStatus: 'Scheduled',
    productionStatus: 'Completed',
    customerId: 'c1',
    customerName: 'Jakiya',
    customerPhone: '01716192177',
    customerAddress: 'Khilgaon',
    status: 'Finalized',
    forms: [],
    otherItems: [],
    deliveryFee: 0,
    vatRate: 0,
    discount: 0,
    payments: [],
    paymentNotes: 'Remaining payment will be made at the showroom by card or bank transfer.',
    revisionLog: [],
  },
  {
    id: 'i2',
    invoiceNo: 'U-012',
    showroomCode: 'UTT',
    staffName: 'S2',
    invoiceDate: '2026-12-20',
    expectedDeliveryDate: '2026-12-27',
    deliveryTime: 'First hour of the day',
    deliveryStatus: 'Scheduled',
    productionStatus: 'In Progress',
    customerId: 'c2',
    customerName: 'Nahida',
    customerPhone: '01755605037',
    customerAddress: 'Jolshiri Abason',
    status: 'Finalized',
    forms: [],
    otherItems: [],
    deliveryFee: 0,
    vatRate: 0,
    discount: 0,
    payments: [],
    paymentNotes: '',
    revisionLog: [],
  },
];

test('formats notice heading with weekday cleanly', () => {
  assert.equal(formatNoticeDateHeading('2026-12-27'), '27 December 2026 (Sunday)');
});

test('scopes daily notices by showroom for staff and shows all branches for admin', () => {
  const staffNotices = buildDailyNoticesFromState({
    dateIso: '2026-12-27',
    todayIso: '2026-12-27',
    role: 'staff',
    activeShowroomCode: 'PTH',
    showrooms: SHOWROOMS,
    invoices: INVOICES,
    warranties: [],
    measurementRequests: [],
  });
  assert.equal(staffNotices.branches.length, 1);
  assert.equal(staffNotices.branches[0].showroomCode, 'PTH');
  assert.equal(staffNotices.branches[0].deliveries[0].invoiceNo, 'P-579');

  const adminNotices = buildDailyNoticesFromState({
    dateIso: '2026-12-27',
    todayIso: '2026-12-27',
    role: 'admin',
    activeShowroomCode: 'PTH',
    showrooms: SHOWROOMS,
    invoices: INVOICES,
    warranties: [],
    measurementRequests: [],
  });
  assert.equal(adminNotices.branches.length, 2);
});

test('formats payment summary cleanly', () => {
  assert.equal(
    formatNoticePaymentSummary({ paymentNote: 'Fully paid through EMI.', paymentStatus: 'Paid', dueAmount: 0 }),
    'Fully paid through EMI.'
  );
  assert.equal(formatNoticePaymentSummary({ paymentStatus: 'Paid', dueAmount: 0 }), 'Fully paid.');
});
