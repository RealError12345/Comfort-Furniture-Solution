import { useClosedThrough } from '../utils/useClosedThrough';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Calendar,
  CreditCard,
  Factory,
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
import {
  DeliveryStatusPill,
  ProductionStatusPill,
} from '../components/ProductionTracker';
import { SelectField } from '../components/ui';
import { NewCustomerModal } from '../components/NewCustomerModal';
import { useApp } from '../context/AppContext';
import { computeInvoiceTotals, formatBDT, formatShortDate, getLocalTodayIso } from '../data/seedData';
import { isSale } from '../utils/analytics/engine';
import { useOutsideClick } from '../hooks/useOutsideClick';
import { formatInvoiceItemsSummary } from '../utils/otherProducts';
import { matchesCustomerSearch } from '../utils/phone';
import { aggregateServiceCharges } from '../utils/serviceCharges';

type AnalyticsRange = 'daily' | 'weekly' | 'monthly';

export const AdminDashboardView: React.FC = () => {
  const {
    showrooms,
    invoices,
    warranties,
    customers,
    activities,
    startNewInvoice,
    setActiveSection,
    openInvoiceDetail,
    openCustomerProfile,
    openWarrantyClaim,
    formatInvoiceNo,
    authUser,
    serviceCharges,
  } = useApp();
  const closedThrough = useClosedThrough();

  const [analyticsRange, setAnalyticsRange] = useState<AnalyticsRange>('daily');
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);
  const [selectedShowroomFilter, setSelectedShowroomFilter] = useState<string>('ALL');
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);
  const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);
  const [quickSearchQuery, setQuickSearchQuery] = useState('');
  const quickSearchPanelRef = useRef<HTMLDivElement>(null);

  const serviceRevenue = useMemo(
    () => aggregateServiceCharges(serviceCharges, selectedShowroomFilter),
    [serviceCharges, selectedShowroomFilter]
  );

  const closeQuickSearch = useCallback(() => {
    setIsQuickSearchOpen(false);
    setQuickSearchQuery('');
  }, []);

  useOutsideClick(quickSearchPanelRef, isQuickSearchOpen, closeQuickSearch);

  const activeShowrooms = showrooms.filter((s) => s.status === 'Active');

  const todayIso = useMemo(() => getLocalTodayIso(), []);

  const kpis = useMemo(() => {
    let totalSales = 0;
    let todaySales = 0;
    let todayCount = 0;
    let collected = 0;
    let due = 0;
    let openBalances = 0;
    let finalizedCount = 0;
    let draftCount = 0;
    let pendingDeliveries = 0;
    let overdueDeliveries = 0;

    invoices.forEach((inv) => {
      if (!isSale(inv)) {
        if (inv.status === 'Draft') draftCount += 1; // drafts and voided never count as sales
        return;
      }
      const c = computeInvoiceTotals(inv);
      due += c.dueAmount; // unpaid dues carry over into the new year
      if (c.dueAmount > 0) openBalances += 1;
      if (inv.deliveryStatus !== 'Delivered') {
        pendingDeliveries += 1;
        if (inv.deliveryStatus === 'Overdue') overdueDeliveries += 1;
      }
      if (inv.invoiceDate <= closedThrough) return; // closed year
      totalSales += c.grandTotal;
      collected += c.paidAmount;
      finalizedCount += 1;

      if (inv.invoiceDate === todayIso) {
        todaySales += c.grandTotal;
        todayCount += 1;
      }
    });

    const activeWarrantyClaims = warranties.filter(
      (w) =>
        w.hasComplaint &&
        (w.status === 'New Complaint' || w.status === 'Accepted / In Progress')
    ).length;
    const pendingWarrantyActivation = warranties.filter((w) => !w.deliveryDate).length;

    const collectionRate = totalSales > 0 ? ((collected / totalSales) * 100).toFixed(1) : '0.0';

    return {
      totalSales,
      todaySales,
      todayCount,
      collected,
      due,
      openBalances,
      finalizedCount,
      draftCount,
      pendingDeliveries,
      overdueDeliveries,
      activeWarrantyClaims,
      pendingWarrantyActivation,
      collectionRate,
    };
  }, [invoices, warranties, todayIso, closedThrough]);

  const analyticsSeries = useMemo(() => {
    const filtered =
      selectedShowroomFilter === 'ALL'
        ? invoices
        : invoices.filter((inv) => inv.showroomCode === selectedShowroomFilter);

    const bucketMap = new Map<
      string,
      { key: string; label: string; sales: number; collected: number; count: number }
    >();

    filtered.filter(isSale).forEach((inv) => {
      const c = computeInvoiceTotals(inv);
      let key = inv.invoiceDate;
      let label = formatShortDate(inv.invoiceDate);

      if (analyticsRange === 'weekly') {
        const d = new Date(inv.invoiceDate + 'T00:00:00');
        const dayOfMonth = Number.isNaN(d.getTime()) ? 1 : d.getDate();
        const weekNum = Math.ceil(dayOfMonth / 7);
        const monthLabel = Number.isNaN(d.getTime())
          ? ''
          : d.toLocaleDateString('en-GB', { month: 'short' });
        key = `${inv.invoiceDate.slice(0, 7)}-W${weekNum}`;
        label = `${monthLabel} W${weekNum}`;
      } else if (analyticsRange === 'monthly') {
        key = inv.invoiceDate.slice(0, 7);
        const d = new Date(key + '-01T00:00:00');
        label = Number.isNaN(d.getTime())
          ? key
          : d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
      }

      const existing = bucketMap.get(key) || {
        key,
        label,
        sales: 0,
        collected: 0,
        count: 0,
      };
      existing.sales += c.grandTotal;
      existing.collected += c.paidAmount;
      existing.count += 1;
      bucketMap.set(key, existing);
    });

    const sorted = Array.from(bucketMap.values()).sort((a, b) => a.key.localeCompare(b.key));
    const maxSales = sorted.reduce((m, s) => Math.max(m, s.sales), 0) || 1;
    return { items: sorted, maxSales };
  }, [invoices, analyticsRange, selectedShowroomFilter]);

  const showroomBreakdown = useMemo(() => {
    return activeShowrooms.map((sr) => {
      const srInvoices = invoices.filter((i) => i.showroomCode === sr.code && i.status !== 'Draft');
      const totals = srInvoices.reduce(
        (acc, inv) => {
          const c = computeInvoiceTotals(inv);
          acc.sales += c.grandTotal;
          acc.collected += c.paidAmount;
          acc.due += c.dueAmount;
          return acc;
        },
        { sales: 0, collected: 0, due: 0 }
      );
      const sharePct =
        kpis.totalSales > 0 ? Math.round((totals.sales / kpis.totalSales) * 100) : 0;
      return {
        showroom: sr,
        count: srInvoices.length,
        ...totals,
        sharePct,
      };
    });
  }, [activeShowrooms, invoices, kpis.totalSales]);

  const quickSearchResults = useMemo(() => {
    if (!quickSearchQuery.trim()) return customers.slice(0, 6);
    return customers.filter((c) =>
      matchesCustomerSearch(quickSearchQuery, {
        name: c.name,
        phone: c.phone,
        extra: c.address,
      })
    );
  }, [customers, quickSearchQuery]);

  const pendingDeliveriesList = useMemo(
    () =>
      invoices
        .filter((i) => isSale(i) && i.deliveryStatus !== 'Delivered')
        .sort((a, b) => (a.deliveryStatus === 'Overdue' ? -1 : 1) - (b.deliveryStatus === 'Overdue' ? -1 : 1))
        .slice(0, 4),
    [invoices]
  );

  const outstandingBalancesList = useMemo(
    () =>
      invoices
        .filter((inv) => inv.status !== 'Draft')
        .map((inv) => ({ inv, calc: computeInvoiceTotals(inv) }))
        .filter((x) => x.calc.dueAmount > 0)
        .sort((a, b) => b.calc.dueAmount - a.calc.dueAmount)
        .slice(0, 4),
    [invoices]
  );

  const warrantyAttentionList = useMemo(
    () =>
      warranties
        .filter(
          (w) =>
            w.hasComplaint &&
            (w.status === 'New Complaint' || w.status === 'Accepted / In Progress')
        )
        .slice(0, 4),
    [warranties]
  );

  const getFormsSummary = (inv: (typeof invoices)[number]) => formatInvoiceItemsSummary(inv);

  return (
    <AppShell
      headerContent={
        <div className="flex flex-wrap items-center justify-between gap-3 w-full">
          <div>
            <h1 className="font-display text-[19px] font-semibold text-on-surface">
              Executive Overview
            </h1>
            <p className="text-[12.5px] text-on-surface-variant">
              COMFORT FURNITURE SOLUTION · All {activeShowrooms.length} Active Showrooms
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsQuickSearchOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-outline-variant bg-surface-container-low hover:bg-surface-container text-[12.5px] font-medium text-tertiary transition-colors"
            >
              <Search className="w-3.5 h-3.5 text-on-surface-variant" />
              Search Customer / Phone
            </button>
            <button
              type="button"
              onClick={() => startNewInvoice()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl saas-gradient-accent text-on-solid text-[13px] font-semibold shadow-[var(--shadow-sm)] hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4" />
              Create New Invoice
            </button>
          </div>
        </div>
      }
    >
      <div className="px-4 py-6 lg:px-8 lg:py-8 max-w-[1440px] mx-auto space-y-6">
        {/* Welcome Header & Quick Actions */}
        <section className="saas-card cf-hero p-5 lg:p-7 flex flex-col gap-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container text-[11.5px] font-medium">
                  <Store className="w-3.5 h-3.5" />
                  Central Admin · All Showrooms
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-container text-tertiary text-[11.5px] font-medium">
                  <Calendar className="w-3.5 h-3.5" />
                  {formatShortDate(todayIso)}
                </span>
              </div>
              <h2 className="text-[24px] lg:text-[26px] leading-tight font-semibold tracking-[-0.025em] text-on-surface">
                Welcome back{authUser?.name ? `, ${authUser.name}` : ''}
              </h2>
              <p className="text-[13px] text-on-surface-variant max-w-2xl">
                Real-time rollup of showroom invoices, BDT collections, production status, and
                internal warranty operations.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => startNewInvoice()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-on-solid text-[12.5px] font-semibold whitespace-nowrap transition-colors shadow-[var(--shadow-sm)]"
              >
                <FilePlus2 className="w-4 h-4" />
                New Invoice
              </button>
              <button
                type="button"
                onClick={() => setIsQuickSearchOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-on-surface text-[12.5px] font-semibold whitespace-nowrap transition-colors"
              >
                <Search className="w-3.5 h-3.5 text-primary" />
                Search Customer
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-outline-variant/60 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => setIsAddCustomerOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-on-surface text-[12.5px] font-semibold whitespace-nowrap transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5 text-success-strong" />
              Add Customer
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('production-overview')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-on-surface text-[12.5px] font-semibold whitespace-nowrap transition-colors"
            >
              <Factory className="w-3.5 h-3.5 text-primary" />
              Production
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('deliveries')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-on-surface text-[12.5px] font-semibold whitespace-nowrap transition-colors"
            >
              <Truck className="w-3.5 h-3.5 text-success" />
              Deliveries
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('warranty-dashboard')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-on-surface text-[12.5px] font-semibold whitespace-nowrap transition-colors"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-warning" />
              Warranty
            </button>
          </div>
        </section>

        {/* Daily Notices / Branch Operations */}
        <DailyNoticesPanel />

        {/* 6 KPI Cards */}
        <section
          aria-label="Key Performance Metrics"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-4"
        >
          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">Total Sales</span>
              <span className="w-8 h-8 rounded-lg bg-primary-container text-primary flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p
                title={formatBDT(kpis.totalSales, 0)}
                className="text-[clamp(1rem,1.25vw,1.1875rem)] leading-snug font-semibold tracking-[-0.02em] text-on-surface tabular-nums break-words"
              >
                {formatBDT(kpis.totalSales, 0)}
              </p>
              <p className="text-[11.5px] text-success font-medium mt-1">
                {kpis.collectionRate}% collected
              </p>
            </div>
          </article>

          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">Today&apos;s Sales</span>
              <span className="w-8 h-8 rounded-lg bg-success-container text-success-strong flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p
                title={formatBDT(kpis.todaySales, 0)}
                className="text-[clamp(1rem,1.25vw,1.1875rem)] leading-snug font-semibold tracking-[-0.02em] text-on-surface tabular-nums break-words"
              >
                {formatBDT(kpis.todaySales, 0)}
              </p>
              <p className="text-[11.5px] text-on-surface-variant mt-1">
                {kpis.todayCount} orders · {formatShortDate(todayIso)}
              </p>
            </div>
          </article>

          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">Total Invoices</span>
              <span className="w-8 h-8 rounded-lg bg-primary-container text-primary flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-[clamp(1rem,1.25vw,1.1875rem)] leading-snug font-semibold tracking-[-0.02em] text-on-surface tabular-nums break-words">
                {invoices.length}
              </p>
              <p className="text-[11.5px] text-on-surface-variant mt-1">
                {kpis.finalizedCount} finalized · {kpis.draftCount} drafts
              </p>
            </div>
          </article>

          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">Outstanding Payments</span>
              <span className="w-8 h-8 rounded-lg bg-warning-container text-warning flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p
                title={formatBDT(kpis.due, 0)}
                className="text-[clamp(1rem,1.25vw,1.1875rem)] leading-snug font-semibold tracking-[-0.02em] text-on-surface tabular-nums break-words"
              >
                {formatBDT(kpis.due, 0)}
              </p>
              <p className="text-[11.5px] text-warning font-medium mt-1">
                {kpis.openBalances} open balances
              </p>
            </div>
          </article>

          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">Pending Deliveries</span>
              <span
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  kpis.overdueDeliveries > 0
                    ? 'bg-error-container text-error'
                    : 'bg-primary-container text-primary'
                }`}
              >
                <Truck className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-[clamp(1rem,1.25vw,1.1875rem)] leading-snug font-semibold tracking-[-0.02em] text-on-surface tabular-nums break-words">
                {kpis.pendingDeliveries}
              </p>
              <p
                className={`text-[11.5px] font-medium mt-1 ${
                  kpis.overdueDeliveries > 0 ? 'text-error' : 'text-on-surface-variant'
                }`}
              >
                {kpis.overdueDeliveries > 0
                  ? `${kpis.overdueDeliveries} overdue handoff`
                  : 'On schedule'}
              </p>
            </div>
          </article>

          <article className="saas-card saas-card-float p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface-variant truncate">Active Warranty Claims</span>
              <span className="w-8 h-8 rounded-lg bg-success-container text-success-strong flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-[clamp(1rem,1.25vw,1.1875rem)] leading-snug font-semibold tracking-[-0.02em] text-on-surface tabular-nums break-words">
                {kpis.activeWarrantyClaims}
              </p>
              <p className="text-[11.5px] text-on-surface-variant mt-1">
                {kpis.pendingWarrantyActivation} awaiting delivery
              </p>
            </div>
          </article>
        </section>

        {/* Service charge revenue — kept separate from invoice sales */}
        <section aria-label="Service charge revenue" className="saas-card p-4 flex flex-wrap items-center gap-x-8 gap-y-3">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-lg bg-primary-container text-primary flex items-center justify-center">
              <Wallet className="w-4.5 h-4.5" />
            </span>
            <div>
              <p className="text-[12px] font-semibold text-on-surface-variant">Service charge revenue</p>
              <p className="text-[19px] leading-7 font-semibold tracking-[-0.02em] text-on-surface tabular-nums">
                {formatBDT(serviceRevenue.totalCollected, 0)}
              </p>
            </div>
          </div>
          <div className="text-[12.5px] text-on-surface-variant">
            Billed <strong className="text-on-surface tabular-nums">{formatBDT(serviceRevenue.totalBilled, 0)}</strong>
          </div>
          <div className="text-[12.5px] text-on-surface-variant">
            Outstanding <strong className="text-warning tabular-nums">{formatBDT(serviceRevenue.totalOutstanding, 0)}</strong>
          </div>
          <p className="text-[12px] text-on-surface-variant">Not included in Total Sales above.</p>
          <button type="button" onClick={() => setActiveSection('service-charges')} className="ml-auto inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:underline">
            Service charges <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </section>

        {/* Sales Analytics Chart + Showroom Comparison */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Interactive Sales Analytics */}
          <section className="xl:col-span-7 saas-card p-5 flex flex-col justify-between gap-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-primary" />
                  <h2 className="font-display text-[15.5px] font-semibold text-on-surface">
                    Sales &amp; Collection Analytics
                  </h2>
                </div>
                <p className="text-[12px] text-on-surface-variant mt-0.5">
                  Computed directly from recorded showroom invoices &amp; payments
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <SelectField
                  aria-label="Filter analytics by showroom"
                  value={selectedShowroomFilter}
                  onChange={(e) => setSelectedShowroomFilter(e.target.value)}
                >
                  <option value="ALL">All Showrooms</option>
                  {activeShowrooms.map((sr) => (
                    <option key={sr.id} value={sr.code}>
                      {sr.code} · {sr.name.split(' ')[0]}
                    </option>
                  ))}
                </SelectField>

                <div className="inline-flex rounded-lg bg-surface-container p-0.5 border border-outline-variant">
                  {(['daily', 'weekly', 'monthly'] as const).map((range) => (
                    <button
                      key={range}
                      type="button"
                      onClick={() => setAnalyticsRange(range)}
                      className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold capitalize transition-colors ${
                        analyticsRange === range
                          ? 'bg-surface text-primary shadow-[var(--shadow-sm)]'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {range}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Interactive Bar Chart */}
            <div className="pt-2">
              {analyticsSeries.items.length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-[13px] text-on-surface-variant border border-dashed border-outline-variant rounded-xl">
                  No invoice records match this showroom filter.
                </div>
              ) : (
                <div className="space-y-3">
                  {(() => {
                    const activeBucket =
                      analyticsSeries.items.find((b) => b.key === selectedBucketKey) ||
                      analyticsSeries.items[analyticsSeries.items.length - 1];
                    return (
                      activeBucket && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-[12px]">
                          <span className="font-semibold text-on-surface">{activeBucket.label}</span>
                          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                            <span className="text-on-surface-variant">
                              Invoiced: <strong className="text-on-surface">{formatBDT(activeBucket.sales, 0)}</strong>
                            </span>
                            <span className="text-on-surface-variant">
                              Collected: <strong className="text-success">{formatBDT(activeBucket.collected, 0)}</strong>
                            </span>
                            <span className="text-primary font-semibold">{activeBucket.count} inv</span>
                          </div>
                        </div>
                      )
                    );
                  })()}
                  <div className="overflow-x-auto pb-1">
                    <div className="min-w-[420px] space-y-4">
                      <div className="h-[210px] flex items-end gap-3 sm:gap-5 px-2 pt-4 pb-2 border-b border-outline-variant">
                        {analyticsSeries.items.map((bucket) => {
                          const salesPct = Math.max(
                            8,
                            Math.round((bucket.sales / analyticsSeries.maxSales) * 100)
                          );
                          const collectedPct =
                            bucket.sales > 0
                              ? Math.round((bucket.collected / bucket.sales) * 100)
                              : 0;
                          const isSelected = selectedBucketKey === bucket.key;
                          return (
                            <button
                              key={bucket.key}
                              type="button"
                              onClick={() => setSelectedBucketKey(bucket.key)}
                              aria-label={`${bucket.label}: Sales ${formatBDT(bucket.sales, 0)}, Collected ${formatBDT(bucket.collected, 0)}`}
                              className="flex-1 min-w-[44px] h-full flex flex-col justify-end items-center group cursor-pointer focus:outline-none"
                            >
                              <div
                                className={`transition-opacity mb-1.5 px-2 py-1 rounded bg-inverse-surface text-on-solid text-[10.5px] font-mono whitespace-nowrap shadow-[var(--shadow-md)] ${
                                  isSelected
                                    ? 'opacity-100'
                                    : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                                }`}
                              >
                                {formatBDT(bucket.sales, 0)} ({bucket.count})
                              </div>
                              <div className="cf-bar w-full max-w-[46px] h-[160px] flex items-end justify-center">
                                <div
                                  className={`w-full rounded-t-md bg-primary-border relative overflow-hidden transition-all duration-300 ${
                                    isSelected ? 'ring-2 ring-primary ring-offset-2 ring-offset-surface' : ''
                                  }`}
                                  style={{ height: `${salesPct}%` }}
                                >
                                  <div
                                    className="absolute bottom-0 left-0 right-0 saas-gradient-accent transition-all duration-300"
                                    style={{ height: `${collectedPct}%` }}
                                  />
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-3 sm:gap-5 px-2">
                        {analyticsSeries.items.map((bucket) => (
                          <div key={bucket.key} className="flex-1 min-w-[44px] text-center">
                            <p className="text-[11px] font-semibold text-on-surface truncate">
                              {bucket.label}
                            </p>
                            <p className="font-mono text-[10.5px] text-on-surface-variant tabular-nums">
                              {bucket.count} inv
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-surface-container text-[12px]">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5 text-tertiary">
                  <span className="w-2.5 h-2.5 rounded-sm bg-primary-border" />
                  Invoiced Value
                </span>
                <span className="inline-flex items-center gap-1.5 text-tertiary">
                  <span className="w-2.5 h-2.5 rounded-sm saas-gradient-accent" />
                  Collected Amount
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('reports')}
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
              >
                Full Showroom Reports
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>

          {/* Showroom-wise Comparison */}
          <section className="xl:col-span-5 saas-card overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
              <div>
                <h2 className="font-display text-[15.5px] font-semibold text-on-surface">
                  Showroom Performance
                </h2>
                <p className="text-[12px] text-on-surface-variant">
                  Branch sales share, next invoice sequence &amp; due balances
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('showrooms')}
                className="text-[12px] font-semibold text-primary hover:underline"
              >
                Manage
              </button>
            </div>

            <div className="p-5 space-y-4 flex-1">
              {showroomBreakdown.map(({ showroom, count, sales, collected, due, sharePct }) => (
                <div
                  key={showroom.id}
                  className="rounded-xl border border-outline-variant bg-surface-container-low p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded bg-primary-container text-primary font-mono text-[11px] font-semibold">
                        {showroom.code}
                      </span>
                      <p className="text-[13.5px] font-semibold text-on-surface truncate">
                        {showroom.name}
                      </p>
                    </div>
                    <span className="font-mono text-[11.5px] font-semibold text-tertiary tabular-nums shrink-0">
                      {count} invoices
                    </span>
                  </div>

                  <div className="h-2 rounded-full bg-outline-variant overflow-hidden">
                    <div
                      className="h-full rounded-full saas-gradient-accent"
                      style={{ width: `${Math.max(4, sharePct)}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11.5px] pt-0.5">
                    <div>
                      <p className="text-on-surface-variant">Total Sales</p>
                      <p className="font-mono font-semibold text-on-surface tabular-nums">
                        {formatBDT(sales, 0)}
                      </p>
                    </div>
                    <div>
                      <p className="text-on-surface-variant">Collected</p>
                      <p className="font-mono font-semibold text-success tabular-nums">
                        {formatBDT(collected, 0)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-on-surface-variant">Due</p>
                      <p className="font-mono font-semibold text-warning tabular-nums">
                        {formatBDT(due, 0)}
                      </p>
                    </div>
                  </div>

                  <p className="text-[11px] text-on-surface-variant font-mono">
                    Next Sequence: {formatInvoiceNo(showroom.code, showroom.nextSequence)}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Recent Invoices Data Table */}
        <section className="saas-card overflow-hidden">
          <div className="px-5 py-4 border-b border-outline-variant flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-[15.5px] font-semibold text-on-surface">
                Recent Invoices
              </h2>
              <p className="text-[12px] text-on-surface-variant">
                Multi-showroom bed &amp; sofa combined orders with live BDT balances
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('invoices')}
              className="text-[12.5px] font-semibold text-primary hover:underline"
            >
              View All Invoices
            </button>
          </div>

          <div className="md:hidden divide-y divide-outline-variant">
            {invoices.slice(0, 8).map((inv) => {
              const calc = computeInvoiceTotals(inv);
              return (
                <div key={inv.id} className="p-4 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[13px] font-semibold text-primary">
                          {inv.invoiceNo}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-surface-container text-on-surface font-mono text-[11px] font-semibold">
                          {inv.showroomCode}
                        </span>
                      </div>
                      <p className="font-semibold text-[13.5px] text-on-surface mt-1 truncate">
                        {inv.customerName}
                      </p>
                      <p className="text-[11.5px] text-on-surface-variant">
                        {formatShortDate(inv.invoiceDate)} · {inv.staffName}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                        inv.status === 'Draft'
                          ? 'bg-surface-container text-tertiary'
                          : calc.paymentStatus === 'Paid'
                          ? 'bg-success-container text-on-success-container'
                          : calc.paymentStatus === 'Partially Paid'
                          ? 'bg-warning-container text-on-warning-container'
                          : 'bg-error-container text-on-error-container'
                      }`}
                    >
                      {inv.status === 'Draft' ? 'Draft' : calc.paymentStatus}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-surface-container-low border border-outline-variant px-3 py-2 text-[12px] tabular-nums">
                    <div>
                      <p className="text-[10.5px] text-on-surface-variant">Total</p>
                      <p className="font-mono font-semibold text-on-surface">{formatBDT(calc.grandTotal, 0)}</p>
                    </div>
                    <div>
                      <p className="text-[10.5px] text-on-surface-variant">Paid</p>
                      <p className="font-mono font-semibold text-success">{formatBDT(calc.paidAmount, 0)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10.5px] text-on-surface-variant">Due</p>
                      <p className="font-mono font-semibold text-warning">{formatBDT(calc.dueAmount, 0)}</p>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => openInvoiceDetail(inv.id)}
                      className="w-full py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-[12.5px] font-semibold text-on-surface transition-colors"
                    >
                      View Details
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[960px] text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low border-b border-outline-variant text-[11px] font-semibold text-on-surface-variant">
                  <th className="py-3 px-4">Invoice No</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Showroom</th>
                  <th className="py-3 px-4">Salesperson</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Paid</th>
                  <th className="py-3 px-4 text-right">Due</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container text-[13px]">
                {invoices.slice(0, 8).map((inv) => {
                  const calc = computeInvoiceTotals(inv);
                  return (
                    <tr key={inv.id} className="hover:bg-surface-container-low transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-mono text-[12.5px] font-semibold text-primary">
                          {inv.invoiceNo}
                        </p>
                        <p className="text-[11px] text-on-surface-variant">{getFormsSummary(inv)}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-on-surface">{inv.customerName}</p>
                        <p className="font-mono text-[11.5px] text-on-surface-variant">
                          {inv.customerPhone}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded bg-surface-container text-on-surface font-mono text-[11.5px] font-semibold">
                          {inv.showroomCode}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-tertiary">{inv.staffName}</td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-on-surface tabular-nums">
                        {formatBDT(calc.grandTotal, 0)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-success tabular-nums">
                        {formatBDT(calc.paidAmount, 0)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-warning tabular-nums">
                        {formatBDT(calc.dueAmount, 0)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1 items-start">
                          <span
                            className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              inv.status === 'Draft'
                                ? 'bg-surface-container text-tertiary'
                                : calc.paymentStatus === 'Paid'
                                ? 'bg-success-container text-on-success-container'
                                : calc.paymentStatus === 'Partially Paid'
                                ? 'bg-warning-container text-on-warning-container'
                                : 'bg-error-container text-on-error-container'
                            }`}
                          >
                            {inv.status === 'Draft' ? 'Draft' : calc.paymentStatus}
                          </span>
                          {inv.status === 'Finalized' && !inv.voided && (
                            <div className="flex items-center gap-1 flex-wrap">
                              <ProductionStatusPill status={inv.productionStatus} />
                              <DeliveryStatusPill status={inv.deliveryStatus} />
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[12px] text-on-surface-variant whitespace-nowrap">
                        {formatShortDate(inv.invoiceDate)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openInvoiceDetail(inv.id)}
                          className="px-3 py-1.5 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-[12px] font-semibold text-on-surface whitespace-nowrap transition-colors"
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Operational Overview Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-5">
          {/* Pending Deliveries */}
          <div className="saas-card saas-card-float overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 border-b border-outline-variant flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-primary" />
                <h3 className="font-display text-[14px] font-semibold text-on-surface">
                  Pending Deliveries
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('deliveries')}
                className="text-[11.5px] font-semibold text-primary hover:underline"
              >
                All
              </button>
            </div>
            <div className="divide-y divide-surface-container flex-1">
              {pendingDeliveriesList.map((inv) => (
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
                    <span
                      className={`px-2 py-0.5 rounded text-[10.5px] font-semibold ${
                        inv.deliveryStatus === 'Overdue'
                          ? 'bg-error-container text-on-error-container'
                          : 'bg-primary-container text-on-primary-container'
                      }`}
                    >
                      {inv.deliveryStatus}
                    </span>
                  </div>
                  <p className="text-[12.5px] font-semibold text-on-surface truncate mt-1">
                    {inv.customerName}
                  </p>
                  <p className="text-[11.5px] text-on-surface-variant">
                    Expected: {formatShortDate(inv.expectedDeliveryDate)}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Outstanding Payments */}
          <div className="saas-card saas-card-float overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 border-b border-outline-variant flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-warning" />
                <h3 className="font-display text-[14px] font-semibold text-on-surface">
                  Outstanding Payments
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('payments')}
                className="text-[11.5px] font-semibold text-primary hover:underline"
              >
                Collect
              </button>
            </div>
            <div className="divide-y divide-surface-container flex-1">
              {outstandingBalancesList.map(({ inv, calc }) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => openInvoiceDetail(inv.id)}
                  className="w-full px-4 py-3 text-left hover:bg-surface-container-low transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-semibold text-on-surface">
                      {inv.invoiceNo}
                    </span>
                    <span className="font-mono text-[12px] font-semibold text-warning tabular-nums">
                      {formatBDT(calc.dueAmount, 0)}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-tertiary truncate mt-1">
                    {inv.customerName} · {inv.showroomCode}
                  </p>
                  <p className="text-[11px] text-on-surface-variant">
                    Paid {formatBDT(calc.paidAmount, 0)} of {formatBDT(calc.grandTotal, 0)}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Warranty Claims Attention */}
          <div className="saas-card saas-card-float overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 border-b border-outline-variant flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-success-strong" />
                <h3 className="font-display text-[14px] font-semibold text-on-surface">
                  Warranty Attention
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('warranty')}
                className="text-[11.5px] font-semibold text-primary hover:underline"
              >
                Claims
              </button>
            </div>
            <div className="divide-y divide-surface-container flex-1">
              {warrantyAttentionList.length === 0 ? (
                <div className="p-6 text-center text-[12.5px] text-on-surface-variant">
                  No open warranty complaints requiring action.
                </div>
              ) : (
                warrantyAttentionList.map((w) => (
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
                      {w.customerName} · {w.showroom}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Recent Business Activity */}
          <div className="saas-card saas-card-float overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 border-b border-outline-variant flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-success" />
                <h3 className="font-display text-[14px] font-semibold text-on-surface">
                  Recent Activity
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('activity')}
                className="text-[11.5px] font-semibold text-primary hover:underline"
              >
                History
              </button>
            </div>
            <div className="divide-y divide-surface-container flex-1">
              {activities.slice(0, 4).map((act) => (
                <div key={act.id} className="px-4 py-3">
                  <p className="text-[12.5px] text-on-surface leading-snug">
                    <span className="font-semibold">{act.actor}</span> {act.message}
                  </p>
                  <p className="text-[11px] text-on-surface-variant mt-1">{act.timestamp}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Quick Customer Search Modal */}
      {isQuickSearchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick Customer Search"
          className="fixed inset-0 z-50 bg-scrim/45 backdrop-blur-[2px] flex items-start justify-center p-4 pt-14"
        >
          <div
            ref={quickSearchPanelRef}
            className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-2xl cf-pop bg-surface border border-outline-variant shadow-[var(--shadow-lg)] overflow-hidden"
          >
            <div className="p-4 border-b border-outline-variant flex items-center gap-3">
              <Search className="w-4 h-4 text-primary shrink-0" />
              <input
                type="text"
                autoFocus
                placeholder="Search customer by name or BD mobile (e.g. 01711..., +88017..., 1711...)..."
                value={quickSearchQuery}
                onChange={(e) => setQuickSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    closeQuickSearch();
                  }
                }}
                className="flex-1 text-[14px] text-on-surface focus:outline-none"
              />
              <button
                type="button"
                onClick={closeQuickSearch}
                className="px-2.5 py-1 rounded-md border border-outline-variant text-[12px] font-semibold text-on-surface-variant hover:text-on-surface"
              >
                Close
              </button>
            </div>
            <div className="max-h-[340px] overflow-y-auto divide-y divide-surface-container">
              {quickSearchResults.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-[13px] text-on-surface-variant">No customers found</p>
                  <button
                    type="button"
                    onClick={() => {
                      closeQuickSearch();
                      setIsAddCustomerOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-solid text-[12px] font-semibold"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Register New Customer
                  </button>
                </div>
              ) : (
                quickSearchResults.map((c) => (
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
                          setIsQuickSearchOpen(false);
                          openCustomerProfile(c.id);
                        }}
                        className="px-2.5 py-1.5 rounded-xl border border-outline text-[12px] font-semibold text-on-surface hover:bg-surface"
                      >
                        History
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsQuickSearchOpen(false);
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
