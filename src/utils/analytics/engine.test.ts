import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultBedForm } from '../../data/seedData';
import { Invoice, ServiceChargeRecord } from '../../types';
import { computeAnalytics, resolveRange, toIsoDay } from './engine';

let n = 0;
function inv(over: Partial<Invoice> & { price?: number; qty?: number } = {}): Invoice {
  const { price = 1000, qty = 1, ...rest } = over;
  n += 1;
  return {
    id: `i${n}`,
    invoiceNo: `INV-${n}`,
    showroomCode: 'DHK',
    staffName: 'Alice',
    createdBy: 'Creator',
    invoiceDate: '2026-12-10',
    expectedDeliveryDate: '2026-12-20',
    deliveryStatus: 'Pending',
    customerId: 'c1',
    customerName: 'Cust',
    customerPhone: '01711111111',
    customerAddress: 'x',
    status: 'Finalized',
    forms: [createDefaultBedForm({ id: `f${n}`, unitPrice: price, quantity: qty, productName: 'Bed A' })],
    deliveryFee: 0,
    vatRate: 0,
    discount: 0,
    payments: [],
    paymentNotes: '',
    revisionLog: [],
    ...rest,
  } as Invoice;
}
const pay = (amount: number, date: string) => ({ id: `p${++n}`, receiptNo: `R${n}`, date, amount, method: 'Cash', note: '', recordedBy: 'x' });
const showrooms = [
  { id: '1', code: 'DHK', name: 'Dhaka', subtitle: '', address: '', phone: '', email: '', status: 'Active' as const, nextSequence: 1 },
  { id: '2', code: 'CTG', name: 'Ctg', subtitle: '', address: '', phone: '', email: '', status: 'Active' as const, nextSequence: 1 },
];
const run = (invoices: Invoice[], range = { start: '2026-12-01', end: '2026-12-31' }, previous = { start: '2026-11-01', end: '2026-11-30' }, serviceCharges: ServiceChargeRecord[] = []) =>
  computeAnalytics({ invoices, serviceCharges, showrooms }, { range, previous });

test('toIsoDay understands the date formats stored in the app', () => {
  assert.equal(toIsoDay('2026-12-05'), '2026-12-05');
  assert.equal(toIsoDay('2026-12-01 11:30'), '2026-12-01');
  assert.equal(toIsoDay('05 Dec 2026'), '2026-12-05');
  assert.equal(toIsoDay('garbage'), '');
});

test('range presets and previous equivalent periods', () => {
  let r = resolveRange('thisMonth', '2026-12-18');
  assert.deepEqual(r.range, { start: '2026-12-01', end: '2026-12-18' });
  assert.deepEqual(r.previous, { start: '2026-11-01', end: '2026-11-18' });
  r = resolveRange('thisMonth', '2026-03-31'); // Feb has 28 days in 2026
  assert.deepEqual(r.previous, { start: '2026-02-01', end: '2026-02-28' });
  r = resolveRange('lastMonth', '2026-01-15');
  assert.deepEqual(r.range, { start: '2025-12-01', end: '2025-12-31' });
  assert.deepEqual(r.previous, { start: '2025-11-01', end: '2025-11-30' });
  r = resolveRange('last7', '2026-12-18');
  assert.deepEqual(r.range, { start: '2026-12-12', end: '2026-12-18' });
  assert.deepEqual(r.previous, { start: '2026-12-05', end: '2026-12-11' });
  r = resolveRange('thisYear', '2028-02-29');
  assert.deepEqual(r.previous, { start: '2027-01-01', end: '2027-02-28' });
  r = resolveRange('custom', '2026-12-18', { start: '2026-12-10', end: '2026-12-01' }); // swapped on purpose
  assert.deepEqual(r.range, { start: '2026-12-01', end: '2026-12-10' });
  assert.deepEqual(r.previous, { start: '2026-11-21', end: '2026-11-30' });
});

test('revenue counts only finalized, non-voided invoices and includes VAT, delivery and discount', () => {
  const sale = inv({ price: 1000, qty: 2, vatRate: 10, deliveryFee: 100, discount: 50 }); // 2000 + 200 + 100 - 50
  const draft = inv({ status: 'Draft', price: 9999 });
  const voided = inv({ voided: true, price: 8888 });
  const r = run([sale, draft, voided]);
  assert.equal(r.current.revenue, 2250);
  assert.equal(r.current.invoiceCount, 1);
  assert.equal(r.current.avgOrderValue, 2250);
  assert.equal(r.current.unitCount, 2);
  assert.equal(r.documentStatus.find((d) => d.label.startsWith('Drafts'))!.count, 1);
  assert.equal(r.documentStatus.find((d) => d.label.startsWith('Voided'))!.count, 1);
});

test('collected payments are cash-basis by payment date; voided invoices are excluded; unpaid is not cash', () => {
  const a = inv({ invoiceDate: '2026-11-20', price: 1000, payments: [pay(300, '2026-11-25'), pay(200, '2026-12-05 10:00')] });
  const b = inv({ invoiceDate: '2026-12-02', price: 500, payments: [pay(500, '2026-12-02')] });
  const v = inv({ voided: true, invoiceDate: '2026-12-02', payments: [pay(777, '2026-12-03')] });
  const r = run([a, b, v]);
  assert.equal(r.current.revenue, 500); // only b is dated in December
  assert.equal(r.current.collected, 700); // 200 (Dec, old invoice) + 500
  assert.equal(r.prior.collected, 300);
  assert.equal(r.prior.revenue, 1000);
});

test('outstanding is a snapshot of balances, handles partial payments, ignores drafts and voided', () => {
  const unpaid = inv({ price: 1000 });
  const partial = inv({ price: 1000, payments: [pay(400, '2026-12-10')] });
  const paid = inv({ price: 1000, payments: [pay(1000, '2026-12-10')] });
  const voided = inv({ voided: true, price: 5000 });
  const draft = inv({ status: 'Draft', price: 5000 });
  const r = run([unpaid, partial, paid, voided, draft]);
  assert.equal(r.outstanding.total, 1600);
  assert.equal(r.outstanding.unpaidInvoices, 1);
  assert.equal(r.outstanding.partialInvoices, 1);
  assert.equal(r.topOutstanding[0].due, 1600);
});

test('period comparison percentages, including a zero previous period', () => {
  const r = run([inv({ price: 1500, invoiceDate: '2026-12-05' }), inv({ price: 1000, invoiceDate: '2026-11-05' })]);
  assert.equal(r.deltas.revenue.direction, 'up');
  assert.equal(Math.round(r.deltas.revenue.pct!), 50);
  const none = run([inv({ price: 1500, invoiceDate: '2026-12-05' })]);
  assert.equal(none.deltas.revenue.direction, 'new');
  assert.equal(none.deltas.revenue.pct, null);
});

test('staff performance uses the salesperson (staffName), not the invoice creator', () => {
  const r = run([
    inv({ staffName: 'Alice', createdBy: 'Bob', price: 1000 }),
    inv({ staffName: 'Alice', createdBy: 'Bob', price: 3000 }),
    inv({ staffName: 'Carol', createdBy: 'Alice', price: 1000 }),
  ]);
  const alice = r.staff.find((s) => s.name === 'Alice')!;
  assert.equal(alice.revenue, 4000);
  assert.equal(alice.invoices, 2);
  assert.equal(alice.avgOrderValue, 2000);
  assert.equal(Math.round(alice.share), 80);
  assert.equal(r.staff.some((s) => s.name === 'Bob'), false);
});

test('trend buckets add up to the period totals; long daily ranges fall back to weekly', () => {
  const invs = [inv({ price: 100, invoiceDate: '2026-12-01', payments: [pay(100, '2026-12-01')] }), inv({ price: 250, invoiceDate: '2026-12-17' })];
  const r = run(invs);
  assert.equal(r.trend.reduce((s, t) => s + t.revenue, 0), r.current.revenue);
  assert.equal(r.trend.reduce((s, t) => s + t.collected, 0), r.current.collected);
  const long = computeAnalytics({ invoices: invs, serviceCharges: [], showrooms }, { range: { start: '2026-01-01', end: '2026-12-31' }, previous: { start: '2025-01-01', end: '2025-12-31' } }, { granularity: 'daily' });
  assert.equal(long.granularity, 'weekly');
  assert.equal(long.granularityAdjusted, true);
  assert.equal(long.trend.reduce((s, t) => s + t.revenue, 0), 350);
  const monthly = computeAnalytics({ invoices: invs, serviceCharges: [], showrooms }, { range: { start: '2026-01-01', end: '2026-12-31' }, previous: { start: '2025-01-01', end: '2025-12-31' } }, { granularity: 'monthly' });
  assert.equal(monthly.trend.length, 12);
});

test('showroom filter and showroom comparison', () => {
  const invs = [inv({ showroomCode: 'DHK', price: 1000 }), inv({ showroomCode: 'CTG', price: 3000, invoiceDate: '2026-12-11' }), inv({ showroomCode: 'CTG', price: 500, invoiceDate: '2026-11-11' })];
  const all = run(invs);
  assert.equal(all.showrooms.find((s) => s.code === 'CTG')!.revenue, 3000);
  assert.equal(all.showrooms.find((s) => s.code === 'CTG')!.previousRevenue, 500);
  const only = computeAnalytics({ invoices: invs, serviceCharges: [], showrooms }, { range: { start: '2026-12-01', end: '2026-12-31' }, previous: { start: '2026-11-01', end: '2026-11-30' } }, { showroomCode: 'DHK' });
  assert.equal(only.current.revenue, 1000);
  assert.equal(only.showrooms.length, 1);
});

test('products and categories aggregate billed lines', () => {
  const a = inv({ price: 1000, qty: 3 });
  const r = run([a, inv({ price: 1000, qty: 1 })]);
  const bed = r.products.find((p) => p.name === 'Bed A')!;
  assert.equal(bed.qty, 4);
  assert.equal(bed.revenue, 4000);
  assert.equal(bed.invoices, 2);
  assert.equal(r.categories.find((c) => c.name === 'Bed')!.revenue, 4000);
});

test('expenses, profit and inventory are reported as unavailable, never estimated', () => {
  const r = run([inv()]);
  assert.equal(r.expenses.available, false);
  assert.equal(r.netProfit.available, false);
  assert.equal(r.inventoryValue.available, false);
});

test('service charge payments are separate from invoice revenue', () => {
  const sc = { id: 's', showroomCode: 'DHK', payments: [{ id: 'x', amount: 250, date: '2026-12-09', method: 'Cash', recordedBy: 'a' }] } as unknown as ServiceChargeRecord;
  const r = run([inv({ price: 1000 })], undefined, undefined, [sc]);
  assert.equal(r.current.revenue, 1000);
  assert.equal(r.serviceChargesCollected, 250);
});

test('unreadable dates raise a visible warning instead of silently vanishing', () => {
  const r = run([inv({ invoiceDate: 'n/a', payments: [pay(10, 'n/a')] })]);
  assert.equal(r.current.revenue, 0);
  assert.equal(r.warnings.length, 2);
});
