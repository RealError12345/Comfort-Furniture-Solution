import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptWarrantyComplaint,
  calculateWarrantyExpiryIso,
  combineWarrantyYearsMonths,
  completeWarrantyComplaint,
  computeServiceChargeSummary,
  computeWarrantyCoverage,
  formatWarrantyPeriodText,
  normalizeWarrantyRecord,
  recordComplaintServicePayment,
  rejectWarrantyComplaint,
  splitWarrantyMonths,
  upsertComplaintServiceCharge,
} from './warranty';
import { WarrantyRecord } from '../types';

function makeSampleComplaint(overrides: Partial<WarrantyRecord> = {}): WarrantyRecord {
  return {
    id: 'CLM-DHK-0100',
    formId: 'bed-148-1',
    showroom: 'DHK',
    customerName: 'Nusrat Jahan Ahmed',
    phone: '01711482910',
    address: 'Banani, Dhaka',
    invoiceNo: 'CFS-DHK-000148',
    invoiceDate: '05 Dec 2026',
    invoicePayment: 'Paid in Full',
    productName: 'King Size Hydraulic Storage Bed',
    productSpec: '84" × 72" · Charcoal Linen',
    durationMonths: 24,
    durationLabel: '24 Months (Frame & Foam)',
    deliveryDate: '2026-12-10',
    hasComplaint: true,
    complaintDate: '2026-12-12',
    status: 'New Complaint',
    problemDesc: 'Right hydraulic arm squeaks while lifting.',
    inspectionNotes: '',
    rejectionReason: '',
    photos: [],
    createdBy: 'Arif Rahman (Staff · DHK)',
    createdAt: '12 Dec 2026 · 09:00 AM',
    prevClaims: [],
    activityLog: [],
    ...overrides,
  };
}

test('computeWarrantyCoverage handles Not Started, Active (years/months/days), and Expired', () => {
  const notStarted = computeWarrantyCoverage('', 24, '2026-12-12');
  assert.equal(notStarted.status, 'Not Started');
  assert.equal(notStarted.statusLabel, 'Not Started');
  assert.equal(notStarted.expiryLabel, 'Not Started');
  assert.equal(notStarted.remainingLabel, 'Not Started');

  const active = computeWarrantyCoverage('2026-12-10', 24, '2026-12-12');
  assert.equal(active.status, 'Active');
  assert.equal(active.expiryIso, '2028-12-10');
  assert.equal(active.remaining?.years, 1);
  assert.equal(active.remaining?.months, 11);
  assert.equal(active.remaining?.days, 28);
  assert.equal(active.remainingLabel, '1 Year, 11 Months, 28 Days');

  const expired = computeWarrantyCoverage('2024-05-10', 24, '2026-12-12');
  assert.equal(expired.status, 'Expired');
  assert.equal(expired.statusLabel, 'Warranty Expired');
  assert.equal(expired.expiryIso, '2026-05-10');
  assert.equal(expired.remainingLabel, 'Warranty Expired');

  // Month-end clamping (Jan 31 + 1 month in leap year 2024 => Feb 29)
  assert.equal(calculateWarrantyExpiryIso('2024-01-31', 1), '2024-02-29');
});

test('complaint acceptance, rejection, and completion never alter fixed warranty dates', () => {
  const initial = makeSampleComplaint({
    deliveryDate: '2025-08-20',
    durationMonths: 24,
  });
  const expiryBefore = calculateWarrantyExpiryIso(initial.deliveryDate, initial.durationMonths);

  const accepted = acceptWarrantyComplaint(initial, {
    actor: 'Arif Rahman (Staff · DHK)',
    inspectionNotes: 'Scheduled technician visit for piston check.',
    timestamp: '12 Dec 2026 · 10:15 AM',
  });
  assert.equal(accepted.status, 'Accepted / In Progress');
  assert.equal(accepted.acceptedBy, 'Arif Rahman (Staff · DHK)');
  assert.equal(accepted.acceptedAt, '12 Dec 2026 · 10:15 AM');
  assert.equal(accepted.deliveryDate, '2025-08-20');
  assert.equal(accepted.durationMonths, 24);
  assert.equal(
    calculateWarrantyExpiryIso(accepted.deliveryDate, accepted.durationMonths),
    expiryBefore
  );

  const completed = completeWarrantyComplaint(accepted, {
    actor: 'Arif Rahman (Staff · DHK)',
    inspectionNotes: 'Replaced right piston pair and tested.',
    timestamp: '14 Dec 2026 · 03:00 PM',
  });
  assert.equal(completed.status, 'Completed');
  assert.equal(completed.completedBy, 'Arif Rahman (Staff · DHK)');
  assert.equal(completed.deliveryDate, '2025-08-20');
  assert.equal(completed.durationMonths, 24);

  const emptyReject = rejectWarrantyComplaint(initial, {
    actor: 'Arif Rahman (Staff · DHK)',
    rejectionReason: '   ',
  });
  assert.equal(emptyReject.ok, false);

  const rejected = rejectWarrantyComplaint(initial, {
    actor: 'Arif Rahman (Staff · DHK)',
    rejectionReason: 'Liquid damage excluded from warranty.',
  });
  assert.equal(rejected.ok, true);
  if (rejected.ok) {
    assert.equal(rejected.record.status, 'Rejected');
    assert.equal(rejected.record.rejectionReason, 'Liquid damage excluded from warranty.');
    assert.equal(rejected.record.deliveryDate, '2025-08-20');
    assert.equal(rejected.record.durationMonths, 24);
  }
});

test('service charges support zero charge, Pending, Partially Paid, and Paid without overpayment', () => {
  const base = makeSampleComplaint();
  assert.equal(computeServiceChargeSummary(base.serviceCharge).paymentStatus, 'No Charge');

  const chargeRes = upsertComplaintServiceCharge(base, {
    actor: 'Arif Rahman (Staff · DHK)',
    description: 'Armrest fabric re-upholstery (outside warranty)',
    chargeAmount: 6500,
    timestamp: '12 Dec 2026 · 11:00 AM',
  });
  assert.equal(chargeRes.ok, true);
  if (!chargeRes.ok) return;

  let current = chargeRes.record;
  let summary = computeServiceChargeSummary(current.serviceCharge);
  assert.equal(summary.totalCharge, 6500);
  assert.equal(summary.totalPaid, 0);
  assert.equal(summary.remainingAmount, 6500);
  assert.equal(summary.paymentStatus, 'Pending');

  // Partial payment
  const partialRes = recordComplaintServicePayment(current, {
    actor: 'Arif Rahman (Staff · DHK)',
    amount: 2500,
    date: '2026-12-12',
    method: 'Cash at Showroom',
  });
  assert.equal(partialRes.ok, true);
  if (!partialRes.ok) return;
  current = partialRes.record;
  summary = computeServiceChargeSummary(current.serviceCharge);
  assert.equal(summary.totalPaid, 2500);
  assert.equal(summary.remainingAmount, 4000);
  assert.equal(summary.paymentStatus, 'Partially Paid');

  // Reject overpayment
  const overpayRes = recordComplaintServicePayment(current, {
    actor: 'Arif Rahman (Staff · DHK)',
    amount: 5000,
    date: '2026-12-12',
    method: 'Card',
  });
  assert.equal(overpayRes.ok, false);

  // Final payment
  const finalRes = recordComplaintServicePayment(current, {
    actor: 'Arif Rahman (Staff · DHK)',
    amount: 4000,
    date: '2026-12-13',
    method: 'Mobile Banking (bKash / Nagad)',
  });
  assert.equal(finalRes.ok, true);
  if (!finalRes.ok) return;
  summary = computeServiceChargeSummary(finalRes.record.serviceCharge);
  assert.equal(summary.totalPaid, 6500);
  assert.equal(summary.remainingAmount, 0);
  assert.equal(summary.paymentStatus, 'Paid');
});

test('normalizeWarrantyRecord preserves delivery dates while migrating legacy statuses', () => {
  const migratedInspection = normalizeWarrantyRecord({
    id: 'CLM-1',
    showroom: 'DHK',
    customerName: 'Test',
    phone: '01711111111',
    address: 'Dhaka',
    invoiceNo: 'CFS-DHK-000100',
    invoiceDate: '01 Jan 2025',
    invoicePayment: 'Paid',
    productName: 'Bed',
    productSpec: 'King',
    durationMonths: 24,
    durationLabel: '24 Months',
    deliveryDate: '2025-01-10',
    status: 'Under Inspection',
    problemDesc: 'Noise',
    inspectionNotes: 'Checking',
    rejectionReason: '',
    photos: [],
    prevClaims: [],
    activityLog: [],
  } as unknown as WarrantyRecord & Record<string, unknown>);

  assert.equal(migratedInspection.hasComplaint, true);
  assert.equal(migratedInspection.status, 'Accepted / In Progress');
  assert.equal(migratedInspection.deliveryDate, '2025-01-10');

  const migratedRegistry = normalizeWarrantyRecord({
    id: 'WRN-1',
    showroom: 'DHK',
    customerName: 'Test 2',
    phone: '01722222222',
    address: 'Dhaka',
    invoiceNo: 'CFS-DHK-000101',
    invoiceDate: '01 Dec 2026',
    invoicePayment: 'Paid',
    productName: 'Sofa',
    productSpec: '3-Seater',
    durationMonths: 24,
    durationLabel: '24 Months',
    deliveryDate: '',
    status: 'Pending Delivery',
    problemDesc: '',
    inspectionNotes: '',
    rejectionReason: '',
    photos: [],
    prevClaims: [],
    activityLog: [],
  } as unknown as WarrantyRecord & Record<string, unknown>);

  assert.equal(migratedRegistry.hasComplaint, false);
  assert.equal(migratedRegistry.deliveryDate, '');

  // Preserve explicit 0-month ("No Warranty") without coercing to 24
  const zeroDuration = normalizeWarrantyRecord({
    id: 'WRN-ZERO',
    showroom: 'DHK',
    customerName: 'Zero Warranty Customer',
    phone: '01733333333',
    address: 'Dhaka',
    invoiceNo: 'CFS-DHK-000102',
    invoiceDate: '01 Dec 2026',
    invoicePayment: 'Paid',
    productName: 'Dressing Table',
    productSpec: 'Standard',
    durationMonths: 0,
    durationLabel: 'No Warranty',
    deliveryDate: '2026-12-05',
    status: 'Pending Delivery',
    problemDesc: '',
    inspectionNotes: '',
    rejectionReason: '',
    photos: [],
    prevClaims: [],
    activityLog: [],
  } as unknown as WarrantyRecord & Record<string, unknown>);
  assert.equal(zeroDuration.durationMonths, 0);
  assert.equal(zeroDuration.durationLabel, 'No Warranty');
});

test('custom years and months durations (1, 5, 10, 15, 18, 20+ years) calculate expiry, remaining YMD, and never extend on complaints', () => {
  assert.deepEqual(splitWarrantyMonths(0), { years: 0, months: 0 });
  assert.deepEqual(splitWarrantyMonths(60), { years: 5, months: 0 });
  assert.deepEqual(splitWarrantyMonths(120), { years: 10, months: 0 });
  assert.deepEqual(splitWarrantyMonths(180), { years: 15, months: 0 });
  assert.deepEqual(splitWarrantyMonths(216), { years: 18, months: 0 });
  assert.deepEqual(splitWarrantyMonths(222), { years: 18, months: 6 });
  assert.deepEqual(splitWarrantyMonths(240), { years: 20, months: 0 });

  assert.equal(combineWarrantyYearsMonths(1, 0), 12);
  assert.equal(combineWarrantyYearsMonths(5, 0), 60);
  assert.equal(combineWarrantyYearsMonths(10, 0), 120);
  assert.equal(combineWarrantyYearsMonths(15, 0), 180);
  assert.equal(combineWarrantyYearsMonths(18, 6), 222);
  assert.equal(combineWarrantyYearsMonths(20, 0), 240);
  assert.equal(combineWarrantyYearsMonths(25, 3), 303);
  // Overflow months roll cleanly into years
  assert.equal(combineWarrantyYearsMonths(1, 14), 26);

  assert.equal(formatWarrantyPeriodText(0), 'No Warranty');
  assert.equal(formatWarrantyPeriodText(6), '6 Months');
  assert.equal(formatWarrantyPeriodText(12), '1 Year (12 Months)');
  assert.equal(formatWarrantyPeriodText(60), '5 Years (60 Months)');
  assert.equal(formatWarrantyPeriodText(120), '10 Years (120 Months)');
  assert.equal(formatWarrantyPeriodText(216), '18 Years (216 Months)');
  assert.equal(formatWarrantyPeriodText(222), '18 Years, 6 Months (222 Months)');
  assert.equal(formatWarrantyPeriodText(240), '20 Years (240 Months)');

  // Expiry date math across 10, 18.5, and 20 years (including leap-year clamping)
  assert.equal(calculateWarrantyExpiryIso('2024-02-29', 120), '2034-02-28');
  assert.equal(calculateWarrantyExpiryIso('2026-12-10', 222), '2045-06-10');
  assert.equal(calculateWarrantyExpiryIso('2026-12-10', 240), '2046-12-10');

  const cov20y = computeWarrantyCoverage('2026-12-10', 240, '2026-12-12');
  assert.equal(cov20y.status, 'Active');
  assert.equal(cov20y.expiryIso, '2046-12-10');
  assert.equal(cov20y.remainingLabel, '19 Years, 11 Months, 28 Days');

  // Complaint acceptance and completion must NEVER modify 18-year custom warranty
  const customComplaint = makeSampleComplaint({
    deliveryDate: '2026-06-15',
    durationMonths: 216,
    durationLabel: '18 Years (216 Months)',
  });
  const accepted = acceptWarrantyComplaint(customComplaint, {
    actor: 'Arif Rahman',
    inspectionNotes: 'Frame check scheduled.',
  });
  const completed = completeWarrantyComplaint(accepted, {
    actor: 'Arif Rahman',
    inspectionNotes: 'Repaired cleanly.',
  });
  assert.equal(completed.deliveryDate, '2026-06-15');
  assert.equal(completed.durationMonths, 216);
  assert.equal(completed.durationLabel, '18 Years (216 Months)');
});

