import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeInvoiceTotals } from '../data/seedData';

test('an invoice paid in full in parts shows Paid, even with decimal amounts', () => {
  for (let c = 1; c < 3000; c++) {
    const total = (100000 + c) / 100;
    const first = Math.round(total * 37) / 100;
    const second = Math.round((total - first) * 100) / 100;
    const result = computeInvoiceTotals({
      forms: [], otherItems: [{ unitPrice: total, quantity: 1 }], vatRate: 0, deliveryFee: 0, discount: 0,
      payments: [{ amount: first }, { amount: second }],
    } as any);
    assert.equal(result.paymentStatus, 'Paid', String(total));
    assert.equal(result.dueAmount, 0);
  }
});
