import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultBedForm } from '../../data/seedData';
import { ActivityEvent, Customer, Invoice } from '../../types';
import { applyScope, buildPaymentRows, buildPurchaseRows, buildTimeline, computeFinancials, computeInsights, customerMatchesQuery, linkedInvoices } from './profile';

let n = 0;
const cust = (over: Partial<Customer> = {}): Customer => ({ id: 'c1', name: 'Nusrat Ahmed', phone: '01711482910', normalizedPhone: '01711482910', address: 'Dhaka', email: 'nusrat@shop.com', ...over });
const pay = (amount: number, date = '2026-12-02 10:00') => ({ id: `p${++n}`, receiptNo: `R${n}`, date, amount, method: 'Cash', note: '', recordedBy: 'Arif' });
function inv(over: Partial<Invoice> & { price?: number } = {}): Invoice {
  const { price = 1000, ...rest } = over;
  n += 1;
  return {
    id: `i${n}`, invoiceNo: `INV-${n}`, showroomCode: 'DHK', staffName: 'Alice', createdBy: 'Creator', invoiceDate: '2026-12-01',
    expectedDeliveryDate: '2026-12-10', deliveryStatus: 'Pending', customerId: 'c1', customerName: 'Nusrat Ahmed', customerPhone: '01711482910',
    customerAddress: 'x', status: 'Finalized', forms: [createDefaultBedForm({ id: `f${n}`, unitPrice: price, quantity: 1, productName: 'Oak Bed' })],
    deliveryFee: 0, vatRate: 0, discount: 0, payments: [], paymentNotes: '', revisionLog: [], ...rest,
  } as Invoice;
}

test('linked invoices: by customer id, and by phone only for legacy invoices with an unknown customer', () => {
  const mine = inv();
  const other = inv({ customerId: 'c2', customerPhone: '01711482910' }); // belongs to a known different customer
  const legacy = inv({ customerId: 'gone', customerPhone: '+8801711482910' });
  const customers = [cust(), cust({ id: 'c2', name: 'Other' })];
  const ids = linkedInvoices(customers[0], [mine, other, legacy], customers).map((i) => i.id);
  assert.deepEqual(ids.sort(), [mine.id, legacy.id].sort());
});

test('staff scope hides other showrooms and reports how many were hidden', () => {
  const list = [inv({ showroomCode: 'DHK' }), inv({ showroomCode: 'CTG' }), inv({ showroomCode: 'CTG' })];
  assert.equal(applyScope(list, { role: 'admin', showroomCode: 'DHK' }).visible.length, 3);
  const s = applyScope(list, { role: 'staff', showroomCode: 'DHK' });
  assert.equal(s.visible.length, 1);
  assert.equal(s.hidden, 2);
});

test('financials: only finalized non-voided invoices; partial payments; drafts and voids kept separate', () => {
  const paid = inv({ price: 1000, payments: [pay(1000)] });
  const partial = inv({ price: 2000, payments: [pay(500), pay(300)] });
  const unpaid = inv({ price: 700 });
  const draft = inv({ status: 'Draft', price: 9000 });
  const voided = inv({ voided: true, price: 5000, payments: [pay(5000)] });
  const f = computeFinancials([paid, partial, unpaid, draft, voided]);
  assert.equal(f.salesCount, 3);
  assert.equal(f.purchaseValue, 3700);
  assert.equal(f.paid, 1800);
  assert.equal(f.outstanding, 1900);
  assert.equal(f.paidInvoices, 1);
  assert.equal(f.partialInvoices, 1);
  assert.equal(f.unpaidInvoices, 1);
  assert.equal(f.draftCount, 1);
  assert.equal(f.voidedCount, 1);
  assert.equal(f.purchaseValue - f.paid, f.outstanding); // collected vs sold reconcile, nothing double counted
});

test('payment history lists real payments (voided flagged, drafts excluded), newest first', () => {
  const a = inv({ payments: [pay(100, '2026-12-01 09:00'), pay(200, '2026-12-05 09:00')] });
  const v = inv({ voided: true, payments: [pay(50, '2026-12-03 09:00')] });
  const d = inv({ status: 'Draft', payments: [pay(10)] });
  const rows = buildPaymentRows([a, v, d]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.amount), [200, 50, 100]);
  assert.equal(rows.find((r) => r.amount === 50)!.invoiceVoided, true);
});

test('purchase rows give payment status only for real sales', () => {
  const rows = buildPurchaseRows([inv({ payments: [pay(400)], price: 1000 }), inv({ status: 'Draft' }), inv({ voided: true })]);
  const byStatus = Object.fromEntries(rows.map((r) => [r.orderStatus, r]));
  assert.equal(byStatus.Finalized.paymentStatus, 'Partially Paid');
  assert.equal(byStatus.Draft.paymentStatus, null);
  assert.equal(byStatus.Voided.paymentStatus, null);
  assert.deepEqual(byStatus.Finalized.products, [{ title: 'Oak Bed', qty: 1 }]);
});

test('insights: new vs returning, averages, last purchase and top products', () => {
  assert.equal(computeInsights([]).relationship, 'No purchases yet');
  assert.equal(computeInsights([inv({ invoiceDate: '2026-11-01' })]).relationship, 'New customer');
  const many = computeInsights([inv({ price: 1000, invoiceDate: '2026-11-01' }), inv({ price: 3000, invoiceDate: '2026-12-09' }), inv({ status: 'Draft', price: 99999, invoiceDate: '2026-12-20' })]);
  assert.equal(many.relationship, 'Returning customer');
  assert.equal(many.averagePurchase, 2000);
  assert.equal(many.lastPurchaseDate, '2026-12-09');
  assert.deepEqual(many.topProducts, [{ title: 'Oak Bed', qty: 2 }]);
});

test('timeline merges real records, orders newest first and only counts shares for this customer', () => {
  const customer = cust({ createdAt: '2026-11-20', createdBy: 'Admin', changeLog: [{ at: '10 Dec 2026, 10:00 AM', by: 'Admin', summary: 'Updated address' }] });
  const a = inv({ invoiceDate: '2026-12-01', payments: [pay(100, '2026-12-02 10:00')], deliveryStatus: 'Delivered', actualDeliveryDate: '2026-12-08' });
  // delivery is tracked per item in this app: the order form's own status wins over the invoice-level one
  a.forms[0] = { ...a.forms[0], deliveryStatus: 'Delivered', actualDeliveryDate: '2026-12-08' };
  const acts: ActivityEvent[] = [
    { id: 'a1', actor: 'Arif', showroomCode: 'DHK', type: 'invoice', message: `Receipt R1 shared through the device share sheet`, invoiceNo: a.invoiceNo, timestamp: '09 Dec 2026, 02:00 PM' },
    { id: 'a2', actor: 'Arif', showroomCode: 'DHK', type: 'invoice', message: 'Invoice shared via WhatsApp', invoiceNo: 'SOMEONE-ELSE', timestamp: '09 Dec 2026, 02:05 PM' },
    { id: 'a3', actor: 'Arif', showroomCode: 'DHK', type: 'invoice', message: 'Invoice edited', invoiceNo: a.invoiceNo, timestamp: '09 Dec 2026, 02:10 PM' },
  ];
  const t = buildTimeline(customer, [a], [], acts);
  const kinds = t.map((e) => e.kind);
  for (const k of ['registered', 'profile', 'invoice', 'payment', 'delivery', 'document']) assert.ok(kinds.includes(k as never), `missing ${k}`);
  assert.equal(t.filter((e) => e.kind === 'document').length, 1);
  const days = t.map((e) => e.day);
  assert.deepEqual(days, [...days].sort().reverse());
});

test('directory search: name, phone digits, email, customer id and invoice number', () => {
  const c = cust();
  const list = [inv({ invoiceNo: 'CFS-DHK-000148' })];
  assert.ok(customerMatchesQuery(c, list, 'nusrat'));
  assert.ok(customerMatchesQuery(c, list, '01711 482'));
  assert.ok(customerMatchesQuery(c, list, 'NUSRAT@SHOP'));
  assert.ok(customerMatchesQuery(c, list, 'c1'));
  assert.ok(customerMatchesQuery(c, list, 'cfs-dhk-000148'));
  assert.ok(!customerMatchesQuery(c, list, 'zzz'));
  assert.ok(!customerMatchesQuery(c, [inv({ customerId: 'other', invoiceNo: 'X-1' })], 'x-1'));
});
