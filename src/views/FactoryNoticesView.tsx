import React, { useMemo, useState } from 'react';
import { AlertTriangle, BellRing, CalendarClock, CheckCircle2, Factory } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { DeliveryStatusPill, ProductionStatusPill } from '../components/ProductionTracker';
import {
  Button,
  CodeChip,
  EmptyState,
  HeaderBar,
  PageContainer,
  SelectField,
  StatCard,
  StatGrid,
  StatusBadge,
  Tone,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatShortDate, getLocalTodayIso } from '../data/seedData';
import {
  FACTORY_NOTICE_BUCKETS,
  FACTORY_NOTICE_LABEL,
  FactoryNoticeBucket,
  buildFactoryNotices,
  describeDaysLeft,
} from '../utils/factoryNotices';

const TONE: Record<FactoryNoticeBucket, Tone> = {
  overdue: 'error',
  today: 'warning',
  soon: 'warning',
  week: 'info',
  later: 'neutral',
  nodate: 'neutral',
};

/** Factory Manager notices: unfinished production work per branch, ordered by the invoice delivery date. */
export const FactoryNoticesView: React.FC = () => {
  const { factoryOrders, showrooms, setActiveSection } = useApp();
  const [branch, setBranch] = useState('ALL');
  const today = getLocalTodayIso();

  const notices = useMemo(() => buildFactoryNotices(factoryOrders, today), [factoryOrders, today]);
  const count = (b: FactoryNoticeBucket) => notices.filter((n) => n.bucket === b).length;

  const branches = useMemo(() => {
    const map = new Map<string, string>();
    showrooms.forEach((s) => map.set(s.code, s.name));
    factoryOrders.forEach((o) => map.set(o.showroomCode, o.showroomName || o.showroomCode));
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [showrooms, factoryOrders]);
  const visible = branch === 'ALL' ? branches : branches.filter(([c]) => c === branch);

  return (
    <AppShell
      headerContent={
        <HeaderBar title="Notices" subtitle="Production work still to finish, by branch, based on the invoice delivery date" />
      }
    >
      <PageContainer>
        <StatGrid cols={4}>
          <StatCard label="Overdue" value={count('overdue')} hint="Delivery date passed" icon={AlertTriangle} tone={count('overdue') ? 'error' : 'neutral'} />
          <StatCard label="Due today" value={count('today')} icon={BellRing} tone={count('today') ? 'warning' : 'neutral'} />
          <StatCard label="Due soon" value={count('soon')} hint="Next 1-3 days" icon={CalendarClock} tone="warning" />
          <StatCard label="Later" value={count('week') + count('later') + count('nodate')} hint="4 days or more" icon={Factory} tone="info" />
        </StatGrid>

        <SelectField wrapperClassName="w-full sm:w-60" value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="ALL">All branches</option>
          {branches.map(([code, name]) => (
            <option key={code} value={code}>
              {code} · {name}
            </option>
          ))}
        </SelectField>

        <div className="flex flex-col gap-4">
          {visible.map(([code, name]) => {
            const list = notices.filter((n) => n.order.showroomCode === code);
            return (
              <article key={code} className="saas-card overflow-hidden">
                <div className="px-5 py-3.5 border-b border-outline-variant flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CodeChip>{code}</CodeChip>
                    <span className="text-[14px] font-semibold text-on-surface">{name}</span>
                  </div>
                  <span className="text-[12.5px] text-on-surface-variant tabular-nums">
                    {list.length} unfinished {list.length === 1 ? 'order' : 'orders'}
                  </span>
                </div>
                {list.length === 0 ? (
                  <EmptyState icon={CheckCircle2} title="No works" description="Nothing is waiting for production in this branch." />
                ) : (
                  <div className="divide-y divide-outline-variant">
                    {FACTORY_NOTICE_BUCKETS.map((b) => {
                      const rows = list.filter((n) => n.bucket === b);
                      if (rows.length === 0) return null;
                      return (
                        <section key={b} className="px-5 py-3">
                          <div className="flex items-center gap-2 mb-2">
                            <StatusBadge tone={TONE[b]}>{FACTORY_NOTICE_LABEL[b]}</StatusBadge>
                            <span className="text-[12px] text-on-surface-variant">{rows.length}</span>
                          </div>
                          <div className="flex flex-col gap-2">
                            {rows.map(({ order, daysLeft }) => {
                              const items = [
                                ...order.forms.map((f) => f.productName),
                                ...order.otherItems.map((i) => i.productName),
                              ].filter(Boolean);
                              return (
                                <div
                                  key={order.id}
                                  className="rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-mono text-[13px] font-semibold text-primary">{order.invoiceNo}</span>
                                      <ProductionStatusPill status={order.productionStatus} />
                                      <DeliveryStatusPill status={order.deliveryStatus} />
                                    </div>
                                    <p className="text-[12.5px] text-on-surface mt-1">
                                      {order.customerName}
                                      {items.length > 0 && <span className="text-on-surface-variant"> · {items.join(', ')}</span>}
                                    </p>
                                    {order.productionNote && (
                                      <p className="text-[11.5px] text-on-surface-variant mt-0.5">Last note: {order.productionNote}</p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <span className="text-[12px] font-mono tabular-nums text-on-surface-variant">
                                      {order.expectedDeliveryDate ? formatShortDate(order.expectedDeliveryDate) : '—'} · {describeDaysLeft(daysLeft)}
                                    </span>
                                    <Button size="sm" variant="primary" onClick={() => setActiveSection('dashboard')}>
                                      Open board
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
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
