import { useClosedThrough } from '../utils/useClosedThrough';
import { useMyInvoicesOnly } from '../utils/useMyInvoicesOnly';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Calendar,
  FilePlus2,
  FileText,
  Search,
  ShieldAlert,
  Store,
  TrendingUp,
  Truck,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { DailyNoticesPanel } from '../components/DailyNoticesPanel';
import { NewCustomerModal } from '../components/NewCustomerModal';
import { DeliveryStatusPill, ProductionStatusPill } from '../components/ProductionTracker';
import { useApp } from '../context/AppContext';
import { computeInvoiceTotals, formatBDT, formatShortDate, getLocalTodayIso } from '../data/seedData';
import { isSale } from '../utils/analytics/engine';
import { useOutsideClick } from '../hooks/useOutsideClick';
import { formatInvoiceItemsSummary } from '../utils/otherProducts';
import { matchesCustomerSearch } from '../utils/phone';

export const StaffDashboardView: React.FC = () => {
  const {
    activeStaff,
    activeShowroom,
    invoices,
    warranties,
    activities,
    customers,
    startNewInvoice,
    openInvoiceDetail,
    openInvoiceDraft,
    openCustomerProfile,
    openWarrantyClaim,
    setActiveSection,
    formatInvoiceNo,
  } = useApp();
  const closedThrough = useClosedThrough();
  const mine = useMyInvoicesOnly();

  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);
  const [isCustomerSearchOpen, setIsCustomerSearchOpen] = useState(false);
  const [customerQuery, setCustomerQuery] = useState('');
  const customerSearchPanelRef = useRef<HTMLDivElement>(null);

  const closeCustomerSearch = useCallback(() => {
    setIsCustomerSearchOpen(false);
    setCustomerQuery('');
  }, []);

  useOutsideClick(customerSearchPanelRef, isCustomerSearchOpen, closeCustomerSearch);

  // Strictly scoped to activeShowroom only
  const showroomInvoices = useMemo(
    () => invoices.filter((i) => i.showroomCode === activeShowroom.code),
    [invoices, activeShowroom.code]
  );

  const showroomWarranties = useMemo(
    () => warranties.filter((w) => w.showroom === activeShowroom.code),
    [warranties, activeShowroom.code]
  );

  const showroomActivities = useMemo(
    () => activities.filter((a) => a.showroomCode === activeShowroom.code),
    [activities, activeShowroom.code]
  );

  const todayIso = useMemo(() => getLocalTodayIso(), []);

  const metrics = useMemo(() => {
    let todaySales = 0;
    let todayCount = 0;
    let totalValue = 0;
    let collected = 0;
    let due = 0;
    let dueCount = 0;
    let pendingDeliveries = 0;

    showroomInvoices.filter(isSale).forEach((inv) => {
      const c = computeInvoiceTotals(inv);
      if (inv.invoiceDate > closedThrough) {
        totalValue += c.grandTotal;
        collected += c.paidAmount;
      }
      due += c.dueAmount;
      if (c.dueAmount > 0) dueCount += 1;
      if (inv.invoiceDate === todayIso) {
        todaySales += c.grandTotal;
        todayCount += 1;
      }
      if (inv.deliveryStatus !== 'Delivered') {
        pendingDeliveries += 1;
      }
    });

    const warrantyTasks = showroomWarranties.filter(
      (w) =>
        w.hasComplaint &&
        (w.status === 'New Complaint' || w.status === 'Accepted / In Progress')
    ).length;

    return {
      todaySales,
      todayCount,
      totalValue,
      collected,
      due,
      dueCount,
      pendingDeliveries,
      warrantyTasks,
    };
  }, [showroomInvoices, showroomWarranties, todayIso, closedThrough]);

  const nextInvoiceNo = formatInvoiceNo(activeShowroom.code, activeShowroom.nextSequence);

  const upcomingDeliveries = useMemo(
    () => showroomInvoices.filter((i) => isSale(i) && i.deliveryStatus !== 'Delivered').slice(0, 4),
    [showroomInvoices]
  );

  const showroomWarrantyList = useMemo(
    () =>
      showroomWarranties
        .filter(
          (w) =>
            w.hasComplaint &&
            (w.status === 'New Complaint' || w.status === 'Accepted / In Progress')
        )
        .slice(0, 4),
    [showroomWarranties]
  );

  const searchMatches = useMemo(() => {
    if (!customerQuery.trim()) return customers.slice(0, 6);
    return customers.filter((c) =>
      matchesCustomerSearch(customerQuery, {
        name: c.name,
        phone: c.phone,
        extra: c.address,
      })
    );
  }, [customers, customerQuery]);

  const getFormsSummary = (inv: (typeof invoices)[number]) => formatInvoiceItemsSummary(inv);

  return (
    <AppShell
      headerContent={
        <div className="flex flex-wrap items-center justify-between gap-3 w-full">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-[19px] font-semibold text-on-surface">
                {activeShowroom.name}
              </h1>
              <span className="px-2 py-0.5 rounded bg-primary-container text-primary font-mono text-[11.5px] font-semibold">
                CFS-{activeShowroom.code}
              </span>
            </div>
            <p className="text-[12.5px] text-on-surface-variant">
              Staff Workspace · Next Sequential Invoice:{' '}
              <span className="font-mono font-semibold text-on-surface">{nextInvoiceNo}</span>
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsCustomerSearchOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-outline-variant bg-surface-container-low hover:bg-surface-container text-[12.5px] font-medium text-tertiary transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              Find Customer
            </button>
            <button
              type="button"
              onClick={() => startNewInvoice()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl saas-gradient-accent text-on-solid text-[13px] font-semibold shadow-[var(--shadow-sm)] hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4" />
              Quick Create Invoice
            </button>
          </div>
        </div>
      }
    >
      <div className="px-4 py-6 lg:px-8 lg:py-8 max-w-[1440px] mx-auto space-y-6">
        {/* Welcome Banner */}
        <section className="saas-card cf-hero p-6 lg:p-8 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container text-[11.5px] font-medium">
                <Store className="w-3.5 h-3.5" />
                Assigned Showroom: {activeShowroom.name} ({activeShowroom.code})
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-container text-tertiary text-[11.5px] font-medium">
                <Calendar className="w-3.5 h-3.5" />
                {formatShortDate(todayIso)}
              </span>
            </div>
            <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-on-surface">
              Welcome, {activeStaff.name}
            </h2>
            <p className="text-[13px] text-on-surface-variant">
              Showing orders, customer balances, deliveries, and warranty tasks exclusively for{' '}
              <strong>{activeShowroom.name}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => startNewInvoice()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-on-solid text-[12.5px] font-semibold"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              Create Invoice
            </button>
            <button
              type="button"
              onClick={() => setIsCustomerSearchOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-on-surface text-[12.5px] font-semibold"
            >
              <Search className="w-3.5 h-3.5 text-primary" />
              Search Customer
            </button>
            <button
              type="button"
              onClick={() => setIsAddCustomerOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-on-surface text-[12.5px] font-semibold"
            >
              <UserPlus className="w-3.5 h-3.5 text-success-strong" />
              Add Customer
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('warranty')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-on-surface text-[12.5px] font-semibold"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-warning" />
              Warranty Claims
            </button>
          </div>
        </section>

        {/* Daily Branch Operations Notices */}
        <DailyNoticesPanel />

        {/* Showroom KPI Cards */}
        <section
          aria-label="Showroom Metrics"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-4"
        >
          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">{mine ? 'My sales today' : 'Today’s Sales'}</span>
              <span className="w-8 h-8 rounded-lg bg-primary-container text-primary flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p
                title={formatBDT(metrics.todaySales, 0)}
                className="font-display text-[clamp(1rem,1.25vw,1.25rem)] leading-snug font-semibold text-on-surface tabular-nums break-words"
              >
                {formatBDT(metrics.todaySales, 0)}
              </p>
              <p className="text-[11.5px] text-on-surface-variant mt-1">
                {metrics.todayCount} orders · {formatShortDate(todayIso)}
              </p>
            </div>
          </article>

          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">{mine ? 'My sales' : 'Showroom Invoices'}</span>
              <span className="w-8 h-8 rounded-lg bg-success-container text-success-strong flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p className="font-display text-[clamp(1rem,1.25vw,1.25rem)] leading-snug font-semibold text-on-surface tabular-nums break-words">
                {showroomInvoices.filter((i) => isSale(i) && i.invoiceDate > closedThrough).length}
              </p>
              <p className="text-[11.5px] text-on-surface-variant mt-1 break-words">
                Total {formatBDT(metrics.totalValue, 0)}
              </p>
            </div>
          </article>

          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">Pending Payments</span>
              <span className="w-8 h-8 rounded-lg bg-warning-container text-warning flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p
                title={formatBDT(metrics.due, 0)}
                className="font-display text-[clamp(1rem,1.25vw,1.25rem)] leading-snug font-semibold text-on-surface tabular-nums break-words"
              >
                {formatBDT(metrics.due, 0)}
              </p>
              <p className="text-[11.5px] text-warning font-medium mt-1">
                {metrics.dueCount} open invoices
              </p>
            </div>
          </article>

          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">Pending Deliveries</span>
              <span className="w-8 h-8 rounded-lg bg-success-container text-success flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p className="font-display text-[clamp(1rem,1.25vw,1.25rem)] leading-snug font-semibold text-on-surface tabular-nums break-words">
                {metrics.pendingDeliveries}
              </p>
              <p className="text-[11.5px] text-on-surface-variant mt-1">
                Scheduled at {activeShowroom.code}
              </p>
            </div>
          </article>

          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">Warranty Tasks</span>
              <span className="w-8 h-8 rounded-lg bg-success-container text-success-strong flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p className="font-display text-[clamp(1rem,1.25vw,1.25rem)] leading-snug font-semibold text-on-surface tabular-nums break-words">
                {metrics.warrantyTasks}
              </p>
              <p className="text-[11.5px] text-on-surface-variant mt-1">
                {activeShowroom.code} claims &amp; pending activation
              </p>
            </div>
          </article>
        </section>

        {/* Showroom Invoices Table + Upcoming Deliveries */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-8 saas-card overflow-hidden">
            <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-[15.5px] font-semibold text-on-surface">
                  {mine ? 'My Invoices' : 'Showroom Invoices'}
                </h2>
                <p className="text-[12px] text-on-surface-variant">
                  {activeShowroom.name} ({activeShowroom.code}) orders only
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('invoices')}
                className="text-[12.5px] font-semibold text-primary hover:underline"
              >
                View All {activeShowroom.code} Invoices
              </button>
            </div>
            <div className="md:hidden divide-y divide-outline-variant">
              {showroomInvoices.map((inv) => {
                const calc = computeInvoiceTotals(inv);
                const isDraft = inv.status === 'Draft';
                return (
                  <div key={inv.id} className="p-4 flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-[13px] font-semibold text-primary">
                          {inv.invoiceNo}
                        </p>
                        <p className="font-semibold text-[13.5px] text-on-surface mt-0.5 truncate">
                          {inv.customerName}
                        </p>
                        <p className="text-[11.5px] text-on-surface-variant">
                          {getFormsSummary(inv)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          isDraft
                            ? 'bg-surface-container text-tertiary'
                            : calc.paymentStatus === 'Paid'
                            ? 'bg-success-container text-on-success-container'
                            : calc.paymentStatus === 'Partially Paid'
                            ? 'bg-warning-container text-on-warning-container'
                            : 'bg-error-container text-on-error-container'
                        }`}
                      >
                        {isDraft ? 'Draft' : calc.paymentStatus}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl bg-surface-container-low border border-outline-variant px-3 py-2 text-[12px] tabular-nums">
                      <div>
                        <span className="text-on-surface-variant">Total: </span>
                        <span className="font-mono font-semibold text-on-surface">{formatBDT(calc.grandTotal, 0)}</span>
                      </div>
                      <div>
                        <span className="text-on-surface-variant">Due: </span>
                        <span className="font-mono font-semibold text-warning">{isDraft ? '—' : formatBDT(calc.dueAmount, 0)}</span>
                      </div>
                    </div>
                    {isDraft ? (
                      <button
                        type="button"
                        onClick={() => openInvoiceDraft(inv.id)}
                        className="w-full py-2 rounded-xl bg-primary-container text-primary text-[12.5px] font-semibold hover:bg-primary-container-high"
                      >
                        Resume Draft
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openInvoiceDetail(inv.id)}
                        className="w-full py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-[12.5px] font-semibold text-on-surface"
                      >
                        {calc.dueAmount > 0 ? 'Add Payment' : 'View Invoice'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[720px] text-left border-collapse">
                <thead>
                  <tr className="bg-surface-container-low border-b border-outline-variant text-[11px] font-semibold text-on-surface-variant">
                    <th className="py-3 px-4">Invoice No</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Forms</th>
                    <th className="py-3 px-4 text-right">Grand Total</th>
                    <th className="py-3 px-4 text-right">Due</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container text-[13px]">
                  {showroomInvoices.map((inv) => {
                    const calc = computeInvoiceTotals(inv);
                    const isDraft = inv.status === 'Draft';
                    return (
                      <tr key={inv.id} className="hover:bg-surface-container-low transition-colors">
                        <td className="py-3.5 px-4 font-mono text-[12.5px] font-semibold text-primary">
                          {inv.invoiceNo}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-on-surface">{inv.customerName}</p>
                          <p className="font-mono text-[11.5px] text-on-surface-variant">
                            {inv.customerPhone}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-[12.5px] text-tertiary">
                          {getFormsSummary(inv)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-semibold text-on-surface tabular-nums">
                          {formatBDT(calc.grandTotal, 0)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-semibold text-warning tabular-nums">
                          {isDraft ? '—' : formatBDT(calc.dueAmount, 0)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                isDraft
                                  ? 'bg-surface-container text-tertiary'
                                  : calc.paymentStatus === 'Paid'
                                  ? 'bg-success-container text-on-success-container'
                                  : calc.paymentStatus === 'Partially Paid'
                                  ? 'bg-warning-container text-on-warning-container'
                                  : 'bg-error-container text-on-error-container'
                              }`}
                            >
                              {isDraft ? 'Draft' : calc.paymentStatus}
                            </span>
                            {!isDraft && !inv.voided && (
                              <div className="flex items-center gap-1 flex-wrap">
                                <ProductionStatusPill status={inv.productionStatus} />
                                <DeliveryStatusPill status={inv.deliveryStatus} />
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {isDraft ? (
                            <button
                              type="button"
                              onClick={() => openInvoiceDraft(inv.id)}
                              className="px-3 py-1.5 rounded-lg bg-primary-container text-primary text-[12px] font-semibold hover:bg-primary-container-high whitespace-nowrap"
                            >
                              Resume
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openInvoiceDetail(inv.id)}
                              className="px-3 py-1.5 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-[12px] font-semibold text-on-surface whitespace-nowrap"
                            >
                              {calc.dueAmount > 0 ? 'Add Payment' : 'View'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <div className="xl:col-span-4 space-y-5">
            {/* Upcoming Deliveries */}
            <section className="saas-card saas-card-float overflow-hidden">
              <div className="px-4 py-3.5 border-b border-outline-variant flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-primary" />
                  <h2 className="font-display text-[14.5px] font-semibold text-on-surface">
                    {mine ? 'My Deliveries' : 'Showroom Deliveries'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection('deliveries')}
                  className="text-[12px] font-semibold text-primary hover:underline"
                >
                  Manage
                </button>
              </div>
              <div className="divide-y divide-surface-container">
                {upcomingDeliveries.length === 0 ? (
                  <div className="p-6 text-center text-[12.5px] text-on-surface-variant">
                    All {activeShowroom.code} orders have been delivered.
                  </div>
                ) : (
                  upcomingDeliveries.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => openInvoiceDetail(inv.id)}
                      className="w-full px-4 py-3 text-left hover:bg-surface-container-low transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] font-semibold text-primary">
                          {inv.invoiceNo}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-surface-container text-tertiary text-[11px] font-medium">
                          {formatShortDate(inv.expectedDeliveryDate)}
                        </span>
                      </div>
                      <p className="text-[13px] font-semibold text-on-surface mt-1">
                        {inv.customerName}
                      </p>
                      <p className="text-[11.5px] text-on-surface-variant truncate">
                        {inv.customerAddress.split(',')[0]} ·{' '}
                        {inv.forms[0]?.productName || inv.otherItems?.[0]?.productName || 'Order'}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </section>

            {/* Showroom Warranty Tasks */}
            <section className="saas-card saas-card-float overflow-hidden">
              <div className="px-4 py-3.5 border-b border-outline-variant flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-success-strong" />
                  <h2 className="font-display text-[14.5px] font-semibold text-on-surface">
                    Warranty Tasks ({activeShowroom.code})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection('warranty-dashboard')}
                  className="text-[12px] font-semibold text-primary hover:underline"
                >
                  Overview
                </button>
              </div>
              <div className="divide-y divide-surface-container">
                {showroomWarrantyList.length === 0 ? (
                  <div className="p-6 text-center text-[12.5px] text-on-surface-variant">
                    No active warranty complaints for this showroom.
                  </div>
                ) : (
                  showroomWarrantyList.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => openWarrantyClaim(w.id)}
                      className="w-full px-4 py-3 text-left hover:bg-surface-container-low transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] font-semibold text-success-strong">
                          {w.id}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10.5px] font-semibold ${
                            w.status === 'New Complaint'
                              ? 'bg-primary-container text-primary'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {w.status}
                        </span>
                      </div>
                      <p className="text-[12.5px] font-semibold text-on-surface truncate mt-1">
                        {w.productName}
                      </p>
                      <p className="text-[11.5px] text-on-surface-variant truncate">
                        {w.customerName} · {w.phone}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </section>

            {/* Recent Showroom Customer Activity */}
            <section className="saas-card saas-card-float overflow-hidden">
              <div className="px-4 py-3.5 border-b border-outline-variant flex items-center gap-2">
                <Activity className="w-4 h-4 text-success" />
                <h2 className="font-display text-[14.5px] font-semibold text-on-surface">
                  Recent Showroom Activity
                </h2>
              </div>
              <div className="divide-y divide-surface-container">
                {showroomActivities.length === 0 ? (
                  <div className="p-5 text-center text-[12.5px] text-on-surface-variant">
                    No recent activity logged for {activeShowroom.code}.
                  </div>
                ) : (
                  showroomActivities.slice(0, 4).map((act) => (
                    <div key={act.id} className="px-4 py-3">
                      <p className="text-[12.5px] text-on-surface">
                        <span className="font-semibold">{act.actor}</span> {act.message}
                      </p>
                      <p className="text-[11px] text-on-surface-variant mt-0.5">{act.timestamp}</p>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      </div>

      {/* Customer Search Modal */}
      {isCustomerSearchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customer Search"
          className="fixed inset-0 z-50 bg-scrim/45 backdrop-blur-[2px] flex items-start justify-center p-4 pt-14"
        >
          <div
            ref={customerSearchPanelRef}
            className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-2xl cf-pop bg-surface border border-outline-variant shadow-[var(--shadow-lg)] overflow-hidden"
          >
            <div className="p-4 border-b border-outline-variant flex items-center gap-3">
              <Search className="w-4 h-4 text-primary shrink-0" />
              <input
                type="text"
                autoFocus
                placeholder="Search customer by name or mobile (017..., +88017..., 17...)..."
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    closeCustomerSearch();
                  }
                }}
                className="flex-1 text-[14px] text-on-surface focus:outline-none"
              />
              <button
                type="button"
                onClick={closeCustomerSearch}
                className="px-2.5 py-1 rounded-md border border-outline-variant text-[12px] font-semibold text-on-surface-variant"
              >
                Close
              </button>
            </div>
            <div className="max-h-[340px] overflow-y-auto divide-y divide-surface-container">
              {searchMatches.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-[13px] text-on-surface-variant">No customers found</p>
                  <button
                    type="button"
                    onClick={() => {
                      closeCustomerSearch();
                      setIsAddCustomerOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-solid text-[12px] font-semibold"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Add New Customer
                  </button>
                </div>
              ) : (
                searchMatches.map((c) => (
                  <div
                    key={c.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-surface-container-low"
                  >
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-on-surface truncate">
                        {c.name}
                      </p>
                      <p className="text-[12px] text-on-surface-variant truncate">
                        <span className="font-mono text-primary">{c.phone}</span> · {c.address}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomerSearchOpen(false);
                          openCustomerProfile(c.id);
                        }}
                        className="px-2.5 py-1.5 rounded-xl border border-outline text-[12px] font-semibold text-on-surface hover:bg-surface"
                      >
                        History
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomerSearchOpen(false);
                          startNewInvoice(undefined, c);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-primary text-on-solid text-[12px] font-semibold hover:bg-primary-hover"
                      >
                        New Invoice
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <NewCustomerModal
        isOpen={isAddCustomerOpen}
        onClose={() => setIsAddCustomerOpen(false)}
      />
    </AppShell>
  );
};
