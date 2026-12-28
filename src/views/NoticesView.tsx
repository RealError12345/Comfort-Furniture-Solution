import React, { useMemo, useState } from 'react';
import { AlertTriangle, BellRing, CalendarClock, CheckCircle2, Truck } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { CodeChip, EmptyState, HeaderBar, PageContainer, SegmentedTabs, StatCard, StatGrid, StatusBadge, Tone } from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatShortDate, getLocalTodayIso } from '../data/seedData';
import {
  NOTICE_BUCKET_LABEL,
  NOTICE_BUCKET_ORDER,
  NoticeBucket,
  buildNotices,
  describeDaysLeft,
} from '../utils/notices';

const BUCKET_TONE: Record<NoticeBucket, Tone> = {
  overdue: 'error',
  today: 'warning',
  soon: 'warning',
  week: 'info',
  later: 'neutral',
  nodate: 'neutral',
};

export const NoticesView: React.FC = () => {
  const { invoices, showrooms, openInvoiceDetail } = useApp();
  const [branch, setBranch] = useState<string>('ALL');
  const today = getLocalTodayIso();

  const notices = useMemo(() => buildNotices(invoices, today), [invoices, today]);
  const count = (b: NoticeBucket) => notices.filter((n) => n.bucket === b).length;

  const codes = useMemo(() => {
    const set = new Set<string>(showrooms.map((s) => s.code));
    notices.forEach((n) => set.add(n.showroomCode));
    return Array.from(set).sort();
  }, [showrooms, notices]);
  const visibleCodes = branch === 'ALL' ? codes : codes.filter((c) => c === branch);

  return (
    <AppShell headerContent={<HeaderBar title="Notices" subtitle="Deliveries due, by branch, based on each invoice's expected delivery date" />}>
      <PageContainer>
        <StatGrid cols={4}>
          <StatCard label="Overdue" value={count('overdue')} hint="Past delivery date" icon={AlertTriangle} tone={count('overdue') ? 'error' : 'neutral'} />
          <StatCard label="Due today" value={count('today')} icon={BellRing} tone={count('today') ? 'warning' : 'neutral'} />
          <StatCard label="Due soon" value={count('soon')} hint="Next 1-3 days" icon={CalendarClock} tone="warning" />
          <StatCard label="This week+" value={count('week') + count('later') + count('nodate')} hint="4 days or more" icon={Truck} tone="info" />
        </StatGrid>

        <SegmentedTabs
          value={branch}
          onChange={setBranch}
          options={[
            { value: 'ALL', label: 'All branches', count: notices.length },
            ...codes.map((c) => ({ value: c, label: c, count: notices.filter((n) => n.showroomCode === c).length })),
          ]}
        />

        <div className="flex flex-col gap-4">
          {visibleCodes.map((code) => {
            const list = notices.filter((n) => n.showroomCode === code);
            const name = showrooms.find((s) => s.code === code)?.name;
            return (
              <article key={code} className="saas-card overflow-hidden">
                <div className="px-5 py-3.5 border-b border-outline-variant flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CodeChip>{code}</CodeChip>
                    <span className="text-[14px] font-semibold text-on-surface">{name || 'Branch'}</span>
                  </div>
                  <span className="text-[12.5px] text-on-surface-variant tabular-nums">
                    {list.length} pending {list.length === 1 ? 'delivery' : 'deliveries'}
                  </span>
                </div>
                {list.length === 0 ? (
                  <EmptyState icon={CheckCircle2} title="No works" description="No pending deliveries for this branch." />
                ) : (
                  <div className="divide-y divide-outline-variant">
                    {NOTICE_BUCKET_ORDER.map((b) => {
                      const rows = list.filter((n) => n.bucket === b);
                      if (rows.length === 0) return null;
                      return (
                        <section key={b} className="px-5 py-3">
                          <div className="flex items-center gap-2 mb-2">
                            <StatusBadge tone={BUCKET_TONE[b]}>{NOTICE_BUCKET_LABEL[b]}</StatusBadge>
                            <span className="text-[12px] text-on-surface-variant">{rows.length}</span>
                          </div>
                          <div className="flex flex-col gap-2">
                            {rows.map((n) => (
                              <button
                                key={n.invoiceId}
                                type="button"
                                onClick={() => openInvoiceDetail(n.invoiceId)}
                                className="text-left rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 hover:border-primary transition-colors"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[13px] font-semibold text-on-surface">
                                    <span className="font-mono text-primary mr-2">{n.invoiceNo}</span>
                                    {n.customerName}
                                  </span>
                                  <span className="text-[12px] font-mono tabular-nums text-on-surface-variant">
                                    {n.expectedDeliveryDate ? formatShortDate(n.expectedDeliveryDate) : '—'} · {describeDaysLeft(n.daysLeft)}
                                  </span>
                                </div>
                                <p className="text-[12px] text-on-surface-variant mt-1">
                                  {n.pendingItems.length} of {n.totalItems} item{n.totalItems === 1 ? '' : 's'} not delivered:{' '}
                                  {n.pendingItems.map((i) => `${i.name} (${i.status === 'Pending' ? 'Not Started' : i.status === 'Scheduled' ? 'In Progress' : i.status})`).join(', ')}
                                </p>
                              </button>
                            ))}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </PageContainer>
    </AppShell>
  );
};
