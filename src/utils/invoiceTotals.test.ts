import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeInvoiceTotals } from '../data/seedData';

const invoice = (price: number, vatRate: number, pays: number[]) =>
  ({
    forms: [], otherItems: [{ unitPrice: price, quantity: 1 }], vatRate, deliveryFee: 0, discount: 0,
    payments: pays.map((amount) => ({ amount })),
  }) as any;

test('totals are whole taka and can be paid off exactly', () => {
  for (let price = 1000; price < 3000; price++) {
    const { grandTotal } = computeInvoiceTotals(invoice(price, 7.5, []));
    assert.ok(Number.isInteger(grandTotal));
    const done = computeInvoiceTotals(invoice(price, 7.5, [400, grandTotal - 400]));
    assert.equal(done.dueAmount, 0);
    assert.equal(done.paymentStatus, 'Paid');
  }
});

test('an older invoice paid with paisa still shows Paid', () => {
  assert.equal(computeInvoiceTotals(invoice(79963, 7.5, [85960.23])).paymentStatus, 'Paid');
});
