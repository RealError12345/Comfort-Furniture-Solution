import assert from 'node:assert/strict';
import test from 'node:test';
import { isPaymentEditable, validateEditedPaymentAmount } from './paymentEdit.ts';

test('allows lowering finalized partial advance payment (40,000 -> 38,000 out of 82,000)', () => {
  const result = validateEditedPaymentAmount({
    payments: [{ id: 'p1', receiptNo: 'REC-DHK-0001', amount: 40000 }],
    targetPaymentId: 'p1',
    newAmount: 38000,
    grandTotal: 82000,
    method: 'Cash',
    reason: 'Corrected advance entry from 40k to 38k',
  });

  assert.equal(result.valid, true);
  assert.equal(result.roundedAmount, 38000);
  assert.equal(result.resultingTotalPaid, 38000);
  assert.equal(result.resultingDue, 44000);
});

test('allows raising finalized partial advance payment (40,000 -> 42,000 out of 82,000)', () => {
  const result = validateEditedPaymentAmount({
    payments: [{ id: 'p1', receiptNo: 'REC-DHK-0001', amount: 40000 }],
    targetPaymentId: 'p1',
    newAmount: 42000,
    grandTotal: 82000,
    method: 'bKash',
    reason: 'Customer paid 42k advance',
  });

  assert.equal(result.valid, true);
  assert.equal(result.roundedAmount, 42000);
  assert.equal(result.resultingTotalPaid, 42000);
  assert.equal(result.resultingDue, 40000);
});

test('rejects edit that causes total paid across multiple payments to exceed grand total', () => {
  const result = validateEditedPaymentAmount({
    payments: [
      { id: 'p1', receiptNo: 'REC-DHK-0001', amount: 40000 },
      { id: 'p2', receiptNo: 'REC-DHK-0002', amount: 30000 },
    ],
    targetPaymentId: 'p1',
    newAmount: 55000,
    grandTotal: 82000,
    method: 'Bank Transfer',
    reason: 'Typo check',
  });

  assert.equal(result.valid, false);
  assert.match(result.error || '', /exceeds invoice total/i);
});

test('rejects zero/negative amounts, missing reason, and reversal entries', () => {
  const zeroResult = validateEditedPaymentAmount({
    payments: [{ id: 'p1', receiptNo: 'REC-DHK-0001', amount: 40000 }],
    targetPaymentId: 'p1',
    newAmount: 0,
    grandTotal: 82000,
    method: 'Cash',
    reason: 'Zero test',
  });
  assert.equal(zeroResult.valid, false);

  const missingReason = validateEditedPaymentAmount({
    payments: [{ id: 'p1', receiptNo: 'REC-DHK-0001', amount: 40000 }],
    targetPaymentId: 'p1',
    newAmount: 38000,
    grandTotal: 82000,
    method: 'Cash',
    reason: '   ',
  });
  assert.equal(missingReason.valid, false);

  assert.equal(isPaymentEditable({ amount: -5000, receiptNo: 'REV-DHK-0001' }), false);
  assert.equal(isPaymentEditable({ amount: 40000, receiptNo: 'REC-DHK-0001' }), true);
});
