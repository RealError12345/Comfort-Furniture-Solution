import type { FactoryOrder } from '../types';

export type FactoryNoticeBucket = 'overdue' | 'today' | 'soon' | 'week' | 'later' | 'nodate';

export const FACTORY_NOTICE_BUCKETS: FactoryNoticeBucket[] = ['overdue', 'today', 'soon', 'week', 'later', 'nodate'];

export const FACTORY_NOTICE_LABEL: Record<FactoryNoticeBucket, string> = {
  overdue: 'Overdue - delivery date passed',
  today: 'Due today',
  soon: 'Due soon (1-3 days)',
  week: 'This week (4-7 days)',
  later: 'Upcoming (8+ days)',
  nodate: 'No delivery date set',
};

export interface FactoryNotice {
  order: FactoryOrder;
  daysLeft: number | null; // negative = days late
  bucket: FactoryNoticeBucket;
}

function dayNumber(iso: string | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000 : null;
}

export function bucketForDays(days: number | null): FactoryNoticeBucket {
  if (days === null) return 'nodate';
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days <= 3) return 'soon';
  if (days <= 7) return 'week';
  return 'later';
}

export function describeDaysLeft(days: number | null): string {
  if (days === null) return 'No date';
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} late`;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

/** Factory work still to do (production not Completed, not delivered), by expected delivery date. */
export function buildFactoryNotices(orders: FactoryOrder[], todayIso: string): FactoryNotice[] {
  const today = dayNumber(todayIso);
  return orders
    .filter((o) => o.productionStatus !== 'Completed' && o.deliveryStatus !== 'Delivered')
    .map((order) => {
      const due = dayNumber(order.expectedDeliveryDate);
      const daysLeft = due !== null && today !== null ? due - today : null;
      return { order, daysLeft, bucket: bucketForDays(daysLeft) };
    })
    .sort((a, b) => (a.daysLeft ?? 99999) - (b.daysLeft ?? 99999));
}
