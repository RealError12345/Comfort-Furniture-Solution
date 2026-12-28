import type { Invoice } from '../types';

export type NoticeBucket = 'overdue' | 'today' | 'soon' | 'week' | 'later' | 'nodate';

export const NOTICE_BUCKET_ORDER: NoticeBucket[] = ['overdue', 'today', 'soon', 'week', 'later', 'nodate'];

export const NOTICE_BUCKET_LABEL: Record<NoticeBucket, string> = {
  overdue: 'Overdue',
  today: 'Due today',
  soon: 'Due soon (1-3 days)',
  week: 'This week (4-7 days)',
  later: 'Upcoming (8+ days)',
  nodate: 'No delivery date set',
};

export interface NoticeEntry {
  invoiceId: string;
  invoiceNo: string;
  showroomCode: string;
  customerName: string;
  customerPhone: string;
  expectedDeliveryDate: string;
  daysLeft: number | null; // negative = days late
  bucket: NoticeBucket;
  pendingItems: { name: string; status: string }[];
  totalItems: number;
}

function parseIsoDay(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000;
}

export function bucketForDays(days: number | null): NoticeBucket {
  if (days === null) return 'nodate';
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days <= 3) return 'soon';
  if (days <= 7) return 'week';
  return 'later';
}

/** Finalized, non-voided invoices that still have undelivered products, by expected delivery date. */
export function buildNotices(invoices: Invoice[], todayIso: string): NoticeEntry[] {
  const today = parseIsoDay(todayIso);
  const out: NoticeEntry[] = [];
  for (const inv of invoices) {
    if (inv.voided || inv.status !== 'Finalized') continue;
    const items = [
      ...inv.forms.map((f) => ({ name: f.productName, status: f.deliveryStatus || inv.deliveryStatus })),
      ...(inv.otherItems || []).map((o) => ({ name: o.productName, status: o.deliveryStatus || inv.deliveryStatus })),
    ];
    const pendingItems = items.filter((i) => i.status !== 'Delivered');
    if (items.length === 0 ? inv.deliveryStatus === 'Delivered' : pendingItems.length === 0) continue;
    const due = parseIsoDay(inv.expectedDeliveryDate);
    const daysLeft = due !== null && today !== null ? due - today : null;
    out.push({
      invoiceId: inv.id,
      invoiceNo: inv.invoiceNo,
      showroomCode: inv.showroomCode,
      customerName: inv.customerName,
      customerPhone: inv.customerPhone,
      expectedDeliveryDate: inv.expectedDeliveryDate,
      daysLeft,
      bucket: bucketForDays(daysLeft),
      pendingItems,
      totalItems: items.length,
    });
  }
  return out.sort((a, b) => (a.daysLeft ?? 99999) - (b.daysLeft ?? 99999));
}

export function describeDaysLeft(days: number | null): string {
  if (days === null) return 'No date';
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} late`;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}
