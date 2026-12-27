import { computeInvoiceTotals } from '../../data/seedData';
import { ActivityEvent, Customer, Invoice, UserRole, WarrantyRecord } from '../../types';
import { isSale, toIsoDay } from '../analytics/engine';
import { getInvoiceItemLines } from '../documents/builders';
import { normalizeBangladeshiPhone } from '../phone';

/* ==========================================================================
   Customer 360° — everything is derived from the records the app already keeps
   (invoices, their payments, deliveries, warranty claims, activity log).
   No separate financial records are created, so nothing can be double counted.

   Money rules (same as the analytics module):
   - Purchase value / paid / outstanding use FINALIZED, NON-VOIDED invoices only.
   - Drafts are quotations (not purchases); voided invoices are cancelled.
   - Payments are read only from the invoices they belong to. Refunds are not
     stored as records in this system, so none are inferred.
   ========================================================================== */

export interface ProfileScope {
  role: UserRole;
  showroomCode: string;
}

/** Invoices that belong to this customer (by customer id; legacy invoices without a known customer by phone). */
export function linkedInvoices(customer: Customer, invoices: Invoice[], customers: Customer[]): Invoice[] {
  const knownIds = new Set(customers.map((c) => c.id));
  const phone = customer.normalizedPhone || normalizeBangladeshiPhone(customer.phone);
  return invoices.filter(
    (i) =>
      i.customerId === customer.id ||
      (!knownIds.has(i.customerId) && !!phone && normalizeBangladeshiPhone(i.customerPhone) === phone)
  );
}

/** Staff only see their own showroom's invoices; admins see all. Returns the visible list and how many were hidden. */
export function applyScope(list: Invoice[], scope: ProfileScope): { visible: Invoice[]; hidden: number } {
  if (scope.role === 'admin' || scope.role === 'demo') return { visible: list, hidden: 0 };
  if (scope.role === 'factory_manager') return { visible: [], hidden: list.length };
  const visible = list.filter((i) => i.showroomCode === scope.showroomCode);
  return { visible, hidden: list.length - visible.length };
}

export type PaymentState = 'Paid' | 'Partially Paid' | 'Due';

export interface CustomerFinancials {
  salesCount: number;
  draftCount: number;
  voidedCount: number;
  purchaseValue: number;
  paid: number;
  outstanding: number;
  paidInvoices: number;
  unpaidInvoices: number;
  partialInvoices: number;
}

export function computeFinancials(invoices: Invoice[]): CustomerFinancials {
  const f: CustomerFinancials = {
    salesCount: 0,
    draftCount: 0,
    voidedCount: 0,
    purchaseValue: 0,
    paid: 0,
    outstanding: 0,
    paidInvoices: 0,
    unpaidInvoices: 0,
    partialInvoices: 0,
  };
  for (const inv of invoices) {
    if (inv.status === 'Draft') {
      f.draftCount += 1;
      continue;
    }
    if (inv.voided) {
      f.voidedCount += 1;
      continue;
    }
    const t = computeInvoiceTotals(inv);
    f.salesCount += 1;
    f.purchaseValue += t.grandTotal;
    f.paid += t.paidAmount;
    f.outstanding += t.dueAmount;
    if (t.dueAmount <= 0) f.paidInvoices += 1;
    else if (t.paidAmount > 0) f.partialInvoices += 1;
    else f.unpaidInvoices += 1;
  }
  return f;
}

/* ---------- Purchase history ---------- */

export type OrderStatus = 'Draft' | 'Finalized' | 'Voided';

export interface PurchaseRow {
  invoice: Invoice;
  invoiceNo: string;
  date: string;
  products: Array<{ title: string; qty: number }>;
  total: number;
  paid: number;
  due: number;
  /** null for drafts and voided invoices (not a real receivable). */
  paymentStatus: PaymentState | null;
  orderStatus: OrderStatus;
  deliveryStatus: string;
  /** Name stored on the invoice itself (a snapshot taken when it was issued). */
  issuedTo: string;
}

export function buildPurchaseRows(invoices: Invoice[]): PurchaseRow[] {
  return invoices
    .map((invoice): PurchaseRow => {
      const t = computeInvoiceTotals(invoice);
      const orderStatus: OrderStatus = invoice.status === 'Draft' ? 'Draft' : invoice.voided ? 'Voided' : 'Finalized';
      return {
        invoice,
        invoiceNo: invoice.invoiceNo,
        date: invoice.invoiceDate,
        products: getInvoiceItemLines(invoice).map((l) => ({ title: l.title, qty: l.qty })),
        total: t.grandTotal,
        paid: t.paidAmount,
        due: t.dueAmount,
        paymentStatus: orderStatus === 'Finalized' ? t.paymentStatus : null,
        orderStatus,
        deliveryStatus: invoice.deliveryStatus,
        issuedTo: invoice.customerName,
      };
    })
    .sort((a, b) => toIsoDay(b.date).localeCompare(toIsoDay(a.date)) || b.invoiceNo.localeCompare(a.invoiceNo));
}

/* ---------- Payment history ---------- */

export interface PaymentRow {
  id: string;
  receiptNo: string;
  date: string;
  invoiceId: string;
  invoiceNo: string;
  amount: number;
  method: string;
  stage: string;
  recordedBy: string;
  invoiceVoided: boolean;
}

export function buildPaymentRows(invoices: Invoice[]): PaymentRow[] {
  const rows: PaymentRow[] = [];
  for (const inv of invoices) {
    if (inv.status === 'Draft') continue;
    for (const p of inv.payments) {
      rows.push({
        id: p.id,
        receiptNo: p.receiptNo,
        date: p.date,
        invoiceId: inv.id,
        invoiceNo: inv.invoiceNo,
        amount: Number(p.amount) || 0,
        method: p.method,
        stage: p.stage || '',
        recordedBy: p.recordedBy,
        invoiceVoided: !!inv.voided,
      });
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

/* ---------- Insights ---------- */

export interface CustomerInsights {
  relationship: 'New customer' | 'Returning customer' | 'No purchases yet';
  salesCount: number;
  averagePurchase: number;
  lastPurchaseDate: string;
  topProducts: Array<{ title: string; qty: number }>;
}

export function computeInsights(invoices: Invoice[]): CustomerInsights {
  const sales = invoices.filter(isSale);
  const fin = computeFinancials(invoices);
  const products = new Map<string, number>();
  for (const inv of sales) {
    for (const l of getInvoiceItemLines(inv)) products.set(l.title, (products.get(l.title) || 0) + l.qty);
  }
  const last = sales.map((i) => toIsoDay(i.invoiceDate)).filter(Boolean).sort().pop() || '';
  return {
    relationship: sales.length === 0 ? 'No purchases yet' : sales.length === 1 ? 'New customer' : 'Returning customer',
    salesCount: sales.length,
    averagePurchase: sales.length ? fin.purchaseValue / sales.length : 0,
    lastPurchaseDate: last,
    topProducts: [...products.entries()]
      .map(([title, qty]) => ({ title, qty }))
      .sort((a, b) => b.qty - a.qty || a.title.localeCompare(b.title))
      .slice(0, 5),
  };
}

/* ---------- Activity timeline ---------- */

export type TimelineKind = 'registered' | 'profile' | 'invoice' | 'revision' | 'payment' | 'delivery' | 'warranty' | 'document' | 'void';

export interface TimelineEvent {
  id: string;
  /** ISO day used for ordering; '' when the source date is unreadable. */
  day: string;
  /** Original timestamp text from the source record. */
  at: string;
  kind: TimelineKind;
  title: string;
  detail?: string;
  actor?: string;
  invoiceId?: string;
}

const SHARE_WORDS = /\b(shared|whatsapp)\b/i;

export function buildTimeline(
  customer: Customer,
  invoices: Invoice[],
  warranties: WarrantyRecord[],
  activities: ActivityEvent[]
): TimelineEvent[] {
  const ev: TimelineEvent[] = [];
  const push = (e: Omit<TimelineEvent, 'day'> & { day?: string }) => ev.push({ ...e, day: e.day ?? toIsoDay(e.at) });

  if (customer.createdAt) {
    push({ id: 'reg', at: customer.createdAt, kind: 'registered', title: 'Customer profile created', actor: customer.createdBy });
  }
  (customer.changeLog || []).forEach((c, i) =>
    push({ id: `chg-${i}`, at: c.at, kind: 'profile', title: 'Customer information updated', detail: c.summary, actor: c.by })
  );

  const invoiceNos = new Set(invoices.map((i) => i.invoiceNo));
  for (const inv of invoices) {
    push({
      id: `inv-${inv.id}`,
      at: inv.invoiceDate,
      kind: 'invoice',
      title: inv.status === 'Draft' ? `Draft order / quotation saved · ${inv.invoiceNo}` : `Invoice generated · ${inv.invoiceNo}`,
      actor: inv.createdBy || inv.staffName,
      invoiceId: inv.id,
    });
    (inv.revisionLog || []).forEach((r, i) =>
      push({ id: `rev-${inv.id}-${i}`, at: r.date, kind: 'revision', title: `${inv.invoiceNo}: ${r.note}`, actor: r.actor, invoiceId: inv.id })
    );
    if (inv.status !== 'Draft') {
      for (const p of inv.payments) {
        push({
          id: `pay-${p.id}`,
          at: p.date,
          kind: 'payment',
          title: `Payment received · ${p.receiptNo}`,
          detail: `BDT ${Number(p.amount).toLocaleString('en-US')} via ${p.method} on ${inv.invoiceNo}`,
          actor: p.recordedBy,
          invoiceId: inv.id,
        });
      }
      const byDate = new Map<string, string[]>();
      for (const l of getInvoiceItemLines(inv)) {
        if (l.deliveryStatus === 'Delivered' && l.deliveryDate) byDate.set(l.deliveryDate, [...(byDate.get(l.deliveryDate) || []), l.title]);
      }
      byDate.forEach((titles, date) =>
        push({ id: `del-${inv.id}-${date}`, at: date, kind: 'delivery', title: `Delivered · ${inv.invoiceNo}`, detail: titles.join(', '), invoiceId: inv.id })
      );
    }
    if (inv.voided) {
      push({
        id: `void-${inv.id}`,
        at: inv.voidedAt || inv.invoiceDate,
        kind: 'void',
        title: `Invoice voided · ${inv.invoiceNo}`,
        detail: inv.voidReason,
        actor: inv.voidedBy,
        invoiceId: inv.id,
      });
    }
  }

  for (const w of warranties) {
    if (!invoiceNos.has(w.invoiceNo) || !w.hasComplaint) continue;
    push({
      id: `war-${w.id}`,
      at: w.complaintDate || w.createdAt || '',
      kind: 'warranty',
      title: `Warranty claim · ${w.productName}`,
      detail: `${w.status} · ${w.invoiceNo}`,
      actor: w.createdBy,
    });
  }

  for (const a of activities) {
    if (a.invoiceNo && invoiceNos.has(a.invoiceNo) && SHARE_WORDS.test(a.message)) {
      push({ id: `share-${a.id}`, at: a.timestamp, kind: 'document', title: a.message, actor: a.actor });
    }
  }

  return ev.sort((a, b) => b.day.localeCompare(a.day));
}

/* ---------- Search ---------- */

/** Directory search: name, phone, email, customer id, or any of the customer's invoice numbers. */
export function customerMatchesQuery(customer: Customer, invoices: Invoice[], query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  if (customer.name.toLowerCase().includes(q)) return true;
  if (customer.id.toLowerCase().includes(q)) return true;
  if ((customer.email || '').toLowerCase().includes(q)) return true;
  if (digits.length >= 3) {
    const phoneDigits = customer.phone.replace(/\D/g, '');
    if (phoneDigits.includes(digits) || (customer.normalizedPhone || '').includes(digits)) return true;
  }
  return invoices.some((i) => i.customerId === customer.id && i.invoiceNo.toLowerCase().includes(q));
}
