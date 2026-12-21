import React, { useMemo, useState } from 'react';
import {
  Ban,
  BarChart3,
  Boxes,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Minus,
  Package,
  Percent,
  ReceiptText,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  CircleDollarSign,
  ArrowUpRight,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { BarList, StatusBar, TrendChart } from '../components/analytics/Charts';
import {
  Button,
  Card,
  CardHeader,
  CodeChip,
  EmptyState,
  HeaderBar,
  Notice,
  PageContainer,
  SegmentedTabs,
  SelectField,
  StatCard,
  StatGrid,
  Table,
  TableCard,
  TBody,
  Td,
  THead,
  Th,
  inputCls,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatBDT, formatNumber } from '../data/seedData';
import {
  Delta,
  Granularity,
  RangePreset,
  computeAnalytics,
  defaultGranularity,
  resolveRange,
  todayIso,
} from '../utils/analytics/engine';
import { ReportMeta, buildCsv, buildExcel, buildPdf, buildReportTables } from '../utils/analytics/exporters';
import { downloadBlob } from '../utils/documents/share';

const PRESETS: Array<{ value: RangePreset; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'last7', label: 'Last 7 days' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'thisYear', label: 'This year' },
  { value: 'custom', label: 'Custom' },
];

/** Change vs the previous equivalent period, with an arrow and tone (never colour alone). */
const DeltaLine: React.FC<{ delta: Delta; previous: string }> = ({ delta, previous }) => {
  const base = 'inline-flex items-center gap-1 font-semibold';
  let chip: React.ReactNode;
  if (delta.direction === 'new') {
    chip = (
      <span className={`${base} text-success`}>
        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        New
      </span>
    );
  } else if (delta.direction === 'flat') {
    chip = (
      <span className={`${base} text-on-surface-variant`}>
        <Minus className="w-3.5 h-3.5" aria-hidden="true" />
        0.0%
      </span>
    );
  } else {
    const up = delta.direction === 'up';
    const Icon = up ? TrendingUp : TrendingDown;
    chip = (
      <span className={`${base} ${up ? 'text-success' : 'text-error'}`}>
        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
        {up ? '+' : '−'}
        {Math.abs(delta.pct ?? 0).toFixed(1)}%
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      {chip}
      <span className="text-on-surface-variant font-normal">vs {previous}</span>
    </span>
  );
};

const Change: React.FC<{ current: number; previous: number }> = ({ current, previous }) => {
  if (previous === 0) return <span className={current > 0 ? 'text-success font-semibold' : 'text-on-surface-variant'}>{current > 0 ? 'New' : '—'}</span>;
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(pct) < 0.05) return <span className="text-on-surface-variant">0.0%</span>;
  return (
    <span className={`font-semibold ${pct > 0 ? 'text-success' : 'text-error'}`}>
      {pct > 0 ? '▲ +' : '▼ −'}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
};

export const AnalyticsView: React.FC = () => {
  const { role, invoices, serviceCharges, showrooms, settings, authUser, activeStaff, showToast, openCustomerProfile } = useApp();

  const [preset, setPreset] = useState<RangePreset>('thisMonth');
  const today = useMemo(() => todayIso(), []);
  const [customStart, setCustomStart] = useState(today);
  const [customEnd, setCustomEnd] = useState(today);
  const [showroomCode, setShowroomCode] = useState('ALL');
  const [granularity, setGranularity] = useState<'auto' | Granularity>('auto');
  const [busy, setBusy] = useState<'pdf' | 'xlsx' | 'csv' | null>(null);

  const resolved = useMemo(() => resolveRange(preset, today, { start: customStart, end: customEnd }), [preset, today, customStart, customEnd]);
  const result = useMemo(
    () =>
      computeAnalytics(
        { invoices, serviceCharges, showrooms },
        resolved,
        { showroomCode, granularity: granularity === 'auto' ? defaultGranularity(resolved.range) : granularity }
      ),
    [invoices, serviceCharges, showrooms, resolved, showroomCode, granularity]
  );

  // Financial analytics are restricted to central admins (the route is also admin-only).
  if (role !== 'admin') {
    return (
      <AppShell headerContent={<HeaderBar title="Analytics" subtitle="Restricted" />}>
        <PageContainer>
          <EmptyState icon={Lock} title="Analytics are restricted" description="Financial analytics are available to Central Admin accounts only." />
        </PageContainer>
      </AppShell>
    );
  }

  const showroomLabel = showroomCode === 'ALL' ? 'All showrooms' : showrooms.find((s) => s.code === showroomCode)?.name || showroomCode;
  const c = result.current;
  const hasActivity = c.invoiceCount > 0 || c.collected > 0;

  const doExport = async (kind: 'pdf' | 'xlsx' | 'csv') => {
    setBusy(kind);
    try {
      const meta: ReportMeta = {
        companyName: settings.companyName,
        tagline: settings.tagline || undefined,
        rangeLabel: resolved.label,
        previousLabel: resolved.previousLabel,
        showroomLabel,
        generatedBy: authUser?.name || activeStaff.name,
        today: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      };
      const tables = buildReportTables(result);
      const stem = `analytics-${result.range.start}_to_${result.range.end}`;
      if (kind === 'pdf') downloadBlob(await buildPdf(tables, meta, result), `${stem}.pdf`);
      else if (kind === 'xlsx') downloadBlob(buildExcel(tables, meta), `${stem}.xlsx`);
      else downloadBlob(buildCsv(tables, meta), `${stem}.csv`);
      showToast(`Report exported as ${kind.toUpperCase()}.`);
    } catch {
      showToast('The report could not be exported. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const rangeInvalid = preset === 'custom' && (!customStart || !customEnd);

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Analytics"
          subtitle="Revenue, collections and performance from your invoices and payments"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button icon={FileText} size="sm" disabled={busy !== null} onClick={() => doExport('pdf')}>
                PDF
              </Button>
              <Button icon={FileSpreadsheet} size="sm" disabled={busy !== null} onClick={() => doExport('xlsx')}>
                Excel
              </Button>
              <Button icon={Download} size="sm" disabled={busy !== null} onClick={() => doExport('csv')}>
                CSV
              </Button>
            </div>
          }
        />
      }
    >
      <PageContainer>
        {/* Filters */}
        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedTabs size="sm" value={preset} onChange={setPreset} options={PRESETS} />
            {preset === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-[12.5px] text-on-surface-variant">
                  From
                  <input type="date" aria-label="Custom start date" value={customStart} max={customEnd || undefined} onChange={(e) => setCustomStart(e.target.value)} className={`${inputCls} w-[10.5rem]`} />
                </label>
                <label className="flex items-center gap-2 text-[12.5px] text-on-surface-variant">
                  To
                  <input type="date" aria-label="Custom end date" value={customEnd} min={customStart || undefined} onChange={(e) => setCustomEnd(e.target.value)} className={`${inputCls} w-[10.5rem]`} />
                </label>
              </div>
            )}
            <SelectField wrapperClassName="w-full sm:w-52 sm:ml-auto" aria-label="Showroom" value={showroomCode} onChange={(e) => setShowroomCode(e.target.value)}>
              <option value="ALL">All showrooms</option>
              {showrooms.map((s) => (
                <option key={s.id} value={s.code}>
                  {s.name} ({s.code})
                </option>
              ))}
            </SelectField>
          </div>
          <p className="text-[12.5px] text-on-surface-variant">
            Showing <span className="font-semibold text-on-surface">{resolved.label}</span> · compared with{' '}
            <span className="font-semibold text-on-surface">{resolved.previousLabel}</span> · {showroomLabel}
          </p>
          {rangeInvalid && <Notice tone="warning">Choose both a start and an end date for the custom range.</Notice>}
        </Card>

        {result.warnings.map((w) => (
          <Notice key={w} tone="warning">
            {w}
          </Notice>
        ))}

        {/* KPIs */}
        <StatGrid cols={4}>
          <StatCard
            label="Total revenue (billed)"
            value={formatBDT(c.revenue, 0)}
            icon={CircleDollarSign}
            tone="gold"
            hint={<DeltaLine delta={result.deltas.revenue} previous={formatNumber(result.prior.revenue, 0)} />}
          />
          <StatCard
            label="Collected payments"
            value={formatBDT(c.collected, 0)}
            icon={CheckCircle2}
            tone="success"
            hint={<DeltaLine delta={result.deltas.collected} previous={formatNumber(result.prior.collected, 0)} />}
          />
          <StatCard
            label="Outstanding customer payments"
            value={formatBDT(result.outstanding.total, 0)}
            icon={Wallet}
            tone="warning"
            hint={`As of today · ${result.outstanding.unpaidInvoices} unpaid, ${result.outstanding.partialInvoices} partly paid`}
          />
          <StatCard
            label="Average order value"
            value={formatBDT(c.avgOrderValue, 0)}
            icon={Percent}
            tone="info"
            hint={<DeltaLine delta={result.deltas.avgOrderValue} previous={formatNumber(result.prior.avgOrderValue, 0)} />}
          />
        </StatGrid>
        <StatGrid cols={5}>
          <StatCard
            label="Total sales"
            value={c.invoiceCount}
            icon={ReceiptText}
            tone="info"
            hint={<DeltaLine delta={result.deltas.invoices} previous={String(result.prior.invoiceCount)} />}
          />
          <StatCard
            label="Total orders"
            value={c.orderCount}
            icon={ShoppingBag}
            tone="info"
            hint={<DeltaLine delta={result.deltas.orders} previous={String(result.prior.orderCount)} />}
          />
          <StatCard label="Total expenses" value="Unavailable" icon={Ban} tone="neutral" hint="No expense records exist" />
          <StatCard label="Net profit" value="Unavailable" icon={Ban} tone="neutral" hint="Needs expense & cost data" />
          <StatCard label="Inventory value" value="Unavailable" icon={Boxes} tone="neutral" hint="Stock is not tracked" />
        </StatGrid>
        <Notice tone="info" title="How these figures are calculated">
          <span>
            <strong>Revenue</strong> is the billed value of finalized, non-voided invoices by invoice date (drafts and voided invoices are never counted).{' '}
            <strong>Collected</strong> is cash actually received by payment date. <strong>Outstanding</strong> is what customers still owe today. Expenses, profit and inventory are
            unavailable because the app stores no expense, cost or stock records, so nothing is estimated.
            {result.serviceChargesCollected > 0 && <> Service charges collected in this period ({formatBDT(result.serviceChargesCollected, 0)}) are separate income and not in revenue.</>}
          </span>
        </Notice>

        {/* Trend */}
        <Card padded={false}>
          <CardHeader
            title="Revenue and collections"
            hint={result.granularityAdjusted ? 'Shown weekly because daily bars would be unreadable for this range' : 'Billed on invoices vs payments received'}
            icon={BarChart3}
            actions={
              <div className="flex flex-wrap items-center gap-3">
                <div className="hidden sm:flex items-center gap-4 text-[12px] text-on-surface-variant">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-primary" />
                    Billed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-success" />
                    Collected
                  </span>
                </div>
                <SegmentedTabs
                  size="sm"
                  value={granularity === 'auto' ? result.granularity : granularity}
                  onChange={(v) => setGranularity(v)}
                  options={[
                    { value: 'daily', label: 'Daily' },
                    { value: 'weekly', label: 'Weekly' },
                    { value: 'monthly', label: 'Monthly' },
                  ]}
                />
              </div>
            }
          />
          <div className="p-5">
            {hasActivity ? <TrendChart points={result.trend} /> : <EmptyState icon={BarChart3} title="No sales or collections in this period" description="Pick a different period or showroom." />}
          </div>
        </Card>

        {/* Products + categories */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card padded={false} className="lg:col-span-2">
            <CardHeader title="Best-selling products" hint="By billed line value (before VAT, delivery and discount)" icon={Package} />
            <div className="p-5">
              <BarList
                emptyText="No product sales in this period."
                items={result.products.slice(0, 8).map((p) => ({
                  key: p.name,
                  label: p.name,
                  value: p.revenue,
                  valueLabel: formatBDT(p.revenue, 0),
                  sub: `${p.qty} unit${p.qty === 1 ? '' : 's'} · ${p.invoices} invoice${p.invoices === 1 ? '' : 's'}`,
                }))}
              />
            </div>
          </Card>
          <Card padded={false}>
            <CardHeader title="Sales by category" hint="Billed line value" icon={Boxes} />
            <div className="p-5">
              <BarList
                emptyText="No category sales in this period."
                items={result.categories.map((p) => ({
                  key: p.name,
                  label: p.name,
                  value: p.revenue,
                  valueLabel: formatBDT(p.revenue, 0),
                  sub: `${p.qty} unit${p.qty === 1 ? '' : 's'}`,
                }))}
              />
            </div>
          </Card>
        </div>

        {/* Showrooms */}
        <TableCard>
          <div className="px-5 py-4 border-b border-outline-variant">
            <h2 className="font-display text-[15px] font-semibold text-on-surface">Showroom performance</h2>
            <p className="text-[12.5px] text-on-surface-variant mt-0.5">
              Revenue and collections for the selected period. Outstanding is each showroom&apos;s balance today. Expenses and profit are unavailable (no expense records).
            </p>
          </div>
          <Table>
            <THead>
              <Th>Showroom</Th>
              <Th align="right">Revenue</Th>
              <Th align="right">vs previous</Th>
              <Th align="right">Invoices</Th>
              <Th align="right">Collected</Th>
              <Th align="right">Outstanding today</Th>
              <Th align="right">Expenses / profit</Th>
            </THead>
            <TBody>
              {result.showrooms.length === 0 && (
                <tr>
                  <Td colSpan={7} className="text-center text-on-surface-variant py-8">
                    No showrooms match this filter.
                  </Td>
                </tr>
              )}
              {result.showrooms.map((s) => (
                <tr key={s.code}>
                  <Td nowrap>
                    <div className="flex items-center gap-2">
                      <CodeChip>{s.code}</CodeChip>
                      <span className="font-medium text-on-surface">{s.name}</span>
                    </div>
                  </Td>
                  <Td align="right" nowrap className="font-mono font-semibold tabular-nums">
                    {formatBDT(s.revenue, 0)}
                  </Td>
                  <Td align="right" nowrap>
                    <Change current={s.revenue} previous={s.previousRevenue} />
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {s.invoices}
                  </Td>
                  <Td align="right" nowrap className="font-mono tabular-nums text-success">
                    {formatBDT(s.collected, 0)}
                  </Td>
                  <Td align="right" nowrap className="font-mono tabular-nums text-warning">
                    {formatBDT(s.outstandingNow, 0)}
                  </Td>
                  <Td align="right" className="text-on-surface-variant">
                    Unavailable
                  </Td>
                </tr>
              ))}
            </TBody>
          </Table>
        </TableCard>

        {/* Staff */}
        <TableCard>
          <div className="px-5 py-4 border-b border-outline-variant flex items-center gap-2">
            <Users className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
            <div>
              <h2 className="font-display text-[15px] font-semibold text-on-surface">Sales by salesperson</h2>
              <p className="text-[12.5px] text-on-surface-variant mt-0.5">Attributed to the salesperson on each invoice, not necessarily the person who created it.</p>
            </div>
          </div>
          <Table>
            <THead>
              <Th>Salesperson</Th>
              <Th align="right">Invoices</Th>
              <Th align="right">Product orders</Th>
              <Th align="right">Revenue</Th>
              <Th align="right">Share</Th>
              <Th align="right">Avg order value</Th>
              <Th align="right">vs previous</Th>
            </THead>
            <TBody>
              {result.staff.length === 0 && (
                <tr>
                  <Td colSpan={7} className="text-center text-on-surface-variant py-8">
                    No sales in this period.
                  </Td>
                </tr>
              )}
              {result.staff.map((s) => (
                <tr key={s.name}>
                  <Td nowrap className="font-medium text-on-surface">
                    {s.name}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {s.invoices}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {s.orders}
                  </Td>
                  <Td align="right" nowrap className="font-mono font-semibold tabular-nums">
                    {formatBDT(s.revenue, 0)}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {s.share.toFixed(1)}%
                  </Td>
                  <Td align="right" nowrap className="font-mono tabular-nums">
                    {formatBDT(s.avgOrderValue, 0)}
                  </Td>
                  <Td align="right" nowrap>
                    <Change current={s.revenue} previous={s.previousRevenue} />
                  </Td>
                </tr>
              ))}
            </TBody>
          </Table>
        </TableCard>

        {/* Status distribution */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card padded={false}>
            <CardHeader title="Delivery status" hint="Invoices dated in the period" />
            <div className="p-5">
              <StatusBar items={result.deliveryStatus} />
            </div>
          </Card>
          <Card padded={false}>
            <CardHeader title="Payment status" hint="Invoices dated in the period" />
            <div className="p-5">
              <StatusBar items={result.paymentStatus} />
            </div>
          </Card>
          <Card padded={false}>
            <CardHeader title="Invoice status" hint="Only finalized sales count as revenue" />
            <div className="p-5">
              <StatusBar items={result.documentStatus} emptyText="No invoices dated in this period." />
            </div>
          </Card>
        </div>

        {/* Receivables */}
        <TableCard>
          <div className="px-5 py-4 border-b border-outline-variant">
            <h2 className="font-display text-[15px] font-semibold text-on-surface">Largest outstanding customer balances</h2>
            <p className="text-[12.5px] text-on-surface-variant mt-0.5">Balances today across all finalized, non-voided invoices (not limited to the selected period).</p>
          </div>
          <Table>
            <THead>
              <Th>Customer</Th>
              <Th>Phone</Th>
              <Th align="right">Open invoices</Th>
              <Th align="right">Outstanding</Th>
            </THead>
            <TBody>
              {result.topOutstanding.length === 0 && (
                <tr>
                  <Td colSpan={4} className="text-center text-on-surface-variant py-8">
                    No outstanding balances.
                  </Td>
                </tr>
              )}
              {result.topOutstanding.map((d) => (
                <tr key={d.customerId || d.phone || d.name}>
                  <Td className="font-medium text-on-surface">
                    {d.customerId ? (
                      <button type="button" onClick={() => openCustomerProfile(d.customerId)} className="hover:text-primary hover:underline text-left">
                        {d.name}
                      </button>
                    ) : (
                      d.name
                    )}
                  </Td>
                  <Td nowrap className="tabular-nums">
                    {d.phone}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {d.invoices}
                  </Td>
                  <Td align="right" nowrap className="font-mono font-semibold tabular-nums text-warning">
                    {formatBDT(d.due, 0)}
                  </Td>
                </tr>
              ))}
            </TBody>
          </Table>
        </TableCard>
      </PageContainer>
    </AppShell>
  );
};
