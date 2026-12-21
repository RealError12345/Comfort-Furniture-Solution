import {
  ServiceChargeDetails,
  ServiceChargeRecord,
  ServiceChargeStatus,
  ServicePaymentEntry,
  WarrantyRecord,
} from '../types';
import { APP_REFERENCE_TODAY_ISO } from './warranty';

export function computeServiceChargeAmounts(
  chargeAmount: number,
  payments: ServicePaymentEntry[]
): {
  chargeAmount: number;
  amountPaid: number;
  remainingAmount: number;
  paymentStatus: ServiceChargeStatus;
  paymentMethod: string;
  paymentDate: string;
} {
  const safeCharge = Math.max(0, Number(chargeAmount || 0));
  const safePayments = Array.isArray(payments) ? payments : [];
  const amountPaid = safePayments.reduce(
    (sum, p) => sum + Math.max(0, Number(p.amount || 0)),
    0
  );
  const remainingAmount = Math.max(0, safeCharge - amountPaid);

  let paymentStatus: ServiceChargeStatus = 'Unpaid';
  if (safeCharge > 0 && amountPaid >= safeCharge) {
    paymentStatus = 'Paid';
  } else if (amountPaid > 0 && remainingAmount > 0) {
    paymentStatus = 'Partially Paid';
  }

  const sortedByRecency = [...safePayments];
  const latest = sortedByRecency[0];

  return {
    chargeAmount: safeCharge,
    amountPaid,
    remainingAmount,
    paymentStatus,
    paymentMethod: latest?.method || (amountPaid > 0 ? 'Showroom Payment' : 'Not Paid Yet'),
    paymentDate: latest?.date || '',
  };
}

export function generateNextServiceChargeId(
  showroomCode: string,
  existing: ServiceChargeRecord[]
): string {
  const code = (showroomCode || 'DHK').toUpperCase();
  const prefix = `SVC-${code}-`;
  let maxSeq = 0;
  for (const item of existing) {
    if (item.id.startsWith(prefix)) {
      const n = Number.parseInt(item.id.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function upsertServiceChargeFromComplaint(
  existingRecords: ServiceChargeRecord[],
  complaint: WarrantyRecord,
  options: {
    actor: string;
    description: string;
    chargeAmount: number;
    todayIso?: string;
  }
):
  | { ok: true; record: ServiceChargeRecord; nextRecords: ServiceChargeRecord[]; isNew: boolean }
  | { ok: false; error: string } {
  const cleanDesc = options.description.trim();
  const amount = Number(options.chargeAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Enter a valid service charge amount greater than 0.' };
  }
  if (!cleanDesc) {
    return { ok: false, error: 'Enter a description of the repair or service.' };
  }

  const todayIso = options.todayIso || APP_REFERENCE_TODAY_ISO;
  const existing = existingRecords.find((r) => r.complaintId === complaint.id);
  const existingPayments = existing?.payments || complaint.serviceCharge?.payments || [];
  const alreadyPaid = existingPayments.reduce((sum, p) => sum + Math.max(0, Number(p.amount || 0)), 0);

  if (amount < alreadyPaid) {
    return {
      ok: false,
      error: `Service charge cannot be lower than already collected payments (BDT ${alreadyPaid.toLocaleString()}).`,
    };
  }

  const computed = computeServiceChargeAmounts(amount, existingPayments);

  if (existing) {
    const updated: ServiceChargeRecord = {
      ...existing,
      customerName: complaint.customerName,
      customerPhone: complaint.phone,
      invoiceNo: complaint.invoiceNo,
      showroomCode: complaint.showroom,
      productName: complaint.productName,
      description: cleanDesc,
      chargeAmount: computed.chargeAmount,
      amountPaid: computed.amountPaid,
      remainingAmount: computed.remainingAmount,
      paymentStatus: computed.paymentStatus,
      paymentMethod: computed.paymentMethod,
      paymentDate: computed.paymentDate,
      payments: existingPayments,
      updatedAt: todayIso,
      updatedBy: options.actor,
    };
    return {
      ok: true,
      record: updated,
      nextRecords: existingRecords.map((r) => (r.id === existing.id ? updated : r)),
      isNew: false,
    };
  }

  const created: ServiceChargeRecord = {
    id: generateNextServiceChargeId(complaint.showroom, existingRecords),
    complaintId: complaint.id,
    customerName: complaint.customerName,
    customerPhone: complaint.phone,
    invoiceNo: complaint.invoiceNo,
    showroomCode: complaint.showroom,
    productName: complaint.productName,
    description: cleanDesc,
    chargeAmount: computed.chargeAmount,
    amountPaid: computed.amountPaid,
    remainingAmount: computed.remainingAmount,
    paymentStatus: computed.paymentStatus,
    paymentMethod: computed.paymentMethod,
    paymentDate: computed.paymentDate,
    payments: existingPayments,
    createdBy: options.actor,
    createdDate: todayIso,
    updatedAt: todayIso,
    updatedBy: options.actor,
  };

  return {
    ok: true,
    record: created,
    nextRecords: [created, ...existingRecords],
    isNew: true,
  };
}

/**
 * Updates only the description and/or total charge amount without ever duplicating
 * or altering existing payment entries.
 */
export function editServiceChargeRecordDetails(
  record: ServiceChargeRecord,
  options: {
    actor: string;
    description: string;
    chargeAmount?: number;
    todayIso?: string;
  }
): { ok: true; record: ServiceChargeRecord } | { ok: false; error: string } {
  const cleanDesc = options.description.trim();
  if (!cleanDesc) {
    return { ok: false, error: 'Service description cannot be empty.' };
  }

  const nextChargeAmount =
    options.chargeAmount !== undefined ? Number(options.chargeAmount) : record.chargeAmount;
  if (!Number.isFinite(nextChargeAmount) || nextChargeAmount <= 0) {
    return { ok: false, error: 'Service charge amount must be greater than 0.' };
  }

  const preservedPayments = [...record.payments];
  const computed = computeServiceChargeAmounts(nextChargeAmount, preservedPayments);
  if (nextChargeAmount < computed.amountPaid) {
    return {
      ok: false,
      error: `Service charge cannot be less than already paid amount (BDT ${computed.amountPaid.toLocaleString()}).`,
    };
  }

  return {
    ok: true,
    record: {
      ...record,
      description: cleanDesc,
      chargeAmount: computed.chargeAmount,
      amountPaid: computed.amountPaid,
      remainingAmount: computed.remainingAmount,
      paymentStatus: computed.paymentStatus,
      paymentMethod: computed.paymentMethod,
      paymentDate: computed.paymentDate,
      payments: preservedPayments,
      updatedAt: options.todayIso || APP_REFERENCE_TODAY_ISO,
      updatedBy: options.actor,
    },
  };
}

export function addPaymentToServiceChargeRecord(
  record: ServiceChargeRecord,
  options: {
    actor: string;
    amount: number;
    method: string;
    date: string;
    note?: string;
    todayIso?: string;
  }
): { ok: true; record: ServiceChargeRecord; payment: ServicePaymentEntry } | { ok: false; error: string } {
  const amount = Number(options.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Enter a payment amount greater than 0.' };
  }
  if (amount > record.remainingAmount) {
    return {
      ok: false,
      error: `Payment (BDT ${amount.toLocaleString()}) exceeds remaining balance (BDT ${record.remainingAmount.toLocaleString()}).`,
    };
  }
  if (!options.date) {
    return { ok: false, error: 'Select a payment date.' };
  }

  const payment: ServicePaymentEntry = {
    id: `spay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    amount,
    date: options.date,
    method: options.method || 'Cash at Showroom',
    note: options.note?.trim() || undefined,
    recordedBy: options.actor,
  };

  const nextPayments = [payment, ...record.payments];
  const computed = computeServiceChargeAmounts(record.chargeAmount, nextPayments);

  return {
    ok: true,
    payment,
    record: {
      ...record,
      amountPaid: computed.amountPaid,
      remainingAmount: computed.remainingAmount,
      paymentStatus: computed.paymentStatus,
      paymentMethod: payment.method,
      paymentDate: payment.date,
      payments: nextPayments,
      updatedAt: options.todayIso || options.date,
      updatedBy: options.actor,
    },
  };
}

export function toWarrantyServiceChargeDetails(record: ServiceChargeRecord): ServiceChargeDetails {
  return {
    description: record.description,
    chargeAmount: record.chargeAmount,
    payments: [...record.payments],
    updatedBy: record.updatedBy,
    updatedAt: record.updatedAt,
  };
}

export function backfillServiceChargesFromWarranties(
  existingRecords: ServiceChargeRecord[],
  warranties: WarrantyRecord[]
): ServiceChargeRecord[] {
  const result = [...existingRecords];
  for (const w of warranties) {
    if (!w.serviceCharge || w.serviceCharge.chargeAmount <= 0) continue;
    const already = result.some((r) => r.complaintId === w.id);
    if (already) continue;
    const computed = computeServiceChargeAmounts(w.serviceCharge.chargeAmount, w.serviceCharge.payments);
    result.push({
      id: generateNextServiceChargeId(w.showroom, result),
      complaintId: w.id,
      customerName: w.customerName,
      customerPhone: w.phone,
      invoiceNo: w.invoiceNo,
      showroomCode: w.showroom,
      productName: w.productName,
      description: w.serviceCharge.description || 'Service / Repair Fee',
      chargeAmount: computed.chargeAmount,
      amountPaid: computed.amountPaid,
      remainingAmount: computed.remainingAmount,
      paymentStatus: computed.paymentStatus,
      paymentMethod: computed.paymentMethod,
      paymentDate: computed.paymentDate,
      payments: [...(w.serviceCharge.payments || [])],
      createdBy: w.serviceCharge.updatedBy || w.createdBy || 'Showroom Staff',
      createdDate: w.complaintDate || APP_REFERENCE_TODAY_ISO,
      updatedAt: w.serviceCharge.updatedAt || w.complaintDate || APP_REFERENCE_TODAY_ISO,
      updatedBy: w.serviceCharge.updatedBy || w.updatedBy || 'Showroom Staff',
    });
  }
  return result;
}

export interface ServiceChargeAggregation {
  totalCount: number;
  totalBilled: number;
  totalCollected: number;
  totalOutstanding: number;
  unpaidCount: number;
  partiallyPaidCount: number;
  paidCount: number;
  byShowroom: Array<{
    showroomCode: string;
    count: number;
    billed: number;
    collected: number;
    outstanding: number;
  }>;
}

export function aggregateServiceCharges(
  records: ServiceChargeRecord[],
  showroomFilter?: string
): ServiceChargeAggregation {
  const filtered =
    showroomFilter && showroomFilter !== 'ALL'
      ? records.filter((r) => r.showroomCode === showroomFilter)
      : records;

  const byMap = new Map<
    string,
    { showroomCode: string; count: number; billed: number; collected: number; outstanding: number }
  >();

  let totalBilled = 0;
  let totalCollected = 0;
  let totalOutstanding = 0;
  let unpaidCount = 0;
  let partiallyPaidCount = 0;
  let paidCount = 0;

  for (const r of filtered) {
    totalBilled += r.chargeAmount;
    totalCollected += r.amountPaid;
    totalOutstanding += r.remainingAmount;
    if (r.paymentStatus === 'Paid') paidCount += 1;
    else if (r.paymentStatus === 'Partially Paid') partiallyPaidCount += 1;
    else unpaidCount += 1;

    const prev = byMap.get(r.showroomCode) || {
      showroomCode: r.showroomCode,
      count: 0,
      billed: 0,
      collected: 0,
      outstanding: 0,
    };
    prev.count += 1;
    prev.billed += r.chargeAmount;
    prev.collected += r.amountPaid;
    prev.outstanding += r.remainingAmount;
    byMap.set(r.showroomCode, prev);
  }

  return {
    totalCount: filtered.length,
    totalBilled,
    totalCollected,
    totalOutstanding,
    unpaidCount,
    partiallyPaidCount,
    paidCount,
    byShowroom: Array.from(byMap.values()),
  };
}
