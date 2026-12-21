import { formatNumber } from '../../data/seedData';
import { DocSection, PaperDocument } from '../documents/model';
import { renderDocumentPdf } from '../documents/renderPdf';
import { AnalyticsResult, formatDelta } from './engine';
import { XlsxSheet, buildXlsx } from './xlsx';

export interface ReportMeta {
  companyName: string;
  tagline?: string;
  rangeLabel: string;
  previousLabel: string;
  showroomLabel: string;
  generatedBy: string;
  today: string;
}

type Fmt = 'text' | 'money' | 'int' | 'pct';
type Cell = string | number | null;
const COUNT_ROW = /\(invoices\)|order lines\)/;
export interface ReportTable {
  rowFormats?: Fmt[][];
  name: string;
  title: string;
  columns: Array<{ header: string; fmt: Fmt }>;
  rows: Cell[][];
}

const UNAVAILABLE = 'Unavailable';
/** Percent change, or "New" when there was nothing in the previous period to compare against. */
const pctOrNull = (cur: number, prev: number): number | string => {
  const d = formatDelta(cur, prev);
  return d.pct === null ? 'New' : Math.round(d.pct * 10) / 10;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The single source for every export: the same tables feed PDF, Excel and CSV. */
export function buildReportTables(r: AnalyticsResult): ReportTable[] {
  const c = r.current;
  const p = r.prior;
  const summary: ReportTable = {
    name: 'Summary',
    title: 'Key metrics',
    columns: [
      { header: 'Metric', fmt: 'text' },
      { header: 'Selected period', fmt: 'money' },
      { header: 'Previous period', fmt: 'money' },
      { header: 'Change %', fmt: 'pct' },
      { header: 'Basis', fmt: 'text' },
    ],
    rows: [
      ['Total revenue (billed, BDT)', round2(c.revenue), round2(p.revenue), pctOrNull(c.revenue, p.revenue), 'Finalized, non-voided invoices by invoice date; includes VAT and delivery, net of discount'],
      ['Total sales (invoices)', c.invoiceCount, p.invoiceCount, pctOrNull(c.invoiceCount, p.invoiceCount), 'Finalized, non-voided invoices'],
      ['Total orders (product order lines)', c.orderCount, p.orderCount, pctOrNull(c.orderCount, p.orderCount), 'Bed/sofa order forms and direct items on those invoices'],
      ['Average order value (BDT per invoice)', round2(c.avgOrderValue), round2(p.avgOrderValue), pctOrNull(c.avgOrderValue, p.avgOrderValue), 'Revenue / number of invoices'],
      ['Collected payments (cash received, BDT)', round2(c.collected), round2(p.collected), pctOrNull(c.collected, p.collected), 'Payment records dated in the period'],
      ['Outstanding customer payments (BDT, as of today)', round2(r.outstanding.total), null, null, 'Balance owed on all finalized, non-voided invoices today (snapshot)'],
      ['Billed in period and still unpaid (BDT)', round2(r.billedInPeriodStillDue), null, null, 'Outstanding balance on invoices dated in the period'],
      ['Service charges collected (BDT, separate income)', round2(r.serviceChargesCollected), null, null, 'Warranty service fees; not included in invoice revenue'],
      ['Total expenses', UNAVAILABLE, null, null, r.expenses.reason],
      ['Net profit', UNAVAILABLE, null, null, r.netProfit.reason],
      ['Inventory value', UNAVAILABLE, null, null, r.inventoryValue.reason],
    ],
  };
  summary.rowFormats = summary.rows.map((row) => {
    const f: Fmt = COUNT_ROW.test(String(row[0])) ? 'int' : 'money';
    return ['text', f, f, 'pct', 'text'];
  });
  return [
    summary,
    {
      name: 'Trend',
      title: `Revenue and collections (${r.granularity})`,
      columns: [
        { header: 'Period', fmt: 'text' },
        { header: 'From', fmt: 'text' },
        { header: 'To', fmt: 'text' },
        { header: 'Revenue billed (BDT)', fmt: 'money' },
        { header: 'Collected (BDT)', fmt: 'money' },
        { header: 'Invoices', fmt: 'int' },
      ],
      rows: r.trend.map((t) => [t.label, t.start, t.end, round2(t.revenue), round2(t.collected), t.invoices]),
    },
    {
      name: 'Showrooms',
      title: 'Showroom performance',
      columns: [
        { header: 'Showroom', fmt: 'text' },
        { header: 'Revenue (BDT)', fmt: 'money' },
        { header: 'Previous revenue (BDT)', fmt: 'money' },
        { header: 'Change %', fmt: 'pct' },
        { header: 'Invoices', fmt: 'int' },
        { header: 'Collected (BDT)', fmt: 'money' },
        { header: 'Outstanding today (BDT)', fmt: 'money' },
        { header: 'Expenses / profit', fmt: 'text' },
      ],
      rows: r.showrooms.map((s) => [`${s.name} (${s.code})`, round2(s.revenue), round2(s.previousRevenue), pctOrNull(s.revenue, s.previousRevenue), s.invoices, round2(s.collected), round2(s.outstandingNow), UNAVAILABLE]),
    },
    {
      name: 'Staff',
      title: 'Sales by salesperson',
      columns: [
        { header: 'Salesperson', fmt: 'text' },
        { header: 'Invoices', fmt: 'int' },
        { header: 'Product orders', fmt: 'int' },
        { header: 'Revenue (BDT)', fmt: 'money' },
        { header: 'Share %', fmt: 'pct' },
        { header: 'Avg order value (BDT)', fmt: 'money' },
        { header: 'Previous revenue (BDT)', fmt: 'money' },
        { header: 'Change %', fmt: 'pct' },
      ],
      rows: r.staff.map((s) => [s.name, s.invoices, s.orders, round2(s.revenue), Math.round(s.share * 10) / 10, round2(s.avgOrderValue), round2(s.previousRevenue), pctOrNull(s.revenue, s.previousRevenue)]),
    },
    {
      name: 'Products',
      title: 'Best-selling products (by revenue)',
      columns: [
        { header: 'Product', fmt: 'text' },
        { header: 'Units', fmt: 'int' },
        { header: 'Revenue (BDT)', fmt: 'money' },
        { header: 'Invoices', fmt: 'int' },
      ],
      rows: r.products.map((x) => [x.name, x.qty, round2(x.revenue), x.invoices]),
    },
    {
      name: 'Categories',
      title: 'Sales by product category',
      columns: [
        { header: 'Category', fmt: 'text' },
        { header: 'Units', fmt: 'int' },
        { header: 'Revenue (BDT)', fmt: 'money' },
        { header: 'Invoices', fmt: 'int' },
      ],
      rows: r.categories.map((x) => [x.name, x.qty, round2(x.revenue), x.invoices]),
    },
    {
      name: 'Order status',
      title: 'Order status distribution',
      columns: [
        { header: 'Group', fmt: 'text' },
        { header: 'Status', fmt: 'text' },
        { header: 'Count', fmt: 'int' },
      ],
      rows: [
        ...r.deliveryStatus.map((s): Cell[] => ['Delivery', s.label, s.count]),
        ...r.paymentStatus.map((s): Cell[] => ['Payment', s.label, s.count]),
        ...r.documentStatus.map((s): Cell[] => ['Invoices', s.label, s.count]),
      ],
    },
    {
      name: 'Outstanding',
      title: 'Customers with the largest outstanding balances (today)',
      columns: [
        { header: 'Customer', fmt: 'text' },
        { header: 'Phone', fmt: 'text' },
        { header: 'Open invoices', fmt: 'int' },
        { header: 'Outstanding (BDT)', fmt: 'money' },
      ],
      rows: r.topOutstanding.map((d) => [d.name, d.phone, d.invoices, round2(d.due)]),
    },
  ];
}

/* ---------- CSV ---------- */
const csvCell = (v: Cell): string => {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Neutralise spreadsheet formula injection from user-entered text (names, products).
  if (typeof v === 'string' && /^[=+@\t\r]/.test(s)) s = `'${s}`;
  if (typeof v === 'string' && /^-/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function buildCsv(tables: ReportTable[], meta: ReportMeta): Blob {
  const lines: string[] = [
    csvCell(`${meta.companyName} - Business Analytics Report`),
    csvCell(`Period: ${meta.rangeLabel}`),
    csvCell(`Compared with: ${meta.previousLabel}`),
    csvCell(`Showroom: ${meta.showroomLabel}`),
    csvCell(`Generated ${meta.today} by ${meta.generatedBy}`),
    '',
  ];
  for (const t of tables) {
    lines.push(csvCell(t.title));
    lines.push(t.columns.map((c) => csvCell(c.header)).join(','));
    for (const row of t.rows) lines.push(row.map(csvCell).join(','));
    lines.push('');
  }
  return new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

/* ---------- Excel ---------- */
export function buildExcel(tables: ReportTable[], meta: ReportMeta): Blob {
  const sheets: XlsxSheet[] = tables.map((t) => ({
    name: t.name,
    title: `${meta.companyName} - ${t.title}`,
    subtitle: `Period ${meta.rangeLabel} · compared with ${meta.previousLabel} · ${meta.showroomLabel} · generated ${meta.today}`,
    headers: t.columns.map((c) => c.header),
    rows: t.rows,
    formats: t.columns.map((c) => c.fmt),
    rowFormats: t.rowFormats,
  }));
  return buildXlsx(sheets);
}

/* ---------- PDF ---------- */
const fmtCell = (v: Cell, fmt: Fmt): string => {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string') return v;
  if (fmt === 'pct') return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
  if (fmt === 'int') return String(v);
  return formatNumber(v, 2);
};

export async function buildPdf(tables: ReportTable[], meta: ReportMeta, r: AnalyticsResult): Promise<Blob> {
  const sections: DocSection[] = [];
  for (const t of tables) {
    if (t.name === 'Summary') {
      sections.push({
        type: 'table',
        title: t.title,
        columns: [
          { header: 'Metric', weight: 4.2 },
          { header: 'Selected', align: 'right', weight: 2 },
          { header: 'Previous', align: 'right', weight: 2 },
          { header: 'Change', align: 'right', weight: 1.4 },
        ],
        rows: t.rows.map((row) => [
          { text: String(row[0]), bold: true, sub: [String(row[4])] },
          { text: fmtCell(row[1], COUNT_ROW.test(String(row[0])) ? 'int' : 'money'), tone: row[1] === UNAVAILABLE ? 'warning' : undefined },
          fmtCell(row[2], COUNT_ROW.test(String(row[0])) ? 'int' : 'money'),
          { text: fmtCell(row[3], 'pct'), tone: typeof row[3] === 'number' ? (row[3] > 0 ? 'success' : row[3] < 0 ? 'error' : 'neutral') : row[3] === 'New' ? 'success' : 'neutral' },
        ]),
      });
      continue;
    }
    // Compact columns for portrait A4: drop wide helper columns from the PDF only.
    const skip = t.name === 'Trend' ? new Set([1, 2]) : t.name === 'Showrooms' ? new Set([2, 7]) : t.name === 'Staff' ? new Set([6]) : new Set<number>();
    const cols = t.columns.map((c, i) => ({ c, i })).filter(({ i }) => !skip.has(i));
    sections.push({
      type: 'table',
      title: t.title,
      columns: cols.map(({ c, i }) => ({ header: c.header, align: c.fmt === 'text' ? ('left' as const) : ('right' as const), weight: i === 0 ? 2.6 : 1.5 })),
      rows: t.rows.map((row) => cols.map(({ c, i }) => fmtCell(row[i], c.fmt))),
      emptyText: 'No data in this period.',
    });
  }
  sections.push({
    type: 'text',
    title: 'How to read this report',
    lines: [
      'Revenue is the billed value of finalized, non-voided invoices by invoice date. Drafts and voided invoices are never counted.',
      'Collected payments are money actually received, by payment date. Outstanding is the balance still owed today and does not depend on the selected period.',
      'Expenses, net profit and inventory value are shown as unavailable because the system holds no expense, cost or stock records. No estimates are made.',
      'Refunds are not recorded as separate transactions in the system; voided invoices are excluded from both revenue and collections.',
      ...r.warnings,
    ],
  });
  const doc: PaperDocument = {
    kind: 'report',
    paper: 'a4',
    title: 'Business Analytics Report',
    number: `${r.range.start}_to_${r.range.end}`,
    fileName: `analytics-${r.range.start}_to_${r.range.end}.pdf`,
    brand: { name: meta.companyName, tagline: meta.tagline, lines: [] },
    meta: [
      { label: 'Period', value: meta.rangeLabel },
      { label: 'Compared with', value: meta.previousLabel },
      { label: 'Showroom', value: meta.showroomLabel },
      { label: 'Generated by', value: meta.generatedBy },
    ],
    parties: [],
    sections,
    generatedAt: meta.today,
    author: meta.generatedBy,
  };
  return renderDocumentPdf(doc);
}
