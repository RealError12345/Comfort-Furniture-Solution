import { computeInvoiceTotals } from '../../data/seedData';
import { Invoice, ServiceChargeRecord, Showroom } from '../../types';

/* ==========================================================================
   Business analytics — pure functions over the app's own business records.

   Definitions (kept deliberately separate so they are never conflated):
   - Revenue (billed)   : grand total of FINALIZED, NON-VOIDED invoices dated in the period
                          (accrual basis, by invoice date). Drafts and voided invoices are excluded.
   - Collected payments : money actually received, i.e. payment records dated in the period
                          (cash basis, by payment date) on non-voided finalized invoices.
   - Outstanding        : balance still owed on non-voided finalized invoices as of today
                          (a snapshot, not tied to the selected period).
   Expenses, profit and inventory value are NOT computed: the application stores no expense,
   cost or stock records, so they are reported as unavailable rather than estimated.
   ========================================================================== */

export type RangePreset = 'today' | 'last7' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'custom';
export type Granularity = 'daily' | 'weekly' | 'monthly';

export interface DateRange {
  /** Inclusive ISO day, YYYY-MM-DD. */
  start: string;
  end: string;
}

export interface ResolvedRange {
  range: DateRange;
  previous: DateRange;
  label: string;
  previousLabel: string;
}

/* ---------- Date helpers (UTC arithmetic on ISO days; no timezone drift) ---------- */

const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const fromIso = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
export const addDays = (iso: string, n: number) => {
  const d = fromIso(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
};
const daysInMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
export const diffDays = (a: string, b: string) => Math.round((fromIso(b).getTime() - fromIso(a).getTime()) / 86_400_000);

export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Normalises the date formats found in business records to YYYY-MM-DD ('' when unreadable). */
export function toIsoDay(value: string | undefined | null): string {
  const v = (value || '').trim();
  if (!v) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(v);
  if (dmy) {
    const m = MONTHS.findIndex((x) => x.toLowerCase() === dmy[2].toLowerCase());
    if (m >= 0) return `${dmy[3]}-${pad(m + 1)}-${pad(Number(dmy[1]))}`;
  }
  return '';
}

export const inRange = (iso: string, r: DateRange) => !!iso && iso >= r.start && iso <= r.end;

function fmtDay(iso: string) {
  const d = fromIso(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
const fmtSpan = (r: DateRange) => (r.start === r.end ? fmtDay(r.start) : `${fmtDay(r.start)} – ${fmtDay(r.end)}`);

/** Resolves a preset to its range and the previous equivalent range used for comparison. */
export function resolveRange(preset: RangePreset, today: string, custom?: Partial<DateRange>): ResolvedRange {
  const [y, m0, dd] = [fromIso(today).getUTCFullYear(), fromIso(today).getUTCMonth(), fromIso(today).getUTCDate()];
  let range: DateRange;
  let previous: DateRange;
  switch (preset) {
    case 'today':
      range = { start: today, end: today };
      previous = { start: addDays(today, -1), end: addDays(today, -1) };
      break;
    case 'last7':
      range = { start: addDays(today, -6), end: today };
      previous = { start: addDays(today, -13), end: addDays(today, -7) };
      break;
    case 'thisMonth': {
      range = { start: `${y}-${pad(m0 + 1)}-01`, end: today };
      const py = m0 === 0 ? y - 1 : y;
      const pm = m0 === 0 ? 11 : m0 - 1;
      previous = {
        start: `${py}-${pad(pm + 1)}-01`,
        end: `${py}-${pad(pm + 1)}-${pad(Math.min(dd, daysInMonth(py, pm)))}`,
      };
      break;
    }
    case 'lastMonth': {
      const ly = m0 === 0 ? y - 1 : y;
      const lm = m0 === 0 ? 11 : m0 - 1;
      range = { start: `${ly}-${pad(lm + 1)}-01`, end: `${ly}-${pad(lm + 1)}-${pad(daysInMonth(ly, lm))}` };
      const py = lm === 0 ? ly - 1 : ly;
      const pm = lm === 0 ? 11 : lm - 1;
      previous = { start: `${py}-${pad(pm + 1)}-01`, end: `${py}-${pad(pm + 1)}-${pad(daysInMonth(py, pm))}` };
      break;
    }
    case 'thisYear':
      range = { start: `${y}-01-01`, end: today };
      previous = {
        start: `${y - 1}-01-01`,
        end: `${y - 1}-${pad(m0 + 1)}-${pad(Math.min(dd, daysInMonth(y - 1, m0)))}`,
      };
      break;
    default: {
      let s = toIsoDay(custom?.start) || today;
      let e = toIsoDay(custom?.end) || today;
      if (s > e) [s, e] = [e, s];
      range = { start: s, end: e };
      const len = diffDays(s, e) + 1;
      previous = { start: addDays(s, -len), end: addDays(s, -1) };
    }
  }
  return { range, previous, label: fmtSpan(range), previousLabel: fmtSpan(previous) };
}

export function formatDelta(current: number, previous: number): { pct: number | null; direction: 'up' | 'down' | 'flat' | 'new' } {
  if (previous === 0) return current === 0 ? { pct: 0, direction: 'flat' } : { pct: null, direction: 'new' };
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  return { pct, direction: Math.abs(pct) < 0.05 ? 'flat' : pct > 0 ? 'up' : 'down' };
}
export type Delta = ReturnType<typeof formatDelta>;

/* ---------- Domain helpers ---------- */

/** Finalized and not voided: the only invoices that count as sales. */
export const isSale = (i: Invoice) => i.status === 'Finalized' && !i.voided;

interface SaleLine {
  title: string;
  category: string;
  qty: number;
  value: number;
}

function saleLines(inv: Invoice): SaleLine[] {
  const lines: SaleLine[] = [];
  for (const f of inv.forms || []) {
    const qty = Math.max(1, Number(f.quantity) || 1);
    lines.push({
      title: (f.productTitle?.trim() || f.productName || 'Unnamed product').trim(),
      category: f.formType === 'bed' ? 'Bed' : 'Sofa',
      qty,
      value: (Number(f.unitPrice) || 0) * qty,
    });
  }
  for (const o of inv.otherItems || []) {
    const qty = Math.max(1, Number(o.quantity) || 1);
    lines.push({
      title: (o.productName || 'Unnamed product').trim(),
      category: o.category || 'Other',
      qty,
      value: (Number(o.unitPrice) || 0) * qty,
    });
  }
  return lines;
}

/* ---------- Result types ---------- */

export interface PeriodMetrics {
  revenue: number;
  invoiceCount: number;
  orderCount: number;
  unitCount: number;
  avgOrderValue: number;
  collected: number;
}

export interface TrendPoint {
  key: string;
  label: string;
  start: string;
  end: string;
  revenue: number;
  collected: number;
  invoices: number;
}

export interface NamedAmount {
  name: string;
  revenue: number;
  qty: number;
  invoices: number;
}

export interface ShowroomRow {
  code: string;
  name: string;
  revenue: number;
  previousRevenue: number;
  invoices: number;
  collected: number;
  outstandingNow: number;
}

export interface StaffRow {
  name: string;
  revenue: number;
  previousRevenue: number;
  invoices: number;
  orders: number;
  avgOrderValue: number;
  share: number;
}

export interface StatusCount {
  label: string;
  count: number;
  tone: 'success' | 'warning' | 'error' | 'info' | 'neutral';
}

export interface OutstandingCustomer {
  customerId: string;
  name: string;
  phone: string;
  invoices: number;
  due: number;
}

export interface Unavailable {
  available: false;
  reason: string;
}

export interface AnalyticsInput {
  invoices: Invoice[];
  serviceCharges: ServiceChargeRecord[];
  showrooms: Showroom[];
}

export interface AnalyticsResult {
  range: DateRange;
  previous: DateRange;
  current: PeriodMetrics;
  prior: PeriodMetrics;
  deltas: { revenue: Delta; invoices: Delta; orders: Delta; avgOrderValue: Delta; collected: Delta };
  outstanding: { total: number; unpaidInvoices: number; partialInvoices: number };
  billedInPeriodStillDue: number;
  serviceChargesCollected: number;
  trend: TrendPoint[];
  granularity: Granularity;
  granularityAdjusted: boolean;
  products: NamedAmount[];
  categories: NamedAmount[];
  showrooms: ShowroomRow[];
  staff: StaffRow[];
  deliveryStatus: StatusCount[];
  paymentStatus: StatusCount[];
  documentStatus: StatusCount[];
  topOutstanding: OutstandingCustomer[];
  expenses: Unavailable;
  netProfit: Unavailable;
  inventoryValue: Unavailable;
  warnings: string[];
}

const EXPENSE_REASON =
  'No expense or cost records exist in the application, so expenses and profit cannot be calculated. Nothing is estimated.';
const INVENTORY_REASON = 'The application does not track stock quantities or purchase costs, so inventory value cannot be calculated.';

function periodMetrics(invoices: Invoice[], range: DateRange): PeriodMetrics {
  let revenue = 0;
  let invoiceCount = 0;
  let orderCount = 0;
  let unitCount = 0;
  let collected = 0;
  for (const inv of invoices) {
    if (!isSale(inv)) continue;
    if (inRange(toIsoDay(inv.invoiceDate), range)) {
      revenue += computeInvoiceTotals(inv).grandTotal;
      invoiceCount += 1;
      const lines = saleLines(inv);
      orderCount += lines.length;
      unitCount += lines.reduce((s, l) => s + l.qty, 0);
    }
    for (const p of inv.payments) {
      if (inRange(toIsoDay(p.date), range)) collected += Number(p.amount) || 0;
    }
  }
  return {
    revenue,
    invoiceCount,
    orderCount,
    unitCount,
    avgOrderValue: invoiceCount ? revenue / invoiceCount : 0,
    collected,
  };
}

function buildBuckets(range: DateRange, g: Granularity): Array<{ key: string; label: string; start: string; end: string }> {
  const out: Array<{ key: string; label: string; start: string; end: string }> = [];
  if (g === 'daily') {
    for (let d = range.start; d <= range.end; d = addDays(d, 1)) {
      const dt = fromIso(d);
      out.push({ key: d, label: `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`, start: d, end: d });
    }
  } else if (g === 'weekly') {
    const startDt = fromIso(range.start);
    const dow = (startDt.getUTCDay() + 6) % 7; // Monday = 0
    for (let ws = addDays(range.start, -dow); ws <= range.end; ws = addDays(ws, 7)) {
      const dt = fromIso(ws);
      out.push({ key: ws, label: `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`, start: ws, end: addDays(ws, 6) });
    }
  } else {
    let y = fromIso(range.start).getUTCFullYear();
    let m = fromIso(range.start).getUTCMonth();
    const ey = fromIso(range.end).getUTCFullYear();
    const em = fromIso(range.end).getUTCMonth();
    while (y < ey || (y === ey && m <= em)) {
      const s = `${y}-${pad(m + 1)}-01`;
      out.push({ key: s.slice(0, 7), label: `${MONTHS[m]} ’${String(y).slice(2)}`, start: s, end: `${y}-${pad(m + 1)}-${pad(daysInMonth(y, m))}` });
      m += 1;
      if (m > 11) {
        m = 0;
        y += 1;
      }
    }
  }
  return out;
}

export function defaultGranularity(range: DateRange): Granularity {
  const days = diffDays(range.start, range.end) + 1;
  return days <= 31 ? 'daily' : days <= 140 ? 'weekly' : 'monthly';
}

export function computeAnalytics(
  input: AnalyticsInput,
  resolved: { range: DateRange; previous: DateRange },
  options: { showroomCode?: string; granularity?: Granularity } = {}
): AnalyticsResult {
  const { range, previous } = resolved;
  const invoices = input.invoices.filter((i) => !options.showroomCode || options.showroomCode === 'ALL' || i.showroomCode === options.showroomCode);
  const serviceCharges = input.serviceCharges.filter(
    (s) => !options.showroomCode || options.showroomCode === 'ALL' || s.showroomCode === options.showroomCode
  );
  const warnings: string[] = [];

  const sales = invoices.filter(isSale);
  const current = periodMetrics(invoices, range);
  const prior = periodMetrics(invoices, previous);

  /* Receivables snapshot */
  let outstandingTotal = 0;
  let unpaidInvoices = 0;
  let partialInvoices = 0;
  let billedInPeriodStillDue = 0;
  const debtors = new Map<string, OutstandingCustomer>();
  const dueByShowroom = new Map<string, number>();
  for (const inv of sales) {
    const t = computeInvoiceTotals(inv);
    if (t.dueAmount > 0) {
      outstandingTotal += t.dueAmount;
      if (t.paidAmount > 0) partialInvoices += 1;
      else unpaidInvoices += 1;
      dueByShowroom.set(inv.showroomCode, (dueByShowroom.get(inv.showroomCode) || 0) + t.dueAmount);
      if (inRange(toIsoDay(inv.invoiceDate), range)) billedInPeriodStillDue += t.dueAmount;
      const key = inv.customerId || inv.customerPhone || inv.customerName;
      const row = debtors.get(key) || { customerId: inv.customerId, name: inv.customerName, phone: inv.customerPhone, invoices: 0, due: 0 };
      row.invoices += 1;
      row.due += t.dueAmount;
      debtors.set(key, row);
    }
  }

  /* Trend */
  let granularity = options.granularity ?? defaultGranularity(range);
  let granularityAdjusted = false;
  const days = diffDays(range.start, range.end) + 1;
  if (granularity === 'daily' && days > 92) {
    granularity = 'weekly';
    granularityAdjusted = true;
  }
  const buckets = buildBuckets(range, granularity).map((b) => ({ ...b, revenue: 0, collected: 0, invoices: 0 }));
  const bucketFor = (iso: string) => buckets.find((b) => iso >= b.start && iso <= b.end);
  for (const inv of sales) {
    const day = toIsoDay(inv.invoiceDate);
    if (inRange(day, range)) {
      const b = bucketFor(day);
      if (b) {
        b.revenue += computeInvoiceTotals(inv).grandTotal;
        b.invoices += 1;
      }
    }
    for (const p of inv.payments) {
      const pd = toIsoDay(p.date);
      if (inRange(pd, range)) {
        const b = bucketFor(pd);
        if (b) b.collected += Number(p.amount) || 0;
      }
    }
  }

  /* Product / category breakdown (period, billed lines) */
  const products = new Map<string, NamedAmount>();
  const categories = new Map<string, NamedAmount>();
  const addTo = (map: Map<string, NamedAmount>, name: string, line: SaleLine, seen: Set<string>) => {
    const row = map.get(name) || { name, revenue: 0, qty: 0, invoices: 0 };
    row.revenue += line.value;
    row.qty += line.qty;
    if (!seen.has(name)) {
      row.invoices += 1;
      seen.add(name);
    }
    map.set(name, row);
  };

  /* Showroom + staff (current vs previous period) */
  const showroomRows = new Map<string, ShowroomRow>();
  for (const sr of input.showrooms) {
    if (options.showroomCode && options.showroomCode !== 'ALL' && sr.code !== options.showroomCode) continue;
    showroomRows.set(sr.code, {
      code: sr.code,
      name: sr.name,
      revenue: 0,
      previousRevenue: 0,
      invoices: 0,
      collected: 0,
      outstandingNow: dueByShowroom.get(sr.code) || 0,
    });
  }
  const staffRows = new Map<string, StaffRow>();
  const staffRow = (name: string) => {
    const key = (name || 'Unassigned').trim() || 'Unassigned';
    const row = staffRows.get(key) || { name: key, revenue: 0, previousRevenue: 0, invoices: 0, orders: 0, avgOrderValue: 0, share: 0 };
    staffRows.set(key, row);
    return row;
  };

  const deliveryCounts = new Map<string, number>();
  const paymentCounts = new Map<string, number>();

  for (const inv of sales) {
    const day = toIsoDay(inv.invoiceDate);
    const total = computeInvoiceTotals(inv);
    const sr = showroomRows.get(inv.showroomCode);
    if (inRange(day, range)) {
      const seenP = new Set<string>();
      const seenC = new Set<string>();
      for (const line of saleLines(inv)) {
        addTo(products, line.title, line, seenP);
        addTo(categories, line.category, line, seenC);
      }
      if (sr) {
        sr.revenue += total.grandTotal;
        sr.invoices += 1;
      }
      const st = staffRow(inv.staffName);
      st.revenue += total.grandTotal;
      st.invoices += 1;
      st.orders += saleLines(inv).length;
      deliveryCounts.set(inv.deliveryStatus, (deliveryCounts.get(inv.deliveryStatus) || 0) + 1);
      paymentCounts.set(total.paymentStatus, (paymentCounts.get(total.paymentStatus) || 0) + 1);
    } else if (inRange(day, previous)) {
      if (sr) sr.previousRevenue += total.grandTotal;
      staffRow(inv.staffName).previousRevenue += total.grandTotal;
    }
    if (sr) {
      for (const p of inv.payments) if (inRange(toIsoDay(p.date), range)) sr.collected += Number(p.amount) || 0;
    }
  }
  const staffTotal = [...staffRows.values()].reduce((s, r) => s + r.revenue, 0);
  staffRows.forEach((r) => {
    r.avgOrderValue = r.invoices ? r.revenue / r.invoices : 0;
    r.share = staffTotal ? (r.revenue / staffTotal) * 100 : 0;
  });

  /* Drafts / voids dated in the period (never counted as revenue) */
  let drafts = 0;
  let voided = 0;
  for (const inv of invoices) {
    if (!inRange(toIsoDay(inv.invoiceDate), range)) continue;
    if (inv.status === 'Draft') drafts += 1;
    else if (inv.voided) voided += 1;
  }

  /* Service charges are separate income, never mixed into invoice revenue */
  let serviceChargesCollected = 0;
  for (const sc of serviceCharges) {
    for (const p of sc.payments || []) if (inRange(toIsoDay(p.date), range)) serviceChargesCollected += Number(p.amount) || 0;
  }

  /* Data-quality warnings (shown to the user, never silently hidden) */
  const badInvoiceDates = invoices.filter((i) => !toIsoDay(i.invoiceDate)).length;
  const badPaymentDates = invoices.reduce((n, i) => n + i.payments.filter((p) => !toIsoDay(p.date)).length, 0);
  if (badInvoiceDates) warnings.push(`${badInvoiceDates} invoice(s) have an unreadable date and are not included in any period.`);
  if (badPaymentDates) warnings.push(`${badPaymentDates} payment(s) have an unreadable date and are not included in collections.`);

  const toStatus = (map: Map<string, number>, tones: Record<string, StatusCount['tone']>): StatusCount[] =>
    [...map.entries()].map(([label, count]) => ({ label, count, tone: tones[label] || 'neutral' })).sort((a, b) => b.count - a.count);

  const byRevenue = (a: NamedAmount, b: NamedAmount) => b.revenue - a.revenue;

  return {
    range,
    previous,
    current,
    prior,
    deltas: {
      revenue: formatDelta(current.revenue, prior.revenue),
      invoices: formatDelta(current.invoiceCount, prior.invoiceCount),
      orders: formatDelta(current.orderCount, prior.orderCount),
      avgOrderValue: formatDelta(current.avgOrderValue, prior.avgOrderValue),
      collected: formatDelta(current.collected, prior.collected),
    },
    outstanding: { total: outstandingTotal, unpaidInvoices, partialInvoices },
    billedInPeriodStillDue,
    serviceChargesCollected,
    trend: buckets.map(({ key, label, start, end, revenue, collected, invoices: n }) => ({ key, label, start, end, revenue, collected, invoices: n })),
    granularity,
    granularityAdjusted,
    products: [...products.values()].sort(byRevenue),
    categories: [...categories.values()].sort(byRevenue),
    showrooms: [...showroomRows.values()].sort((a, b) => b.revenue - a.revenue),
    staff: [...staffRows.values()].filter((r) => r.invoices > 0 || r.previousRevenue > 0).sort((a, b) => b.revenue - a.revenue),
    deliveryStatus: toStatus(deliveryCounts, { Delivered: 'success', Scheduled: 'info', Pending: 'warning', Overdue: 'error' }),
    paymentStatus: toStatus(paymentCounts, { Paid: 'success', 'Partially Paid': 'warning', Due: 'error' }),
    documentStatus: [
      { label: 'Finalized sales', count: current.invoiceCount, tone: 'success' as const },
      { label: 'Drafts (not counted)', count: drafts, tone: 'neutral' as const },
      { label: 'Voided (not counted)', count: voided, tone: 'error' as const },
    ],
    topOutstanding: [...debtors.values()].sort((a, b) => b.due - a.due).slice(0, 8),
    expenses: { available: false, reason: EXPENSE_REASON },
    netProfit: { available: false, reason: EXPENSE_REASON },
    inventoryValue: { available: false, reason: INVENTORY_REASON },
    warnings,
  };
}
