import type { DeliveryStatus, ProductionStatus, UserRole } from '../types';

export const PRODUCTION_STAGES: ProductionStatus[] = ['Not Started', 'In Progress', 'Completed'];

export const DELIVERY_STAGES: DeliveryStatus[] = [
  'Pending',
  'Scheduled',
  'Out for Delivery',
  'Delivered',
  'Overdue',
];

export interface ProductionVisualMeta {
  status: ProductionStatus;
  label: string;
  stageIndex: 0 | 1 | 2;
  /** Red for Not Started, Yellow/Amber for In Progress, Green for Completed */
  dotClass: string;
  badgeClass: string;
  barClass: string;
  tone: 'error' | 'warning' | 'success';
}

export function getProductionVisualMeta(status?: ProductionStatus | null): ProductionVisualMeta {
  switch (status) {
    case 'Completed':
      return {
        status: 'Completed',
        label: 'Completed',
        stageIndex: 2,
        dotClass: 'bg-emerald-500',
        badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35',
        barClass: 'bg-emerald-500',
        tone: 'success',
      };
    case 'In Progress':
      return {
        status: 'In Progress',
        label: 'In Progress',
        stageIndex: 1,
        dotClass: 'bg-amber-400',
        badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/40',
        barClass: 'bg-amber-400',
        tone: 'warning',
      };
    case 'Not Started':
    default:
      return {
        status: 'Not Started',
        label: 'Not Started',
        stageIndex: 0,
        dotClass: 'bg-rose-500',
        badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/35',
        barClass: 'bg-rose-500',
        tone: 'error',
      };
  }
}

export interface DeliveryVisualMeta {
  status: DeliveryStatus;
  label: string;
  stageIndex: number;
  badgeClass: string;
  tone: 'neutral' | 'info' | 'gold' | 'success' | 'error' | 'warning';
}

export function getDeliveryVisualMeta(status?: DeliveryStatus | null): DeliveryVisualMeta {
  switch (status) {
    case 'Delivered':
      return {
        status: 'Delivered',
        label: 'Delivered',
        stageIndex: 3,
        badgeClass: 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-200 border border-emerald-600/35',
        tone: 'success',
      };
    case 'Out for Delivery':
      return {
        status: 'Out for Delivery',
        label: 'Out for Delivery',
        stageIndex: 2,
        badgeClass: 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border border-sky-500/35',
        tone: 'info',
      };
    case 'Scheduled':
      return {
        status: 'Scheduled',
        label: 'Scheduled',
        stageIndex: 1,
        badgeClass: 'bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border border-indigo-500/35',
        tone: 'info',
      };
    case 'Overdue':
      return {
        status: 'Overdue',
        label: 'Overdue',
        stageIndex: 0,
        badgeClass: 'bg-rose-600/15 text-rose-800 dark:text-rose-300 border border-rose-600/35',
        tone: 'error',
      };
    case 'Pending':
    default:
      return {
        status: 'Pending',
        label: 'Pending',
        stageIndex: 0,
        badgeClass: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border border-slate-500/30',
        tone: 'neutral',
      };
  }
}

export function canDeliverInvoiceProducts(
  invoice: { productionStatus?: ProductionStatus | null; isDemo?: boolean },
  role: UserRole,
  targetStatus: DeliveryStatus,
  currentDeliveryStatus?: DeliveryStatus | null
): { allowed: boolean; reason?: string } {
  if (targetStatus !== 'Out for Delivery' && targetStatus !== 'Delivered') {
    return { allowed: true };
  }
  if (role === 'demo' || invoice.isDemo) {
    return { allowed: true };
  }
  if (role === 'admin' && currentDeliveryStatus === 'Delivered' && targetStatus === 'Delivered') {
    return { allowed: true };
  }
  if (invoice.productionStatus !== 'Completed') {
    return {
      allowed: false,
      reason:
        'Products cannot be dispatched or marked Delivered until the Factory Manager sets production status to Completed.',
    };
  }
  return { allowed: true };
}

/**
 * Strip all financial fields from an invoice-like object when constructing
 * strictly non-financial factory projections in test or sandbox code.
 */
export function assertNonFinancialFactoryRecord(record: Record<string, unknown>): boolean {
  const forbiddenKeys = [
    'unitPrice',
    'unit_price',
    'deliveryFee',
    'delivery_fee',
    'vatRate',
    'vat_rate',
    'discount',
    'payments',
    'paymentNotes',
    'payment_notes',
    'plannedAdvance',
    'grandTotal',
    'paidAmount',
    'dueAmount',
  ];
  return !forbiddenKeys.some((k) => k in record);
}
