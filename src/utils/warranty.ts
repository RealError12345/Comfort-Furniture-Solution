import {
  ComplaintStatus,
  ServiceChargeDetails,
  ServicePaymentEntry,
  ServicePaymentStatus,
  WarrantyCoverageStatus,
  WarrantyRecord,
} from '../types';

export const APP_REFERENCE_TODAY_ISO = '2026-12-12';

export const MAX_WARRANTY_YEARS = 99;

export const COMPLAINT_STATUSES: ComplaintStatus[] = [
  'New Complaint',
  'Accepted / In Progress',
  'Completed',
  'Rejected',
];

export function splitWarrantyMonths(totalMonths: number): { years: number; months: number } {
  const safeTotal =
    typeof totalMonths === 'number' && Number.isFinite(totalMonths)
      ? Math.max(0, Math.round(totalMonths))
      : 0;
  return {
    years: Math.floor(safeTotal / 12),
    months: safeTotal % 12,
  };
}

export function combineWarrantyYearsMonths(years: number, months: number): number {
  const safeYears =
    typeof years === 'number' && Number.isFinite(years)
      ? Math.min(MAX_WARRANTY_YEARS, Math.max(0, Math.floor(years)))
      : 0;
  const safeMonths =
    typeof months === 'number' && Number.isFinite(months)
      ? Math.max(0, Math.floor(months))
      : 0;
  const combined = safeYears * 12 + safeMonths;
  return Math.min(MAX_WARRANTY_YEARS * 12 + 11, combined);
}

export function formatWarrantyPeriodText(totalMonths: number): string {
  const safeTotal =
    typeof totalMonths === 'number' && Number.isFinite(totalMonths)
      ? Math.max(0, Math.round(totalMonths))
      : 0;
  if (safeTotal <= 0) return 'No Warranty';
  const { years, months } = splitWarrantyMonths(safeTotal);
  const parts: string[] = [];
  if (years > 0) parts.push(years === 1 ? '1 Year' : `${years} Years`);
  if (months > 0) parts.push(months === 1 ? '1 Month' : `${months} Months`);
  const human = parts.join(', ');
  if (years > 0) {
    return `${human} (${safeTotal} Months)`;
  }
  return human;
}

function parseIsoDateParts(isoDate: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function formatIsoFromParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatWarrantyDateLabel(isoDate: string): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return '—';
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Adds durationMonths calendar months to an ISO delivery date without day overflow
 * (e.g., 2024-01-31 + 1 month => 2024-02-29).
 */
export function calculateWarrantyExpiryIso(deliveryDate: string, durationMonths: number): string {
  const parts = parseIsoDateParts(deliveryDate);
  if (!parts || durationMonths <= 0) return '';

  const zeroBasedTargetMonth = parts.month - 1 + durationMonths;
  const targetYear = parts.year + Math.floor(zeroBasedTargetMonth / 12);
  const targetMonthIndex = ((zeroBasedTargetMonth % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(parts.day, daysInTargetMonth);

  return formatIsoFromParts(targetYear, targetMonthIndex + 1, clampedDay);
}

/**
 * Computes exact calendar difference (years, months, days) from startIso to endIso.
 * Assumes startIso <= endIso.
 */
export function diffCalendarYMD(
  startIso: string,
  endIso: string
): { years: number; months: number; days: number } {
  const start = parseIsoDateParts(startIso);
  const end = parseIsoDateParts(endIso);
  if (!start || !end) return { years: 0, months: 0, days: 0 };

  let years = end.year - start.year;
  let months = end.month - start.month;
  let days = end.day - start.day;

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(Date.UTC(end.year, end.month - 1, 0)).getUTCDate();
    days += prevMonthLastDay;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  return {
    years: Math.max(0, years),
    months: Math.max(0, months),
    days: Math.max(0, days),
  };
}

export interface WarrantyCoverageInfo {
  status: WarrantyCoverageStatus;
  statusLabel: string;
  startDateIso: string;
  startDateLabel: string;
  expiryIso: string;
  expiryLabel: string;
  remaining: { years: number; months: number; days: number } | null;
  remainingLabel: string;
}

/**
 * Computes fixed warranty coverage strictly from actual delivery date and product duration.
 * Complaints, inspections, repairs, or completions never modify these dates.
 */
export function computeWarrantyCoverage(
  deliveryDate: string,
  durationMonths: number,
  referenceDateIso: string = APP_REFERENCE_TODAY_ISO
): WarrantyCoverageInfo {
  const startParts = parseIsoDateParts(deliveryDate);
  if (!startParts) {
    return {
      status: 'Not Started',
      statusLabel: 'Not Started',
      startDateIso: '',
      startDateLabel: 'Not Started',
      expiryIso: '',
      expiryLabel: 'Not Started',
      remaining: null,
      remainingLabel: 'Not Started',
    };
  }

  if (durationMonths <= 0) {
    return {
      status: 'Not Started',
      statusLabel: 'No Warranty',
      startDateIso: deliveryDate,
      startDateLabel: formatWarrantyDateLabel(deliveryDate),
      expiryIso: '',
      expiryLabel: 'No Warranty',
      remaining: null,
      remainingLabel: 'No Warranty',
    };
  }

  const expiryIso = calculateWarrantyExpiryIso(deliveryDate, durationMonths);
  const startDateLabel = formatWarrantyDateLabel(deliveryDate);
  const expiryLabel = formatWarrantyDateLabel(expiryIso);

  const refParts = parseIsoDateParts(referenceDateIso);
  const refIso = refParts ? referenceDateIso : APP_REFERENCE_TODAY_ISO;

  if (refIso > expiryIso) {
    return {
      status: 'Expired',
      statusLabel: 'Warranty Expired',
      startDateIso: deliveryDate,
      startDateLabel,
      expiryIso,
      expiryLabel,
      remaining: { years: 0, months: 0, days: 0 },
      remainingLabel: 'Warranty Expired',
    };
  }

  const remaining = diffCalendarYMD(refIso, expiryIso);
  const yrLabel = remaining.years === 1 ? '1 Year' : `${remaining.years} Years`;
  const moLabel = remaining.months === 1 ? '1 Month' : `${remaining.months} Months`;
  const dayLabel = remaining.days === 1 ? '1 Day' : `${remaining.days} Days`;

  return {
    status: 'Active',
    statusLabel: 'Active',
    startDateIso: deliveryDate,
    startDateLabel,
    expiryIso,
    expiryLabel,
    remaining,
    remainingLabel: `${yrLabel}, ${moLabel}, ${dayLabel}`,
  };
}

export interface ServiceChargeSummary {
  hasCharge: boolean;
  description: string;
  totalCharge: number;
  totalPaid: number;
  remainingAmount: number;
  paymentStatus: ServicePaymentStatus;
}

export function computeServiceChargeSummary(
  serviceCharge?: ServiceChargeDetails
): ServiceChargeSummary {
  const totalCharge = Math.max(0, Number(serviceCharge?.chargeAmount || 0));
  const payments = Array.isArray(serviceCharge?.payments) ? serviceCharge!.payments : [];
  const totalPaid = payments.reduce((sum, p) => sum + Math.max(0, Number(p.amount || 0)), 0);
  const remainingAmount = Math.max(0, totalCharge - totalPaid);

  let paymentStatus: ServicePaymentStatus = 'No Charge';
  if (totalCharge > 0) {
    if (totalPaid <= 0) {
      paymentStatus = 'Pending';
    } else if (remainingAmount > 0) {
      paymentStatus = 'Partially Paid';
    } else {
      paymentStatus = 'Paid';
    }
  }

  return {
    hasCharge: totalCharge > 0,
    description: serviceCharge?.description || '',
    totalCharge,
    totalPaid,
    remainingAmount,
    paymentStatus,
  };
}

export function acceptWarrantyComplaint(
  record: WarrantyRecord,
  options: { actor: string; inspectionNotes: string; timestamp?: string }
): WarrantyRecord {
  const timestamp = options.timestamp || 'Just now';
  return {
    ...record,
    hasComplaint: true,
    status: 'Accepted / In Progress',
    inspectionNotes: options.inspectionNotes,
    rejectionReason: '',
    acceptedBy: record.acceptedBy || options.actor,
    acceptedAt: record.acceptedAt || timestamp,
    updatedBy: options.actor,
    updatedAt: timestamp,
    activityLog: [
      {
        who: options.actor,
        action: `Accepted complaint for inspection/repair${
          options.inspectionNotes.trim() ? ` — ${options.inspectionNotes.trim()}` : ''
        }`,
        time: timestamp,
      },
      ...record.activityLog,
    ],
  };
}

export function completeWarrantyComplaint(
  record: WarrantyRecord,
  options: { actor: string; inspectionNotes?: string; timestamp?: string }
): WarrantyRecord {
  const timestamp = options.timestamp || 'Just now';
  const nextNotes =
    options.inspectionNotes !== undefined ? options.inspectionNotes : record.inspectionNotes;
  return {
    ...record,
    hasComplaint: true,
    status: 'Completed',
    inspectionNotes: nextNotes,
    updatedBy: options.actor,
    updatedAt: timestamp,
    completedBy: options.actor,
    completedAt: timestamp,
    activityLog: [
      {
        who: options.actor,
        action: 'Marked complaint Completed',
        time: timestamp,
      },
      ...record.activityLog,
    ],
  };
}

export function rejectWarrantyComplaint(
  record: WarrantyRecord,
  options: { actor: string; rejectionReason: string; inspectionNotes?: string; timestamp?: string }
): { ok: true; record: WarrantyRecord } | { ok: false; error: string } {
  const cleanReason = options.rejectionReason.trim();
  if (!cleanReason) {
    return { ok: false, error: 'A short rejection reason is required.' };
  }
  const timestamp = options.timestamp || 'Just now';
  const nextNotes =
    options.inspectionNotes !== undefined ? options.inspectionNotes : record.inspectionNotes;
  return {
    ok: true,
    record: {
      ...record,
      hasComplaint: true,
      status: 'Rejected',
      inspectionNotes: nextNotes,
      rejectionReason: cleanReason,
      updatedBy: options.actor,
      updatedAt: timestamp,
      rejectedBy: options.actor,
      rejectedAt: timestamp,
      activityLog: [
        {
          who: options.actor,
          action: `Rejected complaint — Reason: ${cleanReason}`,
          time: timestamp,
        },
        ...record.activityLog,
      ],
    },
  };
}

export function upsertComplaintServiceCharge(
  record: WarrantyRecord,
  options: {
    actor: string;
    description: string;
    chargeAmount: number;
    timestamp?: string;
  }
): { ok: true; record: WarrantyRecord } | { ok: false; error: string } {
  const cleanDesc = options.description.trim();
  const amount = Number(options.chargeAmount);
  if (!Number.isFinite(amount) || amount < 0) {
    return { ok: false, error: 'Enter a valid service charge amount (0 or higher).' };
  }
  if (amount > 0 && !cleanDesc) {
    return { ok: false, error: 'Enter a short description of the repair or service.' };
  }

  const existingPayments = record.serviceCharge?.payments || [];
  const alreadyPaid = existingPayments.reduce((s, p) => s + p.amount, 0);
  if (amount < alreadyPaid) {
    return {
      ok: false,
      error: `Service charge cannot be lower than already paid amount (BDT ${alreadyPaid.toLocaleString()}).`,
    };
  }

  const timestamp = options.timestamp || 'Just now';
  const nextServiceCharge: ServiceChargeDetails = {
    description: cleanDesc,
    chargeAmount: amount,
    payments: existingPayments,
    updatedBy: options.actor,
    updatedAt: timestamp,
  };

  return {
    ok: true,
    record: {
      ...record,
      serviceCharge: nextServiceCharge,
      updatedBy: options.actor,
      updatedAt: timestamp,
      activityLog: [
        {
          who: options.actor,
          action:
            amount > 0
              ? `Set service charge BDT ${amount.toLocaleString()} (${cleanDesc})`
              : 'Cleared optional service charge (BDT 0)',
          time: timestamp,
        },
        ...record.activityLog,
      ],
    },
  };
}

export function recordComplaintServicePayment(
  record: WarrantyRecord,
  options: {
    actor: string;
    amount: number;
    date: string;
    method: string;
    note?: string;
    timestamp?: string;
  }
): { ok: true; record: WarrantyRecord } | { ok: false; error: string } {
  const summary = computeServiceChargeSummary(record.serviceCharge);
  if (summary.totalCharge <= 0) {
    return { ok: false, error: 'Add a service charge amount before recording a payment.' };
  }

  const amount = Number(options.amount);
  if (!Number.isInteger(amount) || amount <= 0) {
    return { ok: false, error: 'Enter a payment amount greater than 0.' };
  }
  if (amount > summary.remainingAmount) {
    return {
      ok: false,
      error: `Payment (BDT ${amount.toLocaleString()}) exceeds remaining service charge (BDT ${summary.remainingAmount.toLocaleString()}).`,
    };
  }
  if (!options.date) {
    return { ok: false, error: 'Select a payment date.' };
  }

  const timestamp = options.timestamp || 'Just now';
  const entry: ServicePaymentEntry = {
    id: `spay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    amount,
    date: options.date,
    method: options.method || 'Cash at Showroom',
    note: options.note?.trim() || undefined,
    recordedBy: options.actor,
  };

  const nextPayments = [entry, ...(record.serviceCharge?.payments || [])];
  const nextCharge: ServiceChargeDetails = {
    description: record.serviceCharge?.description || 'Service / Repair Fee',
    chargeAmount: summary.totalCharge,
    payments: nextPayments,
    updatedBy: options.actor,
    updatedAt: timestamp,
  };
  const nextSummary = computeServiceChargeSummary(nextCharge);

  return {
    ok: true,
    record: {
      ...record,
      serviceCharge: nextCharge,
      updatedBy: options.actor,
      updatedAt: timestamp,
      activityLog: [
        {
          who: options.actor,
          action: `Recorded service charge payment of BDT ${amount.toLocaleString()} (${entry.method}) · Status: ${nextSummary.paymentStatus}`,
          time: timestamp,
        },
        ...record.activityLog,
      ],
    },
  };
}

/**
 * Safely migrates legacy persisted warranty records into the simplified complaint model
 * without deleting records or modifying original delivery dates/durations.
 */
export function normalizeWarrantyRecord(raw: WarrantyRecord & Record<string, unknown>): WarrantyRecord {
  const legacyStatus = String(raw.status || '');
  let hasComplaint = typeof raw.hasComplaint === 'boolean' ? raw.hasComplaint : true;
  let status: ComplaintStatus = 'New Complaint';

  if (legacyStatus === 'New Complaint') {
    hasComplaint = true;
    status = 'New Complaint';
  } else if (legacyStatus === 'Accepted / In Progress') {
    hasComplaint = true;
    status = 'Accepted / In Progress';
  } else if (legacyStatus === 'Completed') {
    hasComplaint = true;
    status = 'Completed';
  } else if (legacyStatus === 'Rejected') {
    hasComplaint = true;
    status = 'Rejected';
  } else if (legacyStatus === 'Under Inspection' || legacyStatus === 'Approved') {
    hasComplaint = true;
    status = 'Accepted / In Progress';
  } else if (legacyStatus === 'Awaiting Information') {
    hasComplaint = true;
    status = 'New Complaint';
  } else if (legacyStatus === 'No Active Claim' || legacyStatus === 'Pending Delivery') {
    hasComplaint = false;
    status = 'New Complaint';
  }

  let serviceCharge = raw.serviceCharge;
  if (!serviceCharge && typeof raw.paidEstimate === 'string' && raw.paidEstimate.trim()) {
    const parsedCharge = parseFloat(raw.paidEstimate.replace(/,/g, ''));
    if (!Number.isNaN(parsedCharge) && parsedCharge > 0) {
      const isPaid = String(raw.paymentInfo || '').toLowerCase().includes('paid');
      serviceCharge = {
        description: String(raw.finalResolution || 'Out-of-warranty repair service'),
        chargeAmount: parsedCharge,
        payments: isPaid
          ? [
              {
                id: `spay-legacy-${raw.id}`,
                amount: parsedCharge,
                date: String(raw.deliveryDate || APP_REFERENCE_TODAY_ISO),
                method: 'Showroom Payment',
                note: String(raw.paymentInfo || ''),
                recordedBy: String(raw.updatedBy || 'Showroom Staff'),
              },
            ]
          : [],
      };
    }
  }

  return {
    id: raw.id,
    formId: raw.formId,
    showroom: raw.showroom,
    customerName: raw.customerName,
    phone: raw.phone,
    address: raw.address,
    invoiceNo: raw.invoiceNo,
    invoiceDate: raw.invoiceDate,
    invoicePayment: raw.invoicePayment,
    productName: raw.productName,
    productSpec: raw.productSpec,
    durationMonths:
      typeof raw.durationMonths === 'number' && Number.isFinite(raw.durationMonths)
        ? Math.max(0, Math.round(raw.durationMonths))
        : 24,
    durationLabel:
      raw.durationLabel ||
      formatWarrantyPeriodText(
        typeof raw.durationMonths === 'number' && Number.isFinite(raw.durationMonths)
          ? Math.max(0, Math.round(raw.durationMonths))
          : 24
      ),
    deliveryDate: raw.deliveryDate || '',
    hasComplaint,
    complaintDate: raw.complaintDate || raw.invoiceDate || APP_REFERENCE_TODAY_ISO,
    status,
    problemDesc: raw.problemDesc || '',
    inspectionNotes: raw.inspectionNotes || '',
    rejectionReason: raw.rejectionReason || '',
    serviceCharge,
    photos: Array.isArray(raw.photos) ? raw.photos : [],
    createdBy: raw.createdBy,
    createdAt: raw.createdAt,
    acceptedBy: raw.acceptedBy,
    acceptedAt: raw.acceptedAt,
    updatedBy: raw.updatedBy,
    updatedAt: raw.updatedAt,
    completedBy: raw.completedBy,
    completedAt: raw.completedAt,
    rejectedBy: raw.rejectedBy,
    rejectedAt: raw.rejectedAt,
    prevClaims: Array.isArray(raw.prevClaims) ? raw.prevClaims : [],
    activityLog: Array.isArray(raw.activityLog) ? raw.activityLog : [],
  };
}
